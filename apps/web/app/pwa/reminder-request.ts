import { parsePwaMeal } from '../../../../packages/shared/src/pwa-meal';
import type { PwaCapabilities, PwaCurrentState, PwaDisabledState, PwaPreferences, PwaBrowserSubscription } from '@n4/shared';
import { createNotificationProtocol } from './notification-protocol';

export class ReminderUiError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); this.name = 'ReminderUiError'; }
}
export interface ReminderActor { readonly owner?: true; readonly resetRequired: boolean; readonly remaining?: number }
export type PreparedReminder = { readonly available: false; readonly needsBrowser?: true } | {
  readonly available: true; readonly capabilities: Extract<PwaCapabilities, {available:true}>;
  readonly actor: ReminderActor; readonly current: PwaCurrentState;
};
export const REMINDER_CURRENT = '/api/v1/pwa/current';
const time = /^([01]\d|2[0-3]):[0-5]\d$/;
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ReminderUiError(502, 'invalid_response');
  return value as Record<string, unknown>;
}
function exact(value: unknown, fields: readonly string[]): Record<string, unknown> {
  const row = record(value);
  if (Object.keys(row).length !== fields.length || fields.some(key => !Object.hasOwn(row,key))) throw new ReminderUiError(502,'invalid_response');
  return row;
}
function integer(value: unknown, minimum=1): number {
  if (!Number.isSafeInteger(value) || (value as number)<minimum) throw new ReminderUiError(502,'invalid_response');
  return value as number;
}
export function parseReminderCapabilities(value: unknown): PwaCapabilities {
  const row = record(value);
  if (row.available === false) { exact(row,['available','reason']); if(row.reason!=='disabled')throw new ReminderUiError(502,'invalid_response'); return {available:false,reason:'disabled'}; }
  exact(row,['available','reason','public_key','vapid_key_id']);
  if (row.available!==true || row.reason!=='available' || typeof row.public_key!=='string' || (decodePushKey(row.public_key).length!==65||decodePushKey(row.public_key)[0]!==4)
    || typeof row.vapid_key_id!=='string' || !/^[A-Za-z0-9_-]{1,64}$/.test(row.vapid_key_id)) throw new ReminderUiError(502,'invalid_response');
  return {available:true,reason:'available',public_key:row.public_key,vapid_key_id:row.vapid_key_id};
}
export function parseReminderPreferences(value: unknown): PwaPreferences {
  const p=exact(value,['timezone','lunch','dinner','quiet','paused_until','show_remaining']);
  if(typeof p.timezone!=='string'||p.timezone.length>100||!/^[A-Za-z0-9_+/-]+$/.test(p.timezone)||typeof p.show_remaining!=='boolean')throw new ReminderUiError(502,'invalid_response');
  try {new Intl.DateTimeFormat('en',{timeZone:p.timezone}).format(0);}catch{throw new ReminderUiError(502,'invalid_response');}
  const lunch = parsePwaMeal(p.lunch, p.timezone), dinner = parsePwaMeal(p.dinner, p.timezone);
  if (!lunch || !dinner) throw new ReminderUiError(502,'invalid_response');
  const q=exact(p.quiet,['start','end']);
  if(typeof q.start!=='string'||typeof q.end!=='string'||!time.test(q.start)||!time.test(q.end))throw new ReminderUiError(502,'invalid_response');
  if(p.paused_until!==null&&(typeof p.paused_until!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(p.paused_until)||!Number.isFinite(Date.parse(p.paused_until))||new Date(p.paused_until).toISOString().replace('.000Z','Z')!==p.paused_until.replace('.000Z','Z')))throw new ReminderUiError(502,'invalid_response');
  return {timezone:p.timezone,lunch,dinner,quiet:{start:q.start,end:q.end},paused_until:p.paused_until as string|null,show_remaining:p.show_remaining};
}
export function parseReminderCurrent(value: unknown): PwaCurrentState {
  const eligible = record(value).repeat_eligible === true;
  const row=exact(value,['generation','state','preference_version','preferences','subscription_active','prompt_category',...(eligible?['repeat_eligible']:[])]);
  if (eligible && (row.state !== 'active' || !row.prompt_category)) throw new ReminderUiError(502,'invalid_response');
  if(!['unbound','active','revoked'].includes(String(row.state))||typeof row.subscription_active!=='boolean'||![null,'lunch','dinner'].includes(row.prompt_category as string|null))throw new ReminderUiError(502,'invalid_response');
  const generation=integer(row.generation),version=integer(row.preference_version,0);
  const preferences=row.preferences===null?null:parseReminderPreferences(row.preferences);
  if(row.state==='active'&&(!preferences||!row.subscription_active||version===0)||row.state!=='active'&&(preferences!==null||row.subscription_active||row.prompt_category!==null))throw new ReminderUiError(502,'invalid_response');
  return {...(eligible ? {repeat_eligible:true as const} : {}),generation,state:row.state as PwaCurrentState['state'],preference_version:version,preferences,subscription_active:row.subscription_active,prompt_category:row.prompt_category as PwaCurrentState['prompt_category']};
}
/** Unknown/partial counts and unconfirmed paid status never become an invented Free number. */
export function parseReminderActor(value: unknown): ReminderActor {
  const row=record(value);
  if(typeof row.authenticated!=='boolean'||row.session_reset_required!==undefined&&typeof row.session_reset_required!=='boolean')throw new ReminderUiError(502,'invalid_response');
  if(row.session_reset_required===true)return {resetRequired:true};
  const authority=row.authenticated===true&&row.owner===true?{owner:true as const}:{};
  if(row.tier==='pro'||row.authenticated&&row.tier!=='free')return {...authority,resetRequired:false};
  if(row.free_trial===undefined)return {...authority,resetRequired:false};
  const free=record(row.free_trial),remaining=free.remaining;
  if(free.limit!==10||!['complete','partial'].includes(String(free.historical_coverage)))return {...authority,resetRequired:false};
  if(!Number.isInteger(remaining)||typeof remaining!=='number'||remaining<0||remaining>10)return {...authority,resetRequired:false};
  if(free.historical_coverage==='partial'&&remaining!==0)return {...authority,resetRequired:false};
  if(free.historical_coverage==='complete'&&(!Number.isSafeInteger(free.used)||typeof free.used!=='number'||free.used<0||Math.max(0,10-free.used)!==remaining))return {...authority,resetRequired:false};
  return {...authority,resetRequired:false,remaining};
}
export function suggestedReminderPreferences(zone?:string): PwaPreferences {
  let timezone=zone??Intl.DateTimeFormat().resolvedOptions().timeZone;
  try{new Intl.DateTimeFormat('en',{timeZone:timezone}).format(0);}catch{timezone='UTC';}
  return {timezone,lunch:{enabled:false,time:'12:30'},dinner:{enabled:false,time:'19:00'},quiet:{start:'22:00',end:'09:00'},paused_until:null,show_remaining:false};
}
export function validateReminderDraft(value:unknown,now=Date.now()):PwaPreferences {
  let parsed:PwaPreferences;
  try{parsed=parseReminderPreferences(value);}catch{throw new ReminderUiError(422,'invalid_preferences');}
  if(!parsePwaMeal(parsed.lunch,parsed.timezone,now)||!parsePwaMeal(parsed.dinner,parsed.timezone,now))throw new ReminderUiError(422,'invalid_preferences');
  if(parsed.paused_until!==null&&(Date.parse(parsed.paused_until)<=now||Date.parse(parsed.paused_until)>now+90*86400000))throw new ReminderUiError(422,'invalid_preferences');
  return parsed;
}
export function reminderPreview(preferences:PwaPreferences,actor:ReminderActor):readonly {title:string;body:string}[] {
  const protocol=createNotificationProtocol(),remaining=preferences.show_remaining&&!actor.resetRequired?actor.remaining:undefined;
  return (['lunch','dinner'] as const).filter(category=>preferences[category].enabled).map(category=>protocol.format(category,remaining));
}
export function decodePushKey(value:string):Uint8Array<ArrayBuffer> {
  if(!/^[A-Za-z0-9_-]+$/.test(value))throw new ReminderUiError(502,'invalid_response');
  let binary:string;try{binary=atob(value.replace(/-/g,'+').replace(/_/g,'/'));}catch{throw new ReminderUiError(502,'invalid_response');}
  if(btoa(binary).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_')!==value)throw new ReminderUiError(502,'invalid_response');
  return Uint8Array.from(binary,c=>c.charCodeAt(0));
}
export async function reminderRequest(path:string,options:{method?:'POST'|'PUT'|'DELETE';body?:unknown;signal?:AbortSignal;key?:string}={},fetcher:typeof fetch=fetch):Promise<unknown> {
  let response:Response;
  try{response=await fetcher(path,{method:options.method??'GET',credentials:'same-origin',cache:'no-store',signal:options.signal,
    ...(options.method?{headers:{'Content-Type':'application/json','Idempotency-Key':options.key??crypto.randomUUID()},body:JSON.stringify(options.body??{})}:{})});}catch{throw new ReminderUiError(0,'connection_unavailable');}
  let value:unknown;try{value=await response.json();}catch{throw new ReminderUiError(502,'invalid_response');}
  if(!response.ok){const row=record(value),error=record(row.error);throw new ReminderUiError(response.status,typeof error.code==='string'&&/^[a-z_]{1,80}$/.test(error.code)?error.code:'unavailable');}
  return record(value).data;
}
export async function freshReminderActor(signal?:AbortSignal,fetcher:typeof fetch=fetch):Promise<ReminderActor> {
  return parseReminderActor(await reminderRequest('/api/v1/auth/me',{signal},fetcher));
}
/** Called only after explicit preferences opening. Disabled capabilities never write. */
export async function prepareReminderUi(signal?:AbortSignal,fetcher:typeof fetch=fetch,allowBootstrap=true):Promise<PreparedReminder> {
  const capabilities=parseReminderCapabilities(await reminderRequest('/api/v1/pwa/capabilities',{signal},fetcher));
  if(!capabilities.available)return {available:false};
  let actor=await freshReminderActor(signal,fetcher);
  if(actor.resetRequired)throw new ReminderUiError(409,'session_reset_required');
  let current:PwaCurrentState;
  try{current=parseReminderCurrent(await reminderRequest(REMINDER_CURRENT,{signal},fetcher));}
  catch(error){
    if(!(error instanceof ReminderUiError)||![401,404].includes(error.status))throw error;
    // An unsupported device may still need to disconnect an existing binding.
    // A missing binding is no reason to create a device or installation there.
    if(!allowBootstrap)return actor.remaining===0?{available:false}:{available:false,needsBrowser:true};
    await reminderRequest('/api/v1/auth/device',{method:'POST',body:{},signal},fetcher);
    actor=await freshReminderActor(signal,fetcher);
    if(actor.resetRequired)throw new ReminderUiError(409,'session_reset_required');
    await reminderRequest('/api/v1/pwa/installations/current',{method:'POST',body:{},signal},fetcher);
    current=parseReminderCurrent(await reminderRequest(REMINDER_CURRENT,{signal},fetcher));
  }
  return {available:true,capabilities,actor,current};
}
export function parseReminderDisabled(value:unknown,oldGeneration:number):PwaDisabledState {
  const row=exact(value,['enabled','generation']);const generation=integer(row.generation);
  if(row.enabled!==false||generation<=oldGeneration)throw new ReminderUiError(502,'invalid_response');
  return {enabled:false,generation};
}
export function serializePushSubscription(subscription:PushSubscription):PwaBrowserSubscription {
  const raw=subscription.toJSON(),keys=record(raw.keys);
  if(typeof raw.endpoint!=='string'||raw.endpoint.length>2048||typeof keys.p256dh!=='string'||typeof keys.auth!=='string'||decodePushKey(keys.p256dh).length!==65||decodePushKey(keys.auth).length!==16)throw new ReminderUiError(422,'invalid_subscription');
  let url:URL;try{url=new URL(raw.endpoint);}catch{throw new ReminderUiError(422,'invalid_subscription');}
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.port&&url.port!=='443')throw new ReminderUiError(422,'invalid_subscription');
  const expiration=raw.expirationTime??null;
  if(expiration!==null&&(!Number.isSafeInteger(expiration)||expiration<=Date.now()||expiration>Date.now()+90*86400000))throw new ReminderUiError(422,'invalid_subscription');
  return {endpoint:raw.endpoint,expirationTime:expiration,keys:{p256dh:keys.p256dh,auth:keys.auth}};
}
export function reminderUiMessage(error:unknown):string {
  if(error instanceof ReminderUiError){
    if(error.code==='session_reset_required')return 'Прежний аккаунт недоступен. Продолжите без него в настройках аккаунта.';
    if(error.code==='pwa_reminder_limit')return 'Для этого приёма пищи уже было напоминание. Выберите другой день или приём пищи.';
    if(error.status===409)return 'Настройки изменились. Обновите их и подтвердите выбор ещё раз.';
    if(error.status===401||error.status===404)return 'Не удалось подтвердить привязку. Обновите настройки.';
    if(error.status===429)return 'Слишком много изменений. Попробуйте через минуту.';
    if(error.code==='permission_denied')return 'Уведомления запрещены в браузере. Измените разрешение в настройках сайта, если захотите включить их.';
    if(error.code==='permission_default')return 'Разрешение не выдано. Напоминания не включены.';
    if(error.code==='replacement_required')return 'Для этого браузера найдена прежняя подписка. Подтвердите её замену.';
    if(error.status===422)return 'Проверьте время, часовой пояс и дату паузы.';
  }
  return 'Не удалось подтвердить изменение. Проверьте соединение и обновите настройки.';
}
