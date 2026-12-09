import type { PwaCurrentState, PwaPreferences } from '@n4/shared';
import { readInstallContext, registerPublicWorker } from './install-controller';
import { decodePushKey, parseReminderCurrent, parseReminderDisabled, reminderRequest, ReminderUiError, serializePushSubscription, validateReminderDraft, type PreparedReminder } from './reminder-request';

export interface ReminderBrowser {
  readonly registration: Pick<ServiceWorkerRegistration,'pushManager'>;
  readonly permission: () => NotificationPermission;
  readonly requestPermission: () => Promise<NotificationPermission>;
  readonly existing: PushSubscription|null;
}
export function subscriptionMatchesKey(subscription:PushSubscription,key:string):boolean {
  const actual=subscription.options?.applicationServerKey;
  if(!actual)return false;
  const bytes=new Uint8Array(actual),expected=decodePushKey(key);
  return bytes.length===expected.length&&bytes.every((value,index)=>value===expected[index]);
}
export async function prepareReminderBrowser():Promise<ReminderBrowser|null> {
  const context=readInstallContext();
  if(!context.secure||!context.serviceWorker||context.telegram||context.ios&&!context.standalone||typeof Notification==='undefined'||typeof PushManager==='undefined')return null;
  const registration=await registerPublicWorker();if(!registration)return null;
  let timer:ReturnType<typeof setTimeout>|undefined;
  try {
    const ready=await Promise.race([navigator.serviceWorker.ready,new Promise<never>((_resolve,reject)=>{timer=setTimeout(()=>reject(new ReminderUiError(0,'worker_unavailable')),5000);})]);
    const expected=new URL('/sw.js',window.location.origin);
    if(!ready.active||ready.scope!==new URL('/',window.location.origin).href||new URL(ready.active.scriptURL).href!==expected.href)return null;
    return {registration:ready,permission:()=>Notification.permission,requestPermission:()=>Notification.requestPermission(),existing:await ready.pushManager.getSubscription()};
  } finally {if(timer!==undefined)clearTimeout(timer);}
}
function alive(signal?:AbortSignal):void {if(signal?.aborted)throw new ReminderUiError(0,'stale_context');}
/** Starts native permission synchronously in the gesture, before any async setup. */
export function beginReminderEnable(input:{prepared:Extract<PreparedReminder,{available:true}>;browser:ReminderBrowser;preferences:PwaPreferences;confirmRebind:boolean;replaceExisting:boolean;signal?:AbortSignal},fetcher:typeof fetch=fetch):Promise<PwaCurrentState> {
  const preferences=validateReminderDraft(input.preferences);alive(input.signal);
  if(!preferences.lunch.enabled&&!preferences.dinner.enabled)throw new ReminderUiError(422,'invalid_preferences');
  if(input.prepared.current.state==='active')throw new ReminderUiError(409,'already_active');
  if(input.prepared.current.state==='revoked'&&!input.confirmRebind)throw new ReminderUiError(409,'rebind_required');
  const matching=input.browser.existing?subscriptionMatchesKey(input.browser.existing,input.prepared.capabilities.public_key):true;
  if(!matching&&!input.replaceExisting)throw new ReminderUiError(422,'replacement_required');
  const currentPermission=input.browser.permission();
  if(currentPermission==='denied')throw new ReminderUiError(422,'permission_denied');
  // Keep this before the first Promise continuation/API await: iOS user activation.
  const permission=currentPermission==='default'?input.browser.requestPermission():Promise.resolve(currentPermission);
  return permission.then(async result=>{
    alive(input.signal);
    if(result!=='granted')throw new ReminderUiError(422,result==='denied'?'permission_denied':'permission_default');
    let subscription=input.browser.existing,created=false;
    if(subscription&&!matching){
      if(!await subscription.unsubscribe())throw new ReminderUiError(0,'replacement_failed');
      subscription=null;
    }
    try {
      alive(input.signal);
      if(!subscription){subscription=await input.browser.registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decodePushKey(input.prepared.capabilities.public_key)});created=true;}
      alive(input.signal);
      const current=parseReminderCurrent(await reminderRequest('/api/v1/pwa/current/opt-in',{method:'PUT',body:{expected_generation:input.prepared.current.generation,confirm_rebind:input.confirmRebind,subscription:serializePushSubscription(subscription),preferences},signal:input.signal},fetcher));
      if(current.state!=='active'||!current.subscription_active)throw new ReminderUiError(502,'invalid_response');
      alive(input.signal);
      return current;
    } catch(error) {
      // A failed save never silently removes an existing matching subscription.
      if(created&&subscription&&!input.signal?.aborted&&error instanceof ReminderUiError&&error.status===422){
        // A definitive validation refusal may clean up only while the same
        // actor/generation still has no active server binding. Unknown outcomes
        // and conflicts stay available for explicit recovery instead.
        try{const latest=parseReminderCurrent(await reminderRequest('/api/v1/pwa/current',{signal:input.signal},fetcher));
          if(latest.state!=='active'&&latest.generation===input.prepared.current.generation&&!input.signal?.aborted)await subscription.unsubscribe();
        }catch{/* Ambiguous ownership is never an automatic local unsubscribe. */}
      }
      throw error;
    }
  });
}
export async function saveReminderPreferences(current:PwaCurrentState,preferences:PwaPreferences,signal?:AbortSignal,fetcher:typeof fetch=fetch):Promise<PwaCurrentState> {
  const value=validateReminderDraft(preferences);alive(signal);
  if(current.state!=='active')throw new ReminderUiError(409,'not_active');
  return parseReminderCurrent(await reminderRequest('/api/v1/pwa/current/preferences',{method:'PUT',body:{expected_generation:current.generation,expected_version:current.preference_version,preferences:value},signal},fetcher));
}
export async function disableReminders(current:PwaCurrentState,browser:ReminderBrowser|null,signal?:AbortSignal,fetcher:typeof fetch=fetch):Promise<{server:boolean;browser:boolean|null}> {
  let server=false,local:boolean|null=browser===null?null:false;
  try{parseReminderDisabled(await reminderRequest('/api/v1/pwa/current/subscription',{method:'DELETE',body:{expected_generation:current.generation},signal},fetcher),current.generation);server=true;}catch{/* The UI reports an unconfirmed server stop separately. */}
  // Explicit disable also permits local unsubscribe when the network is down.
  if(browser&&!signal?.aborted){try{const subscription=browser.existing;local=subscription===null||await subscription.unsubscribe();}catch{local=false;}}
  return {server,browser:local};
}
