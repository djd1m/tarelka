'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PwaPreferences } from '@n4/shared';
import { watchAccountRefresh } from '../auth/account-refresh';
import { readInstallContext } from './install-controller';
import { beginReminderEnable, disableReminders, prepareReminderBrowser, saveReminderPreferences, subscriptionMatchesKey, type ReminderBrowser } from './reminder-browser';
import { prepareReminderUi, reminderPreview, reminderUiMessage, suggestedReminderPreferences, validateReminderDraft, type PreparedReminder } from './reminder-request';
import styles from './reminder-panel.module.css';

type View = {kind:'idle'|'loading'|'error';message?:string}|{kind:'ready';prepared:PreparedReminder;browser:ReminderBrowser|null};
export function PwaReminderPanel({active=false,busy=false}:{readonly active?:boolean;readonly busy?:boolean}) {
  const [view,setView]=useState<View>({kind:'idle'}),[draft,setDraft]=useState<PwaPreferences>(()=>suggestedReminderPreferences());
  const [notice,setNotice]=useState(''),[pending,setPending]=useState(false),[confirmRebind,setConfirmRebind]=useState(false),[replaceExisting,setReplaceExisting]=useState(false);
  const [pauseText,setPauseText]=useState('');
  const epoch=useRef(0),controller=useRef<AbortController|null>(null),mounted=useRef(false),running=useRef(false),mutationToken=useRef(0);
  const invalidate=useCallback(()=>{epoch.current++;mutationToken.current++;controller.current?.abort();controller.current=null;running.current=false;setPending(false);setView({kind:'loading'});setNotice('');setDraft(suggestedReminderPreferences());setPauseText('');setConfirmRebind(false);setReplaceExisting(false);},[]);
  const refresh=useCallback(async()=>{
    if(!active||!mounted.current)return;
    const request=++epoch.current;controller.current?.abort();const abort=new AbortController();controller.current=abort;
    setView({kind:'loading'});setNotice('');setDraft(suggestedReminderPreferences());setPauseText('');setConfirmRebind(false);setReplaceExisting(false);
    try {
      const prepared=await prepareReminderUi(abort.signal);
      const browser=prepared.available?await prepareReminderBrowser():null;
      if(!mounted.current||request!==epoch.current||abort.signal.aborted)return;
      if(prepared.available&&prepared.current.preferences){const pause=prepared.current.preferences.paused_until;setDraft({...prepared.current.preferences,paused_until:pause&&Date.parse(pause)>Date.now()?pause:null});setPauseText(pause&&Date.parse(pause)>Date.now()?toLocalInput(pause):'');}
      setView({kind:'ready',prepared,browser});
    } catch(error){if(mounted.current&&request===epoch.current&&!abort.signal.aborted)setView({kind:'error',message:reminderUiMessage(error)});}
  },[active]);
  useEffect(()=>{
    mounted.current=true;
    if(active)void refresh();else{controller.current?.abort();setView({kind:'idle'});}
    const stop=active?watchAccountRefresh(async()=>{if(!running.current)await refresh();},invalidate):()=>undefined;
    return()=>{mounted.current=false;epoch.current++;controller.current?.abort();stop();};
  },[active,refresh,invalidate]);
  useEffect(()=>{if(busy&&active)invalidate();else if(active&&view.kind==='loading'&&!controller.current)void refresh();},[busy,active,invalidate,refresh,view.kind]);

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
  const done=async(request:number,message:string)=>{if(!mounted.current||request!==epoch.current)return;const next=refresh(),refreshEpoch=epoch.current;await next;if(mounted.current&&refreshEpoch===epoch.current)setNotice(message);};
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
    void completion.then(()=>done(operation.request,'Выбранные напоминания включены. Время доставки зависит от браузера.')).catch(async error=>{
      if(!mounted.current||operation.request!==epoch.current)return;
      if('status' in Object(error)&&(error as {status:number}).status===409)await done(operation.request,reminderUiMessage(error));else setNotice(reminderUiMessage(error));
    }).finally(()=>finish(operation.mutation));
  };
  const disable=async()=>{
    const operation=start();if(!operation||!prepared)return;
    try{
      const result=await disableReminders(prepared.current,browser,operation.signal);
      const message=result.server?(result.browser?'Напоминания отключены. Уже подготовленное уведомление ещё может прийти.':'На сервере отключено. Не удалось подтвердить удаление подписки браузера; уже подготовленное уведомление ещё может прийти.')
        :result.browser?'В браузере отключено. Отключение на сервере не подтверждено — повторите при подключении.':'Отключение не подтверждено. Проверьте соединение и повторите.';
      await done(operation.request,message);
    }finally{finish(operation.mutation);}
  };
  const previews=prepared?reminderPreview(draft,prepared.actor):[];
  if(!active)return null;
  return <section className={styles.panel} aria-label="Напоминания о еде" aria-busy={view.kind==='loading'||pending}>
    <h2>Напоминания</h2>
    {view.kind==='idle'||view.kind==='loading'?<p role="status">Проверяем настройки…</p>:view.kind==='error'?<><p role="alert" className={styles.error}>{view.message}</p><button className={styles.refresh} type="button" disabled={busy} onClick={()=>void refresh()}>Обновить настройки</button></>:null}
    {view.kind==='ready'&&!view.prepared.available?<p>Напоминания пока недоступны. Установкой приложения можно пользоваться без них.</p>:null}
    {prepared?<>
      <p className={styles.helper}>Необязательно. Вы сами выбираете вопросы, время и содержимое уведомлений.</p>
      <form className={styles.form} onSubmit={event=>event.preventDefault()}>
        <fieldset disabled={disabled}><legend>Когда напомнить</legend><div className={styles.choices}>
          {(['lunch','dinner'] as const).map(category=><div className={styles.meal} key={category}><label className={styles.choice}><input type="checkbox" checked={draft[category].enabled} onChange={event=>update({[category]:{...draft[category],enabled:event.target.checked}})}/><span>{category==='lunch'?'Обед':'Ужин'}</span></label><input aria-label={category==='lunch'?'Время обеда':'Время ужина'} className={styles.input} type="time" required value={draft[category].time} onChange={event=>update({[category]:{...draft[category],time:event.target.value}})}/></div>)}
        </div></fieldset>
        <label className={styles.label}>Часовой пояс<input className={styles.input} value={draft.timezone} disabled={disabled} onChange={event=>update({timezone:event.target.value})} autoComplete="off" spellCheck={false}/></label>
        <fieldset disabled={disabled}><legend>Тихие часы</legend><div className={styles.times}><label className={styles.label}>С<input className={styles.input} type="time" required value={draft.quiet.start} onChange={event=>update({quiet:{...draft.quiet,start:event.target.value}})}/></label><label className={styles.label}>До<input className={styles.input} type="time" required value={draft.quiet.end} onChange={event=>update({quiet:{...draft.quiet,end:event.target.value}})}/></label></div></fieldset>
        <label className={styles.label}>Пауза до · время устройства (необязательно)<input className={styles.input} type="datetime-local" disabled={disabled} value={pauseText} onChange={event=>{const value=event.target.value;setPauseText(value);const at=value?new Date(value):null;update({paused_until:at&&Number.isFinite(at.getTime())?at.toISOString():value?value:null});}}/></label>
        <label className={styles.choice}><input type="checkbox" checked={draft.show_remaining} disabled={disabled} onChange={event=>update({show_remaining:event.target.checked})}/><span>Показывать остаток бесплатных снимков в уведомлении</span></label>
        <p className={styles.helper}>Остаток будет виден в уведомлении, в том числе на экране блокировки. Это число на момент подготовки; после открытия покажем актуальный остаток.</p>
        <figure className={styles.preview}><figcaption>Предпросмотр уведомления</figcaption><strong>Тарелка</strong>{previews.length?previews.map((copy,index)=><p key={index}>{copy.body}</p>):<p>Выберите обед или ужин — здесь появится текст.</p>}{draft.show_remaining&&prepared.actor.remaining===undefined?<p className={styles.helper}>Точный бесплатный остаток не подтверждён или у вас Pro. Число не добавим.</p>:null}</figure>
        {prepared.current.state==='revoked'?<label className={styles.choice}><input type="checkbox" checked={confirmRebind} disabled={disabled} onChange={event=>setConfirmRebind(event.target.checked)}/><span>Включить заново для текущего пользователя этого браузера</span></label>:null}
        {replacement?<label className={styles.choice}><input type="checkbox" checked={replaceExisting} disabled={disabled} onChange={event=>setReplaceExisting(event.target.checked)}/><span>Заменить прежнюю подписку уведомлений этого браузера</span></label>:null}
        {!browser?<p className={styles.helper}>{typeof window!=='undefined'&&readInstallContext().ios?'Для уведомлений откройте «Тарелку» со значка на главном экране iPhone.':'Этот браузер пока не готов к уведомлениям. Можно пользоваться приложением без них.'}</p>:permission==='denied'?<p className={styles.helper}>Уведомления запрещены в браузере. Если захотите включить их, измените разрешение в настройках сайта.</p>:null}
        {!valid?<p role="alert" className={styles.error}>Проверьте время, часовой пояс и будущую дату паузы (до 90 дней).</p>:null}
        <div className={styles.actions}>{isActive?<><button type="button" disabled={disabled||!valid} onClick={()=>void save()}>Сохранить выбор</button><button type="button" className={styles.secondary} disabled={disabled} onClick={()=>void disable()}>Отключить напоминания</button></>:<button type="button" disabled={disabled||!canEnable} onClick={enable}>{pending?'Включаем…':'Включить выбранные напоминания'}</button>}</div>
      </form>
      <button className={styles.refresh} type="button" disabled={busy||pending} onClick={()=>void refresh()}>Обновить настройки</button>
    </>:null}
    {notice?<p role="status">{notice}</p>:null}
  </section>;
}
function toLocalInput(iso:string):string {const date=new Date(iso);return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);}
