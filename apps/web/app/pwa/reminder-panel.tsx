'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PwaPreferences } from '@n4/shared';
import { watchAccountRefresh } from '../auth/account-refresh';
import { readInstallContext } from './install-controller';
import { beginReminderEnable, disableReminders, prepareReminderBrowser, saveReminderPreferences, subscriptionMatchesKey, type ReminderBrowser } from './reminder-browser';
import { prepareReminderUi, reminderPreview, reminderUiMessage, suggestedReminderPreferences, validateReminderDraft, type PreparedReminder } from './reminder-request';
import { inQuietHours } from './reminder-pilot';
import { PilotDiagnostics, PilotTimeChoice } from './reminder-pilot-panel';
import { pauseUntilTomorrow, scheduleSummary } from './smart-settings';
import { MealSettings, PrivacySettings } from './smart-settings-controls';
import styles from './reminder-panel.module.css';

type View = {kind:'idle'|'loading'|'error';message?:string}|{kind:'ready';prepared:PreparedReminder;browser:ReminderBrowser|null;guidance:string|null};

function deviceGuidance():string|null {
  const context=readInstallContext();
  if(context.telegram)return 'Откройте сайт в браузере вне Telegram, чтобы настроить уведомления.';
  if(context.ios&&!context.standalone)return 'Откройте «Тарелку» со значка на экране «Домой». В настройках приложения выберите «Приложение и напоминания».';
  if(!context.secure||!context.serviceWorker||typeof Notification==='undefined'||typeof PushManager==='undefined')
    return 'Этот браузер не поддерживает уведомления. Попробуйте открыть сайт в другом браузере.';
  if(Notification.permission==='denied')return context.ios
    ? 'Разрешите уведомления в настройках устройства. Откройте «Уведомления» → «Тарелка», затем вернитесь сюда.'
    : 'Уведомления заблокированы. Измените разрешение в настройках сайта и вернитесь сюда.';
  return null;
}

function recoveryGuidance(prepared:PreparedReminder,browser:ReminderBrowser|null):string|null {
  if(!prepared.available)return null;
  if(!browser)return 'Не удалось проверить уведомления на устройстве. Обновите настройки.';
  if(prepared.current.state==='active'&&(browser.permission()!=='granted'||!browser.existing||!subscriptionMatchesKey(browser.existing,prepared.capabilities.public_key)))
    return 'Напоминания сохранены, но в браузере нет действующей подписки. Отключите напоминания и включите их заново.';
  return null;
}

function overlapsQuiet({lunch,dinner,quiet:{start,end}}:PwaPreferences):boolean {
  // Same half-open local interval as dispatch.inPwaQuiet, including midnight.
  return [lunch,dinner].some(({enabled,time})=>enabled&&inQuietHours(time,{start,end}));
}

export function PwaReminderPanel({active=false,busy=false}:{readonly active?:boolean;readonly busy?:boolean}) {
  const [view,setView]=useState<View>({kind:'idle'}),[draft,setDraft]=useState<PwaPreferences>(()=>suggestedReminderPreferences());
  const [notice,setNotice]=useState(''),[pending,setPending]=useState(false),[confirmRebind,setConfirmRebind]=useState(false),[replaceExisting,setReplaceExisting]=useState(false);
  const [pauseText,setPauseText]=useState('');
  const [editing,setEditing]=useState(false),[advanced,setAdvanced]=useState(false),[dirty,setDirty]=useState(false);
  const epoch=useRef(0),controller=useRef<AbortController|null>(null),mounted=useRef(false),running=useRef(false),mutationToken=useRef(0);
  const invalidate=useCallback(()=>{epoch.current++;mutationToken.current++;controller.current?.abort();controller.current=null;running.current=false;setPending(false);setView({kind:'loading'});setNotice('');setDraft(suggestedReminderPreferences());setPauseText('');setConfirmRebind(false);setDirty(false);setEditing(false);setAdvanced(false);setReplaceExisting(false);},[]);
  const refresh=useCallback(async()=>{
    if(!active||busy||!mounted.current)return;
    const request=++epoch.current;controller.current?.abort();const abort=new AbortController();controller.current=abort;
    setView({kind:'loading'});setNotice('');setDraft(suggestedReminderPreferences());setPauseText('');setConfirmRebind(false);setDirty(false);setEditing(false);setAdvanced(false);setReplaceExisting(false);
    try {
      const deviceHint=deviceGuidance();
      const prepared=await prepareReminderUi(abort.signal,fetch,deviceHint===null);
      // A broken local registration must not prevent a server-side stop.
      const browser=prepared.available?await prepareReminderBrowser().catch(()=>null):null;
      if(!mounted.current||request!==epoch.current||abort.signal.aborted)return;
      if(prepared.available&&prepared.current.preferences){const pause=prepared.current.preferences.paused_until;setDraft({...prepared.current.preferences,paused_until:pause&&Date.parse(pause)>Date.now()?pause:null});setPauseText(pause&&Date.parse(pause)>Date.now()?toLocalInput(pause):'');}
      const guidance=deviceHint??recoveryGuidance(prepared,browser);
      setView({kind:'ready',prepared,browser,guidance});
      return !guidance&&prepared.available&&prepared.current.state==='active';
    } catch(error){if(mounted.current&&request===epoch.current&&!abort.signal.aborted)setView({kind:'error',message:reminderUiMessage(error)});}
  },[active,busy]);
  useEffect(()=>{
    mounted.current=true;
    // Do not race an in-flight sign-in/out with a capability read for the previous actor.
    // Reopening, finishing auth, or returning to this window all start a fresh read.
    if(!active||busy){invalidate();return;}
    void refresh();
    const stop=watchAccountRefresh(async()=>{if(!running.current)await refresh();},invalidate);
    return()=>{mounted.current=false;epoch.current++;controller.current?.abort();stop();};
  },[active,busy,refresh,invalidate]);

  const prepared=view.kind==='ready'&&view.prepared.available?view.prepared:null;
  const browser=view.kind==='ready'?view.browser:null;
  const disabled=busy||pending||!prepared;
  const update=(patch:Partial<PwaPreferences>)=>{if(!disabled){setDraft(value=>({...value,...patch}));setNotice('');setDirty(true);}};
  const hasChoice=draft.lunch.enabled||draft.dinner.enabled;
  const isActive=prepared?.current.state==='active';
  const current=prepared?.current.preferences;
  const paused=Boolean(current?.paused_until&&Date.parse(current.paused_until)>Date.now());
  const hasOnce=draft.lunch.mode==='once'||draft.dinner.mode==='once';
  const fixedZone=hasOnce||current?.lunch.mode==='once'||current?.dinner.mode==='once';
  const smartMeals=[draft.lunch,draft.dinner].filter(meal=>meal.enabled&&meal.mode);
  useEffect(()=>{
    // Re-read completed one-shots and elapsed pauses while settings remain on screen.
    if(!current||pending||dirty)return;
    const now=Date.now();
    const deadlines=[current.paused_until,current.lunch.once_at,current.dinner.once_at]
      .map(value=>value?Date.parse(value):0).filter(at=>at>now&&at-now<2147483000);
    if(!deadlines.length)return;
    const timer=setTimeout(()=>{if(!running.current)void refresh();},Math.min(...deadlines)-now+250);
    return()=>clearTimeout(timer);
  },[current,dirty,pending,refresh]);
  const replacement=Boolean(prepared&&browser?.existing&&!subscriptionMatchesKey(browser.existing,prepared.capabilities.public_key));
  let valid=true;try{validateReminderDraft(draft);}catch{valid=false;}
  const permission=browser?.permission();
  const canEnable=Boolean(prepared&&browser&&hasChoice&&valid&&permission!=='denied'&&(!replacement||replaceExisting)&&(prepared.current.state!=='revoked'||confirmRebind));
  const done=async(request:number,message:string,confirmActive=false)=>{
    if(!mounted.current||request!==epoch.current)return;
    const next=refresh(),refreshEpoch=epoch.current;
    const confirmed=await next;
    if(mounted.current&&refreshEpoch===epoch.current&&(!confirmActive||confirmed))setNotice(message);
  };
  const start=():{request:number;mutation:number;signal:AbortSignal}|null=>{
    if(disabled||running.current||!prepared)return null;
    running.current=true;setPending(true);setNotice('');
    return {request:epoch.current,mutation:++mutationToken.current,signal:controller.current!.signal};
  };
  const finish=(mutation:number)=>{if(mounted.current&&mutation===mutationToken.current){running.current=false;setPending(false);}};
  const save=async(next:PwaPreferences=draft,message='Выбор сохранён.')=>{
    const operation=start();if(!operation||!prepared)return;
    setDraft(next);
    try {
      const updated=await saveReminderPreferences(prepared.current,next,operation.signal);
      if(!mounted.current||operation.request!==epoch.current||view.kind!=='ready')return;
      if(updated.state!=='active'||!updated.preferences||updated.generation!==prepared.current.generation
        ||updated.preference_version!==prepared.current.preference_version+1){
        await done(operation.request,'Настройки изменились. Проверьте свой выбор.');
        return;
      }
      // Only accept the acknowledged binding/version, preserving the visible panel and scroll position.
      setView({...view,prepared:{...prepared,current:updated}});
      setDraft(updated.preferences);setPauseText(updated.preferences.paused_until?toLocalInput(updated.preferences.paused_until):'');
      setEditing(false);setAdvanced(false);setDirty(false);setNotice(message);
    }
    catch(error){
      if(!mounted.current||operation.request!==epoch.current)return;
      setDraft(draft);
      if('status' in Object(error)&&[401,403,404,409].includes((error as {status:number}).status))await done(operation.request,reminderUiMessage(error));
      else setNotice(reminderUiMessage(error));
    }
    finally{finish(operation.mutation);}
  };
  // The compact controls save just their own change. Never submit unconfirmed edits alongside one.
  const toggle=(patch:Partial<PwaPreferences>)=>{
    if(isActive&&!dirty&&!editing&&!advanced)void save({...draft,...patch});
    else update(patch);
  };
  const enable=()=>{
    const operation=start();if(!operation||!prepared||!browser)return;
    let completion:ReturnType<typeof beginReminderEnable>;
    try{
      // Native requestPermission starts NOW, directly in this click handler.
      completion=beginReminderEnable({prepared,browser,preferences:draft,confirmRebind,replaceExisting,signal:operation.signal});
    }catch(error){setNotice(reminderUiMessage(error));finish(operation.mutation);return;}
    void completion.then(()=>done(operation.request,'Выбранные напоминания включены. Время доставки зависит от браузера.',true)).catch(async error=>{
      if(!mounted.current||operation.request!==epoch.current)return;
      if('status' in Object(error)&&(error as {status:number}).status===409)await done(operation.request,reminderUiMessage(error));else setNotice(reminderUiMessage(error));
    }).finally(()=>finish(operation.mutation));
  };
  const disable=async()=>{
    const operation=start();if(!operation||!prepared)return;
    try{
      const result=await disableReminders(prepared.current,browser,operation.signal);
      const message=result.server?(result.browser?'Напоминания отключены. Уже подготовленное уведомление ещё может прийти.':'На сервере отключено. Не удалось подтвердить удаление подписки браузера. Уже подготовленное уведомление ещё может прийти.')
        :result.browser?'В браузере отключено. Отключение на сервере не подтверждено — повторите при подключении.':'Отключение не подтверждено. Проверьте соединение и повторите.';
      await done(operation.request,message);
    }finally{finish(operation.mutation);}
  };
  const previews=prepared?reminderPreview(draft,prepared.actor):[];
  const disabledByServer=view.kind==='ready'&&!view.prepared.available&&!view.prepared.needsBrowser;
  const guidance=view.kind==='ready'&&!disabledByServer?view.guidance:null;
  if(!active)return null;
  return <section className={styles.panel} aria-label="Напоминания о еде" aria-busy={view.kind==='loading'||pending}>
    <h2>Напоминания</h2>
    {view.kind==='idle'||view.kind==='loading'?<p role="status">Проверяем настройки…</p>:view.kind==='error'?<><p role="alert" className={styles.error}>{view.message}</p><button className={styles.refresh} type="button" disabled={busy} onClick={()=>void refresh()}>Обновить настройки</button></>:null}
    {disabledByServer?<p>Напоминания пока недоступны. Установкой приложения можно пользоваться без них.</p>:null}
    {guidance?<><p role="status">{guidance}</p>
      {isActive?<div className={styles.actions}><button type="button" className={styles.secondary} disabled={disabled} onClick={()=>void disable()}>Отключить напоминания</button></div>:null}
    </>:prepared?<>
      {current?<div className={styles.summary}>
        <span aria-hidden="true">{paused?'Ⅱ':current.lunch.enabled||current.dinner.enabled?'✓':'○'}</span>
        {scheduleSummary(current)}
      </div>:<p className={styles.helper}>Выберите обед или ужин. По умолчанию напомним по будням.</p>}
      <form className={styles.form} onSubmit={event=>event.preventDefault()}>
        <MealSettings draft={draft} original={current??null} editing={editing} disabled={disabled}
          toggleEdit={()=>setEditing(value=>!value)} update={update} toggle={toggle}/>
        <PrivacySettings draft={draft} disabled={disabled} toggle={toggle} previews={previews} remaining={prepared.actor.remaining}/>
        {valid&&overlapsQuiet(draft)?<p role="status" className={styles.error}>Выбранное время попадает в тихие часы. В это время уведомления не отправляются.</p>:null}
        {prepared.current.state==='revoked'?<label className={styles.choice}><input type="checkbox" checked={confirmRebind} disabled={disabled} onChange={event=>setConfirmRebind(event.target.checked)}/><span>Включить заново для текущего пользователя этого браузера</span></label>:null}
        {replacement?<label className={styles.choice}><input type="checkbox" checked={replaceExisting} disabled={disabled} onChange={event=>setReplaceExisting(event.target.checked)}/><span>Заменить прежнюю подписку уведомлений этого браузера</span></label>:null}
        {isActive&&!dirty&&(paused||hasChoice)&&<button type="button" className={styles.pause} disabled={disabled} onClick={()=>{
          void save({...draft,paused_until:paused?null:pauseUntilTomorrow(draft.timezone)},paused?'Напоминания возобновлены.':'Напоминания на паузе до завтра.');
        }}><span aria-hidden="true">{paused?'▷':'Ⅱ'}</span>{paused?'Возобновить':'Пауза до завтра'}</button>}
        {isActive&&!dirty&&<button type="button" className={styles.off} disabled={disabled} onClick={()=>void disable()}>Отключить напоминания</button>}
        <p className={styles.helper}>
          {draft.quiet.start===draft.quiet.end?'Тихие часы выключены.':'С '+draft.quiet.start+' до '+draft.quiet.end+' — тихие часы.'}
          {smartMeals.length>0&&smartMeals.length===Number(draft.lunch.enabled)+Number(draft.dinner.enabled)?' Если уже есть свежее фото блюда, пуш пропустим.':null}
        </p>
        <button type="button" className={styles.expand} disabled={disabled} aria-expanded={advanced}
          onClick={()=>setAdvanced(value=>!value)}>Дополнительно<span aria-hidden="true">›</span></button>
        {advanced&&<div className={styles.advanced}>
          <label className={styles.label}>Часовой пояс<input className={styles.input} value={draft.timezone} disabled={disabled||fixedZone} onChange={event=>update({timezone:event.target.value})} autoComplete="off" spellCheck={false}/></label>
          {fixedZone&&<p className={styles.helper}>Часовой пояс можно изменить после разового напоминания или его отмены.</p>}
          <fieldset disabled={disabled}><legend>Тихие часы</legend><div className={styles.times}><label className={styles.label}>С<input className={styles.input} type="time" required value={draft.quiet.start} onChange={event=>update({quiet:{...draft.quiet,start:event.target.value}})}/></label><label className={styles.label}>До<input className={styles.input} type="time" required value={draft.quiet.end} onChange={event=>update({quiet:{...draft.quiet,end:event.target.value}})}/></label></div></fieldset>
          <label className={styles.label}>Пауза до · время устройства<input className={styles.input} type="datetime-local" disabled={disabled} value={pauseText} onChange={event=>{const value=event.target.value;setPauseText(value);const at=value?new Date(value):null;update({paused_until:at&&Number.isFinite(at.getTime())?at.toISOString():value?value:null});}}/></label>
          {prepared.actor.owner&&<PilotTimeChoice draft={draft} disabled={disabled||!valid} update={update}/>}
          {prepared.actor.owner&&isActive&&!disabled&&<PilotDiagnostics key={prepared.current.generation+'-'+prepared.current.preference_version} current={prepared.current}/>}
          <button className={styles.refresh} type="button" disabled={disabled} onClick={()=>void refresh()}>Обновить настройки</button>
        </div>}
        {!valid?<p role="alert" className={styles.error}>{hasOnce?'Проверьте время разового напоминания и дату паузы. Напоминание должно быть в будущем.':'Проверьте время, часовой пояс и будущую дату паузы (до 90 дней).'}</p>:null}
        {isActive?dirty&&<div className={styles.actions}>
          <button type="button" disabled={disabled||!valid} onClick={()=>void save()}>Сохранить выбор</button>
          <button type="button" className={styles.secondary} disabled={disabled} onClick={()=>void refresh()}>Отмена</button>
        </div>:<div className={styles.actions}><button type="button" disabled={disabled||!canEnable} onClick={enable}>{pending?'Включаем…':'Включить выбранные напоминания'}</button></div>}
      </form>
    </>:null}
    {guidance?<button className={styles.refresh} type="button" disabled={busy||pending} onClick={()=>void refresh()}>Обновить настройки</button>:null}
    {notice?<p role="status">{notice}</p>:null}
  </section>;
}
function toLocalInput(iso:string):string {const date=new Date(iso);return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);}
