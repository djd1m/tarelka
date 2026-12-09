'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { watchAccountRefresh } from '../auth/account-refresh';
import { createNotificationProtocol } from './notification-protocol';
import { freshReminderActor, parseReminderCurrent, reminderRequest, REMINDER_CURRENT, ReminderUiError } from './reminder-request';
import styles from './reminder-panel.module.css';

/** No bootstrap or permission. A URL flag is only a request for fresh server state. */
export async function readReminderEntry(signal?:AbortSignal,fetcher:typeof fetch=fetch):Promise<string> {
  const actor=await freshReminderActor(signal,fetcher);
  if(actor.resetRequired)throw new ReminderUiError(409,'session_reset_required');
  const current=parseReminderCurrent(await reminderRequest(REMINDER_CURRENT,{signal},fetcher));
  if(current.state!=='active'||!current.subscription_active)return 'Можно продолжать съёмку. Чтобы получать напоминания, подтвердите выбор в настройках.';
  if(current.prompt_category===null)return 'Можно сфотографировать следующую тарелку.';
  return createNotificationProtocol().format(current.prompt_category,actor.remaining).body;
}
export function PwaReminderEntryBridge() {
  const [message,setMessage]=useState<string|null>(null),[checking,setChecking]=useState(false);
  const interested=useRef(false),active=useRef(false),epoch=useRef(0),controller=useRef<AbortController|null>(null);
  const invalidate=useCallback(()=>{epoch.current++;controller.current?.abort();setMessage(null);setChecking(interested.current);},[]);
  const refresh=useCallback(async()=>{
    if(!interested.current||!active.current)return;
    const request=++epoch.current;controller.current?.abort();const abort=new AbortController();controller.current=abort;
    setMessage(null);setChecking(true);
    try{const current=await readReminderEntry(abort.signal);if(active.current&&request===epoch.current&&!abort.signal.aborted)setMessage(current);}
    catch{if(active.current&&request===epoch.current&&!abort.signal.aborted)setMessage('Не удалось проверить актуальные напоминания. Камерой можно пользоваться; настройки доступны в меню.');}
    finally{if(active.current&&request===epoch.current){setChecking(false);const url=new URL(window.location.href);url.searchParams.delete('reminder');window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);}}
  },[]);
  useEffect(()=>{
    active.current=true;interested.current=new URL(window.location.href).searchParams.get('reminder')==='1';
    if(interested.current)void refresh();
    const stop=watchAccountRefresh(refresh,invalidate);
    return()=>{active.current=false;epoch.current++;controller.current?.abort();stop();};
  },[refresh,invalidate]);
  if(!checking&&!message)return null;
  const dismiss=()=>{interested.current=false;epoch.current++;controller.current?.abort();setMessage(null);setChecking(false);};
  return <aside className={styles.entry} aria-label="Возврат к Тарелке"><button type="button" className={styles.entryClose} aria-label="Скрыть напоминание" onClick={dismiss}>×</button><p role="status">{checking?'Обновляем состояние приложения…':message}</p><a href="/settings">Настройки напоминаний</a></aside>;
}
