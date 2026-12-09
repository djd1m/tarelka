'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchMe, LOGIN_URL, submitCredentials, type Me } from './auth-request';
import { emailProofRequest } from './email-proof-request';
import { notifyAuthStateChanged } from './auth-lifecycle';
import { watchAccountRefresh } from './account-refresh';
import { EmailCredentialsForm } from '../settings/email-auth';
import { logoutSettingsAccount } from '../settings/settings-request';
import styles from '../settings/settings.module.css';

declare global { interface Window { __n4EmailProof?: {token:string} } }
export function ConfirmationScreen({registration}:{readonly registration:boolean}){
  const token=useRef('');
  const [me,setMe]=useState<Me|null>(null),[busy,setBusy]=useState(false),[missing,setMissing]=useState(false);
  const [passwordRequired,setPasswordRequired]=useState(false),[password,setPassword]=useState(''),[email,setEmail]=useState('');
  const [notice,setNotice]=useState(''),[done,setDone]=useState(false);
  const confirmedEmail=useRef<string|null>(null),currentMe=useRef<Me|null>(null);
  const proofAccepted=useRef(false),acceptedGeneration=useRef(0);
  const active=useRef(true),generation=useRef(0),mutation=useRef(false),reading=useRef(0);
  const readInFlight=useRef<Promise<void>|null>(null);
  const refresh=useCallback(()=>{
    if(readInFlight.current)return readInFlight.current;
    const attempt=++reading.current;
    const work=(async()=>{
      try{const current=await fetchMe();if(active.current&&attempt===reading.current){currentMe.current=current;setMe(current);if(proofAccepted.current&&!confirmedEmail.current&&acceptedGeneration.current===generation.current&&current.authenticated&&current.email_verified===true&&current.email)confirmedEmail.current=current.email;if(confirmedEmail.current){if(current.authenticated&&current.email===confirmedEmail.current&&current.email_verified===true)setDone(true);else if(!token.current)setMissing(true);}}}
      catch{if(active.current&&attempt===reading.current){currentMe.current=null;setDone(false);setMe(null);setNotice('Не удалось проверить вход. Проверьте соединение и повторите.');}}
    })();
    const finished=work.finally(()=>{if(readInFlight.current===finished)readInFlight.current=null;});
    readInFlight.current=finished;return finished;
  },[]);
  useEffect(()=>{
    active.current=true;token.current=window.__n4EmailProof?.token??'';setMissing(!token.current);void refresh();
    const stop=watchAccountRefresh(refresh,()=>{generation.current++;reading.current++;readInFlight.current=null;if(!confirmedEmail.current)proofAccepted.current=false;setDone(false);if(!mutation.current)setNotice('Состояние входа изменилось. Проверьте аккаунт перед подтверждением.');});
    return()=>{active.current=false;stop();};
  },[refresh]);
  const login=async()=>{
    if(mutation.current)return;mutation.current=true;setBusy(true);setNotice('');
    try{
      const result=await submitCredentials(LOGIN_URL,email,password);if(!active.current)return;setPassword('');
      if(result.kind==='rejected')setNotice(result.message);await refresh();
    }finally{mutation.current=false;if(active.current)setBusy(false);}
  };
  const confirm=async()=>{
    if(mutation.current||!token.current)return;mutation.current=true;setBusy(true);setNotice('');const actor=generation.current;
    try{
      if(registration&&!me?.authenticated){
        const device=await fetch('/api/v1/auth/device',{method:'POST',credentials:'same-origin',cache:'no-store'});
        if(!device.ok)throw new Error('device');
      }
      if(actor!==generation.current)return;
      const outcome=await emailProofRequest(registration?'register':'verify',token.current,password);
      if(!active.current||actor!==generation.current)return;
      setPassword('');
      if(outcome.kind==='complete'){
        proofAccepted.current=true;acceptedGeneration.current=actor;
        token.current='';if(window.__n4EmailProof)window.__n4EmailProof.token='';
        await refresh();
        if(active.current&&actor===generation.current&&currentMe.current?.authenticated&&currentMe.current.email_verified===true){
          confirmedEmail.current=currentMe.current.email??null;setDone(true);notifyAuthStateChanged();
        }else if(active.current)setNotice('Подтверждение принято, но не удалось проверить текущий аккаунт. Повторите проверку.');
      }else if(outcome.kind==='error'){
        setPasswordRequired(outcome.code==='registration_password_required'||passwordRequired);
        setNotice(outcome.message);
        if(outcome.code==='verification_invalid'){token.current='';if(window.__n4EmailProof)window.__n4EmailProof.token='';setMissing(true);}
        if(outcome.code==='authentication_required'||outcome.code==='already_authenticated')await refresh();
      }
    }catch{if(active.current)setNotice('Нет соединения. Проверьте сеть и повторите подтверждение.');}
    finally{mutation.current=false;if(active.current)setBusy(false);}
  };
  const signOut=async()=>{
    if(mutation.current)return;mutation.current=true;setBusy(true);
    try{
      await logoutSettingsAccount();notifyAuthStateChanged();await refresh();
      if(!currentMe.current||currentMe.current.authenticated||currentMe.current.session_reset_required){setNotice('Не удалось подтвердить выход. Повторите проверку входа.');return;}
      setNotice('Вы вышли. Если исходная сессия была отозвана, запросите новое письмо.');
    }
    catch{setNotice('Не удалось выйти. Попробуйте ещё раз.');}finally{mutation.current=false;setBusy(false);}
  };
  return <main className={styles.screen}>
    <h1>{done?'Почта подтверждена':registration?'Подтвердите регистрацию':'Подтвердите почту'}</h1>
    {done?<><p role="status">{registration?'Аккаунт создан после подтверждения почты.':'Адрес подтверждён.'} В другой установленной PWA войдите в этот аккаунт обычным способом.</p><a className="btn btn--primary btn--wide" href="/settings">Продолжить в приложении</a></>
      : missing?<><p role="alert">Ссылка отсутствует или устарела. Снова откройте письмо. После обновления страницы ссылка не сохраняется.</p><a className="btn btn--ghost btn--wide" href="/settings">Войти и запросить новое письмо</a></>
      : me===null?<><p role="status">{notice||'Проверяем вход…'}</p><button className={styles.secondary} onClick={()=>void refresh()}>Повторить проверку</button></>
      : me.session_reset_required?<><p>Прежний аккаунт недоступен. Можно продолжить без него; это не отменяет удаление его данных.</p><button className={styles.secondary} disabled={busy} onClick={()=>void signOut()}>Продолжить без аккаунта</button>{notice?<p role="alert">{notice}</p>:null}</>
      : !registration&&!me.authenticated?<><p>Войдите в тот же аккаунт, для которого запрашивали письмо. Ссылка сама по себе не выполняет вход.</p>
        <EmailCredentialsForm mode="login" loginOnly email={email} password={password} pending={busy} accepted={false} notice={notice?{kind:'error',text:notice}:null}
          onMode={()=>{}} onEmail={setEmail} onPassword={setPassword} onSubmit={()=>void login()} onRefresh={()=>void refresh()}/></>
      : registration&&me.authenticated?<><p>Вы уже вошли как {me.email??'аккаунт Telegram'}. Для новой регистрации нужен исходный анонимный контекст или исходный пароль после выхода.</p><button className={styles.secondary} disabled={busy} onClick={()=>void signOut()}>Выйти на этом устройстве</button></>
      : <form className={styles.form} onSubmit={event=>{event.preventDefault();void confirm();}}>
        <p>{registration?'Нажмите кнопку, чтобы завершить регистрацию. Если письмо открыто в другом браузере, потребуется пароль, указанный при регистрации.':`Вы вошли как ${me.email??'аккаунт Telegram'}. Подтвердите адрес только для этого аккаунта.`}</p>
        {passwordRequired?<label>Пароль при регистрации<input type="password" autoComplete="current-password" required minLength={8} disabled={busy} value={password} onChange={event=>setPassword(event.target.value)}/></label>:null}
        <button className={styles.primary} type="submit" disabled={busy}>{busy?'Подтверждаем…':registration?'Подтвердить регистрацию':'Подтвердить адрес'}</button>
        {notice?<p role="alert" className={styles.error}>{notice}</p>:null}
        {!registration?<button className={styles.secondary} type="button" disabled={busy} onClick={()=>void signOut()}>Войти в другой аккаунт</button>:null}
      </form>}
    {!done?<a className="btn btn--ghost btn--wide" href="/settings">Вернуться в приложение</a>:null}
  </main>;
}
