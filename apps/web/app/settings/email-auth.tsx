'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { LOGIN_URL, REGISTER_URL, submitCredentials, type Me } from '../auth/auth-request';
import { watchAccountRefresh } from '../auth/account-refresh';
import { notifyAuthStateChanged } from '../auth/auth-lifecycle';
import { credentialSuccessMessage, createSettingsAccountLoader, logoutSettingsAccount, readSettingsAccount, type AccountState } from './settings-request';
import { EmailVerification } from './email-verification';
import { LegalLinks } from '../legal/legal-links';
import styles from './settings.module.css';

export type AuthMode = 'login' | 'register';

/** Controlled form: the screen keeps ownership of an issued request when this dialog is closed. */
export function EmailCredentialsForm({ mode, email, password, pending, accepted, notice, verificationPending=false, registrationAvailable, retryAt=0, loginOnly=false, onMode, onEmail, onPassword, onSubmit, onRefresh }: {
  readonly verificationPending?: boolean;
  readonly registrationAvailable?: boolean;
  readonly retryAt?: number;
  readonly loginOnly?: boolean;
  readonly mode: AuthMode;
  readonly email: string;
  readonly password: string;
  readonly pending: boolean;
  readonly accepted: boolean;
  readonly notice: { readonly kind: 'ok' | 'error'; readonly text: string } | null;
  readonly onMode: (mode: AuthMode) => void;
  readonly onEmail: (email: string) => void;
  readonly onPassword: (password: string) => void;
  readonly onSubmit: () => void;
  readonly onRefresh: () => void;
}) {
  const blocked = pending || accepted;
  const [now,setNow]=useState(0);
  useEffect(()=>{setNow(Date.now());if(retryAt<=Date.now())return;const timer=setInterval(()=>setNow(Date.now()),500);return()=>clearInterval(timer);},[retryAt]);
  const waiting=Math.max(0,Math.ceil((retryAt-now)/1000));
  const checkMail=mode==='register'&&verificationPending;
  const unavailable=mode==='register'&&registrationAvailable!==true;
  return <>
    {!loginOnly ? <div className={styles.modes} role="group" aria-label="Вход или регистрация">
      <button type="button" aria-pressed={mode === 'login'} disabled={blocked} onClick={() => onMode('login')}>Вход</button>
      <button type="button" aria-pressed={mode === 'register'} disabled={blocked} onClick={() => onMode('register')}>Регистрация</button>
    </div> : null}
    {unavailable ? <div><p className={styles.help} role="status">{registrationAvailable===false?'Отправка писем пока не подключена. Регистрация станет доступна позже. Войти в существующий аккаунт и работать без него можно сейчас.':'Доступность регистрации ещё не проверена. Обновите состояние аккаунта.'}</p><button className={styles.secondary} type="button" disabled={pending} onClick={onRefresh}>Обновить аккаунт</button></div> : <form className={styles.form} onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
      {checkMail ? <div role="status"><strong>Проверьте почту</strong><p className={styles.help}>Откройте ссылку из письма, если оно пришло. Аккаунт будет создан только после подтверждения. Для нового письма снова введите пароль.</p></div> : null}
      <label htmlFor="auth-email">Почта
        <input id="auth-email" type="email" inputMode="email" autoComplete="email" required value={email} disabled={blocked} onChange={(event) => onEmail(event.target.value)} />
      </label>
      <label htmlFor="auth-password">{checkMail?'Пароль для нового письма':'Пароль'}{mode === 'register' ? ' (от 8 знаков)' : ''}
        <input id="auth-password" type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} required minLength={8} value={password} disabled={blocked} onChange={(event) => onPassword(event.target.value)} />
      </label>
      {mode === 'register' ? <div className={styles.legal}>
        <p>Перед регистрацией ознакомьтесь с документами.</p>
        <LegalLinks newTab />
      </div> : null}
      {!accepted ? <button className={styles.primary} type="submit" disabled={pending || waiting>0}>{pending ? 'Проверяем…' : waiting>0 ? `Повторить через ${waiting} с` : mode === 'login' ? 'Войти' : checkMail ? 'Отправить ещё раз' : 'Отправить письмо подтверждения'}</button> : null}
      {notice ? <p className={notice.kind === 'error' ? styles.error : styles.help} role={notice.kind === 'error' ? 'alert' : 'status'}>{notice.text}</p> : null}
      {accepted ? <button className={styles.secondary} type="button" disabled={pending} onClick={onRefresh}>Обновить аккаунт</button> : null}
    </form>}
  </>;
}

/** Invitation entry keeps its public callback and uses the same controlled credential form. */
export function EmailAuth({ onChange }: { readonly onChange?: (me: Me) => void }): React.JSX.Element {
  const [account,setAccount]=useState<AccountState>({kind:'loading'});
  const [mode,setMode]=useState<AuthMode>('login'),[email,setEmail]=useState(''),[password,setPassword]=useState('');
  const [pending,setPending]=useState(false),[verificationPending,setVerificationPending]=useState(false),[retryAt,setRetryAt]=useState(0);
  const [notice,setNotice]=useState<{kind:'ok'|'error';text:string}|null>(null);
  const callback=useRef(onChange);callback.current=onChange;
  const active=useRef(true),busy=useRef(false),lastActor=useRef<Me|null>(null);
  const reader=useRef<ReturnType<typeof createSettingsAccountLoader>|null>(null);
  if(!reader.current)reader.current=createSettingsAccountLoader(state=>{
    setAccount(state);
    if(state.kind==='ready'){
      const previous=lastActor.current;
      if(previous&&(previous.authenticated!==state.me.authenticated||previous.email!==state.me.email)&&!busy.current)setNotice(null);
      lastActor.current=state.me;callback.current?.(state.me);
    }
  });
  const refresh=useCallback(async()=>{if(active.current)await reader.current?.refresh();},[]);
  useEffect(()=>{active.current=true;void refresh();const stop=watchAccountRefresh(refresh,()=>{reader.current?.invalidate();});return()=>{active.current=false;reader.current?.invalidate();stop();};},[refresh]);
  const submit=async()=>{
    if(busy.current)return;busy.current=true;setPending(true);setNotice(null);
    try{
      const outcome=await submitCredentials(mode==='login'?LOGIN_URL:REGISTER_URL,email,password);if(!active.current)return;
      if(outcome.kind==='verification_required'){
        setVerificationPending(true);setPassword('');setRetryAt(Date.now()+60000);setNotice(null);
      }else if(outcome.kind==='rejected'){
        if(outcome.verificationPending){setVerificationPending(true);setPassword('');setRetryAt(Date.now()+60000);}
        if(outcome.retryAfter)setRetryAt(Date.now()+outcome.retryAfter*1000);
        setNotice({kind:'error',text:outcome.message});
      }else{setPassword('');setNotice({kind:'ok',text:credentialSuccessMessage(outcome,mode)??'Проверяем вход…'});await refresh();}
    }finally{busy.current=false;if(active.current)setPending(false);}
  };
  const signOut=async()=>{
    if(busy.current)return;busy.current=true;setPending(true);setNotice(null);notifyAuthStateChanged();
    try{
      await logoutSettingsAccount();
      const current=await readSettingsAccount();
      if(current.authenticated||current.session_reset_required)throw new Error('guest state not confirmed');
      await refresh();setNotice({kind:'ok',text:'Вы вышли на этом устройстве.'});
    }catch{if(active.current)setNotice({kind:'error',text:'Не удалось выйти. Попробуйте ещё раз.'});}
    finally{notifyAuthStateChanged();busy.current=false;if(active.current)setPending(false);}
  };
  if(account.kind==='loading')return <p className="muted">Проверяем вход…</p>;
  if(account.kind==='error')return <section className="card"><p role="alert">{account.message}</p><button className="btn btn--ghost" onClick={()=>void refresh()}>Повторить проверку входа</button></section>;
  const me=account.me;
  if(me.session_reset_required)return <section className="card"><p>Прежний аккаунт недоступен. Можно продолжить без него; это не отменяет удаление его данных.</p>
    <button className="btn btn--ghost btn--wide" disabled={pending} onClick={()=>void signOut()}>Продолжить без аккаунта</button>
    {notice?<p role={notice.kind==='error'?'alert':'status'}>{notice.text}</p>:null}</section>;
  if(me.authenticated)return <section className="card">
    <p>Вы вошли как <strong>{me.email??'аккаунт Telegram'}</strong>{me.partner?' · партнёр':''}{me.owner?' · владелец':''}</p>
    <EmailVerification me={me} onRefresh={refresh} disabled={pending}/>
    {me.partner||me.owner?<a className="btn btn--primary btn--wide" href="/cabinet">Открыть кабинет</a>:null}
    <button className="btn btn--ghost btn--wide" disabled={pending} onClick={()=>void signOut()}>Выйти на этом устройстве</button>
    {notice?<p role={notice.kind==='error'?'alert':'status'}>{notice.text}</p>:null}
  </section>;
  return <section className="card"><EmailCredentialsForm mode={mode} email={email} password={password} pending={pending} accepted={false} notice={notice}
    verificationPending={verificationPending} registrationAvailable={me.email_verification_available} retryAt={mode==='register'?retryAt:0}
    onMode={setMode} onEmail={value=>{setEmail(value);setVerificationPending(false);setRetryAt(0);}} onPassword={setPassword} onSubmit={()=>void submit()} onRefresh={()=>void refresh()}/>
    <p className="muted">Снимать и вести дневник можно без аккаунта.</p></section>;
}
