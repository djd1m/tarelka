'use client';
import { useEffect, useRef, useState } from 'react';
import type { Me } from '../auth/auth-request';
import { emailProofRequest } from '../auth/email-proof-request';
import { subscribeAuthStateChanges } from '../auth/auth-lifecycle';
import styles from './settings.module.css';

export function EmailVerification({me,onRefresh,disabled=false}:{readonly me:Me;readonly onRefresh:()=>Promise<void>;readonly disabled?:boolean}){
  const [now,setNow]=useState(0);
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[retryAt,setRetryAt]=useState(0);
  useEffect(()=>{setNow(Date.now());if(retryAt<=Date.now())return;const timer=setInterval(()=>setNow(Date.now()),500);return()=>clearInterval(timer);},[retryAt]);
  const remaining=Math.max(0,Math.ceil((retryAt-now)/1000));
  const generation=useRef(0),inFlight=useRef(false);
  useEffect(()=>{const stop=subscribeAuthStateChanges(()=>{generation.current++;setNotice('');});return()=>{generation.current++;stop();};},[]);
  if(!me.authenticated || !me.email)return null;
  const send=async()=>{
    if(disabled || inFlight.current || Date.now()<retryAt)return;
    inFlight.current=true;setBusy(true);setNotice('');const current=generation.current;
    try{
      const outcome=await emailProofRequest('send');if(current!==generation.current)return;
      if(outcome.kind==='accepted'){setRetryAt(Date.now()+60000);setNotice('Письмо принято к отправке. Проверьте почту.');}
      else if(outcome.kind==='already_verified')await onRefresh();
      else if(outcome.kind==='error'){setNotice(outcome.message);if(outcome.retryAfter)setRetryAt(Date.now()+outcome.retryAfter*1000);}
    }finally{inFlight.current=false;setBusy(false);}
  };
  return <section className={styles.verification} aria-label="Подтверждение почты">
    <strong>{me.email_verified===true?'Почта подтверждена':me.email_verified===false?'Почта не подтверждена':'Статус подтверждения недоступен'}</strong>
    {me.email_verified===false ? me.email_verification_available===false?<p className={styles.help}>Отправка писем пока не подключена. Вход и работа в приложении доступны.</p>
      :<button className={styles.secondary} type="button" disabled={disabled||busy||remaining>0} onClick={()=>void send()}>{busy?'Отправляем…':remaining>0?`Повторить через ${remaining} с`:'Отправить письмо подтверждения'}</button>:null}
    {notice?<p role="status" className={styles.help}>{notice}</p>:null}
  </section>;
}
