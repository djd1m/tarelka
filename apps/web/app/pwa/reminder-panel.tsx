'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PwaPreferences } from '@n4/shared';
import { watchAccountRefresh } from '../auth/account-refresh';
import { readInstallContext } from './install-controller';
import { beginReminderEnable, disableReminders, prepareReminderBrowser, saveReminderPreferences, subscriptionMatchesKey, type ReminderBrowser } from './reminder-browser';
import { prepareReminderUi, reminderPreview, reminderUiMessage, suggestedReminderPreferences, validateReminderDraft, type PreparedReminder } from './reminder-request';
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

function savedSchedule(preferences:PwaPreferences):string {
  const {lunch,dinner,paused_until}=preferences;
  if(!lunch.enabled&&!dinner.enabled)return 'Обед и ужин выключены.';
  if(paused_until&&Date.parse(paused_until)>Date.now())return 'Пауза до '+new Date(paused_until).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'})+' по времени устройства.';
  const meals=[lunch.enabled&&'Обед в '+lunch.time,dinner.enabled&&'Ужин в '+dinner.time].filter(Boolean);
  return meals.join(' · ')+' · '+preferences.timezone;
}

function overlapsQuiet({lunch,dinner,quiet:{start,end}}:PwaPreferences):boolean {
  // Same half-open local interval as dispatch.inPwaQuiet, including midnight.
  return start!==end&&[lunch,dinner].some(({enabled,time})=>enabled&&(start<end?time>=start&&time<end:time>=start||time<end));
}

export function PwaReminderPanel({active=false,busy=false}:{readonly active?:boolean;readonly busy?:boolean}) {
  const [view,setView]=useState<View>({kind:'idle'}),[draft,setDraft]=useState<PwaPreferences>(()=>suggestedReminderPreferences());
  const [notice,setNotice]=useState(''),[pending,setPending]=useState(false),[confirmRebind,setConfirmRebind]=useState(false),[replaceExisting,setReplaceExisting]=useState(false);
  const [pauseText,setPauseText]=useState('');
  const epoch=useRef(0),controller=useRef<AbortController|null>(null),mounted=useRef(false),running=useRef(false),mutationToken=useRef(0);
  const invalidate=useCallback(()=>{epoch.current++;mutationToken.current++;controller.current?.abort();controller.current=null;running.current=false;setPending(false);setView({kind:'loading'});setNotice('');setDraft(suggestedReminderPreferences());setPauseText('');setConfirmRebind(false);setReplaceExisting(false);},[]);
  const refresh=useCallback(async()=>{
    if(!active||busy||!mounted.current)return;
    const request=++epoch.current;controller.current?.abort();const abort=new AbortController();controller.current=abort;
    setView({kind:'loading'});setNotice('');setDraft(suggestedReminderPreferences());setPauseText('');setConfirmRebind(false);setReplaceExisting(false);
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
  const update=(patch:Partial<PwaPreferences>)=>{if(!disabled){setDraft(value=>({...value,...patch}));setNotice('');}};
  const hasChoice=draft.lunch.enabled||draft.dinner.enabled;
  const isActive=prepared?.current.state==='active';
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
  const save=async()=>{
    const operation=start();if(!operation||!prepared)return;
    try{await saveReminderPreferences(prepared.current,draft,operation.signal);await done(operation.request,'Выбор сохранён.');}
    catch(error){if(mounted.current&&operation.request===epoch.current){if('status' in Object(error)&&(error as {status:number}).status===409)await done(operation.request,reminderUiMessage(error));else setNotice(reminderUiMessage(error));}}
    finally{finish(operation.mutation);}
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
      {prepared.current.preferences?<p><strong>Сохранено</strong><br/>{savedSchedule(prepared.current.preferences)}</p>
        :<p className={styles.helper}>Выберите обед или ужин и время. Включить уведомления можно внизу формы.</p>}
      <form className={styles.form} onSubmit={event=>event.preventDefault()}>
        <fieldset disabled={disabled}><legend>Когда напомнить</legend><div className={styles.choices}>
          {(['lunch','dinner'] as const).map(category=><div className={styles.meal} key={category}><label className={styles.choice}><input type="checkbox" checked={draft[category].enabled} onChange={event=>update({[category]:{...draft[category],enabled:event.target.checked}})}/><span>{category==='lunch'?'Обед':'Ужин'}</span></label><input aria-label={category==='lunch'?'Время обеда':'Время ужина'} className={styles.input} type="time" required value={draft[category].time} onChange={event=>update({[category]:{...draft[category],time:event.target.value}})}/></div>)}
        </div></fieldset>
        <label className={styles.label}>Часовой пояс<input className={styles.input} value={draft.timezone} disabled={disabled} onChange={event=>update({timezone:event.target.value})} autoComplete="off" spellCheck={false}/></label>
        <fieldset disabled={disabled}><legend>Тихие часы</legend><div className={styles.times}><label className={styles.label}>С<input className={styles.input} type="time" required value={draft.quiet.start} onChange={event=>update({quiet:{...draft.quiet,start:event.target.value}})}/></label><label className={styles.label}>До<input className={styles.input} type="time" required value={draft.quiet.end} onChange={event=>update({quiet:{...draft.quiet,end:event.target.value}})}/></label></div></fieldset>
        {valid&&overlapsQuiet(draft)?<p role="status" className={styles.error}>Выбранное время попадает в тихие часы. В это время уведомления не отправляются.</p>:null}
        <label className={styles.label}>Пауза до · время устройства (необязательно)<input className={styles.input} type="datetime-local" disabled={disabled} value={pauseText} onChange={event=>{const value=event.target.value;setPauseText(value);const at=value?new Date(value):null;update({paused_until:at&&Number.isFinite(at.getTime())?at.toISOString():value?value:null});}}/></label>
        <label className={styles.choice}><input type="checkbox" checked={draft.show_remaining} disabled={disabled} onChange={event=>update({show_remaining:event.target.checked})}/><span>Показывать остаток бесплатных снимков в уведомлении</span></label>
        <p className={styles.helper}>Остаток на момент подготовки уведомления будет виден и на экране блокировки. Откройте приложение, чтобы увидеть актуальное число.</p>
        <figure className={styles.preview}><figcaption>Предпросмотр уведомления</figcaption><strong>Тарелка</strong>{previews.length?previews.map((copy,index)=><p key={index}>{copy.body}</p>):<p>Выберите обед или ужин — здесь появится текст.</p>}{draft.show_remaining&&prepared.actor.remaining===undefined?<p className={styles.helper}>Точный бесплатный остаток не подтверждён или у вас Pro. Число не добавим.</p>:null}</figure>
        {prepared.current.state==='revoked'?<label className={styles.choice}><input type="checkbox" checked={confirmRebind} disabled={disabled} onChange={event=>setConfirmRebind(event.target.checked)}/><span>Включить заново для текущего пользователя этого браузера</span></label>:null}
        {replacement?<label className={styles.choice}><input type="checkbox" checked={replaceExisting} disabled={disabled} onChange={event=>setReplaceExisting(event.target.checked)}/><span>Заменить прежнюю подписку уведомлений этого браузера</span></label>:null}
        {!valid?<p role="alert" className={styles.error}>Проверьте время, часовой пояс и будущую дату паузы (до 90 дней).</p>:null}
        <div className={styles.actions}>{isActive?<><button type="button" disabled={disabled||!valid} onClick={()=>void save()}>Сохранить выбор</button><button type="button" className={styles.secondary} disabled={disabled} onClick={()=>void disable()}>Отключить напоминания</button></>:<button type="button" disabled={disabled||!canEnable} onClick={enable}>{pending?'Включаем…':'Включить выбранные напоминания'}</button>}</div>
      </form>
    </>:null}
    {view.kind==='ready'&&!disabledByServer?<button style={{marginTop:10}} className={styles.refresh} type="button" disabled={busy||pending} onClick={()=>void refresh()}>Обновить настройки</button>:null}
    {notice?<p role="status">{notice}</p>:null}
  </section>;
}
function toLocalInput(iso:string):string {const date=new Date(iso);return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);}
