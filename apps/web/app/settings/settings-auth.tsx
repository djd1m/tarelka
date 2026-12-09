'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { watchAccountRefresh } from '../auth/account-refresh';
import { notifyAuthStateChanged } from '../auth/auth-lifecycle';
import { EmailVerification } from './email-verification';
import { LOGIN_URL, REGISTER_URL, submitCredentials, type Me } from '../auth/auth-request';
import { DeleteDataScreen } from './delete-data';
import { EmailCredentialsForm, type AuthMode } from './email-auth';
import { TelegramLoginButton } from './telegram-login-button';
import { SettingsDialog } from './settings-dialog';
import { cabinetLabel, createSettingsAccountLoader, credentialSuccessMessage, logoutSettingsAccount, readSettingsAccount, type AccountState } from './settings-request';
import styles from './settings.module.css';
import { PwaInstallPanel } from '../pwa/install-panel';
import { PwaReminderPanel } from '../pwa/reminder-panel';

type Notice = { readonly kind: 'ok' | 'error'; readonly text: string };

export function SettingsAuth({ botDeepLink, nonce }: { readonly botDeepLink: string; readonly nonce?: string }) {
  const [account, setAccount] = useState<AccountState>({ kind: 'loading' });
  const [authOpen, setAuthOpen] = useState(false);
  const [pwaOpen, setPwaOpen] = useState(false);
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [credentialPhase, setCredentialPhase] = useState<'idle' | 'pending' | 'accepted'>('idle');
  const [acceptedEmail, setAcceptedEmail] = useState<string | null>(null);
  const [acceptedMessage, setAcceptedMessage] = useState<string | null>(null);
  const [verificationPending, setVerificationPending] = useState(false);
  const [retryAt, setRetryAt] = useState(0);
  const [logoutPending, setLogoutPending] = useState(false);
  const [logoutAccepted, setLogoutAccepted] = useState(false);
  const [erasing, setErasing] = useState(false);
  const [privacyPending, setPrivacyPending] = useState(false);
  const privacyBusy = useRef(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const active = useRef(true);
  const reader = useRef<ReturnType<typeof createSettingsAccountLoader> | null>(null);
  if (!reader.current) reader.current = createSettingsAccountLoader(setAccount);
  const mutation = useRef(false);
  const focusAfterLogout = useRef(false);
  const afterEraseLogout = useRef(false);
  const lastActor = useRef<Me | null>(null);
  const camera = useRef<HTMLAnchorElement>(null);
  const login = useRef<HTMLButtonElement>(null);

  const invalidateRead = useCallback(() => reader.current?.invalidate(), []);
  const refresh = useCallback(async (): Promise<void> => { if (active.current) await reader.current?.refresh(); }, []);
  const privacyBusyChanged = useCallback((busy: boolean): void => { privacyBusy.current = busy; setPrivacyPending(busy); }, []);
  useEffect(() => {
    active.current = true; void refresh();
    const stop = watchAccountRefresh(refresh, () => { invalidateRead(); setErasing(false); });
    return () => { active.current = false; invalidateRead(); stop(); };
  }, [refresh, invalidateRead]);

  const closeAuth = useCallback(() => { setAuthOpen(false); setPassword(''); }, []);
  useEffect(() => {
    if (account.kind !== 'ready') return;
    if (account.me.session_reset_required) { closeAuth(); setVerificationPending(false); setRetryAt(0); }
    const previous = lastActor.current;
    if (previous && (previous.authenticated !== account.me.authenticated || previous.email !== account.me.email)
      && !mutation.current && credentialPhase !== 'accepted' && !logoutAccepted) setNotice(null);
    lastActor.current = account.me;
    if (credentialPhase === 'accepted') {
      setCredentialPhase('idle'); setAcceptedMessage(null);
      if (account.me.authenticated && account.me.email === acceptedEmail) {
        setNotice({ kind: 'ok', text: acceptedMessage ?? 'Вы вошли.' }); closeAuth();
      } else {
        // A confirmed guest is different from an unavailable read: allow a fresh explicit login.
        setMode('login'); setPassword('');
        setNotice({ kind: 'error', text: 'Вход не подтверждён. Войдите ещё раз.' });
      }
    }
    if (logoutAccepted) {
      const loggedOut = !account.me.authenticated && account.me.session_reset_required !== true;
      setLogoutAccepted(false);
      setNotice(!loggedOut
        ? { kind: 'error', text: 'Не удалось подтвердить выход. Попробуйте выйти ещё раз.' }
        : { kind: 'ok', text: afterEraseLogout.current ? 'Вы продолжаете без аккаунта. Удаление прежних данных продолжается в течение 72 часов.' : 'Вы вышли на этом устройстве.' });
      if (loggedOut) { setErasing(false); focusAfterLogout.current = true; }
    }
  }, [account, credentialPhase, acceptedMessage, acceptedEmail, logoutAccepted, closeAuth]);

  const submit = async (): Promise<void> => {
    if (mutation.current || privacyBusy.current || credentialPhase !== 'idle') return;
    mutation.current = true; invalidateRead(); setCredentialPhase('pending'); setNotice(null);
    try {
      const outcome = await submitCredentials(mode === 'login' ? LOGIN_URL : REGISTER_URL, email, password);
      if (!active.current) return;
      if (outcome.kind === 'verification_required') {
        setVerificationPending(true); setRetryAt(Date.now() + 60000); setPassword(''); setCredentialPhase('idle');
        setNotice({ kind: 'ok', text: 'Проверьте почту. Письмо принято к отправке; аккаунт будет создан после подтверждения.' });
        return;
      }
      if (outcome.kind === 'rejected') {
        if (outcome.verificationPending) { setVerificationPending(true); setRetryAt(Date.now() + 60000); setPassword(''); }
        if (outcome.retryAfter) setRetryAt(Date.now() + outcome.retryAfter * 1000);
      }
      const message = credentialSuccessMessage(outcome, mode);
      if (message !== null) {
        setPassword(''); setAcceptedEmail(outcome.kind === 'ok' ? outcome.email : null); setAcceptedMessage(message); setCredentialPhase('accepted');
        await refresh();
      } else {
        setCredentialPhase('idle');
        setNotice({ kind: 'error', text: outcome.kind === 'rejected' ? outcome.message : 'Не удалось подтвердить вход. Проверьте аккаунт и попробуйте ещё раз.' });
      }
    } catch {
      if (active.current) { setCredentialPhase('idle'); setNotice({ kind: 'error', text: 'Не удалось завершить вход. Попробуйте ещё раз.' }); }
    } finally { mutation.current = false; }
  };
  const signOut = async (): Promise<void> => {
    if (mutation.current || privacyBusy.current) return;
    afterEraseLogout.current = erasing;
    mutation.current = true; invalidateRead(); setLogoutPending(true); setNotice(null);
    try {
      const erasureRecovery = erasing || (account.kind === 'ready' && account.me.session_reset_required === true);
      if (!erasureRecovery) notifyAuthStateChanged();
      try { await logoutSettingsAccount(); } finally { if (!erasureRecovery) notifyAuthStateChanged(); }
      if (erasureRecovery) {
        const current = await readSettingsAccount();
        if (current.authenticated || current.session_reset_required) throw new Error('guest state not confirmed');
        notifyAuthStateChanged();
      }
      if (!active.current) return;
      setLogoutAccepted(true); await refresh();
    } catch {
      if (active.current) setNotice({ kind: 'error', text: 'Не удалось выйти. Проверьте соединение и попробуйте ещё раз.' });
    } finally { mutation.current = false; if (active.current) setLogoutPending(false); }
  };
  const me: Me | undefined = account.kind === 'ready' ? account.me : undefined;
  const recoveryRequired = erasing || me?.session_reset_required === true;
  const accountBusy = credentialPhase !== 'idle' || logoutPending || logoutAccepted || privacyPending;
  useEffect(() => {
    if (focusAfterLogout.current && !accountBusy && account.kind === 'ready' && !account.me.authenticated && !account.me.session_reset_required) {
      login.current?.focus(); focusAfterLogout.current = false;
    }
  }, [account, accountBusy]);
  const acceptedNotice: Notice | null = credentialPhase === 'accepted' ? {
    kind: account.kind === 'loading' ? 'ok' : 'error',
    text: account.kind === 'loading' ? 'Вход выполнен. Обновляем аккаунт…' : account.kind === 'ready' ? 'Вход не подтверждён. Войдите ещё раз.' : 'Вход выполнен, но не удалось обновить аккаунт. Повторите проверку входа.',
  } : null;
  const visibleNotice = acceptedNotice ?? notice;
  const openAuth = (): void => { if (privacyBusy.current || recoveryRequired) return; setMode(verificationPending ? 'register' : 'login'); setAuthOpen(true); setNotice(null); };

  return <main className={styles.screen}>
    <header className={styles.header}>
      <a className={styles.brand} href="/" ref={camera}><span className={styles.plate} aria-hidden="true" /><span><strong>Тарелка</strong><small>К камере</small></span></a>
      <a className={styles.diary} href="/diary">Дневник <span aria-hidden="true">↗</span></a>
    </header>
    <div className={styles.heading}><h1>Настройки</h1><p>Аккаунт, подписка и ваши данные.</p></div>
    <section className={styles.account} aria-label="Аккаунт" aria-busy={account.kind === 'loading'}>
      <span className={styles.avatar} aria-hidden="true">{me?.authenticated ? me.email ? '@' : '↗' : '◎'}</span>
      <div className={styles.accountCopy}>
        <strong>{erasing ? 'Удаление аккаунта запущено' : recoveryRequired ? 'Прежний аккаунт недоступен' : account.kind === 'loading' ? 'Проверяем вход…' : account.kind === 'error' ? 'Не удалось проверить вход' : me?.authenticated ? me.email ?? 'Вход через Telegram' : 'Войдите в аккаунт'}</strong>
        <small>{erasing ? 'Данные будут стёрты в течение 72 часов' : recoveryRequired ? 'Продолжите без прежнего аккаунта' : me?.authenticated ? `${me.email ? 'Вход по почте' : 'На этом устройстве'}${me.owner ? ' · владелец' : ''}${me.partner ? ' · партнёр' : ''}` : account.kind === 'error' ? account.message : 'Для подписки и кабинета'}</small>
      </div>
      {!recoveryRequired && account.kind === 'ready' ? me?.authenticated
        ? <button type="button" className={styles.smallAction} disabled={accountBusy} aria-label="Выйти на этом устройстве" onClick={() => void signOut()}>{logoutPending ? 'Выходим…' : 'Выйти'}</button>
        : <button type="button" className={styles.primary} ref={login} onClick={openAuth} disabled={accountBusy}>Войти</button>
        : null}
    </section>
    {me?.authenticated && !recoveryRequired ? <EmailVerification key={me.email ?? 'telegram'} me={me} onRefresh={refresh} disabled={accountBusy} /> : null}
    {recoveryRequired ? <section className={styles.verification}><p>{erasing ? 'Удаление прежнего аккаунта продолжается в течение 72 часов. Можно выйти на этом устройстве и продолжить анонимно.' : 'Можно продолжить без прежнего аккаунта. Это не отменяет удаление его данных.'}</p><button className={styles.secondary} type="button" disabled={accountBusy} onClick={() => void signOut()}>{logoutPending ? 'Выходим…' : 'Продолжить без аккаунта'}</button></section> : null}
    {account.kind === 'error' ? <div className={styles.accountError}><p role="alert">{account.message}</p><button className={styles.secondary} type="button" onClick={() => void refresh()}>Повторить</button></div> : null}
    {!authOpen && visibleNotice ? <p className={visibleNotice.kind === 'error' ? styles.error : styles.notice} role={visibleNotice.kind === 'error' ? 'alert' : 'status'}>{visibleNotice.text}</p> : null}
    {!authOpen && credentialPhase === 'accepted' && account.kind === 'ready' && !account.me.authenticated ? <button className={styles.secondary} type="button" onClick={() => void refresh()}>Обновить аккаунт</button> : null}
    <nav className={styles.group} aria-label="Разделы настроек">
      <a className={styles.row} href="/pro"><span className={styles.icon} aria-hidden="true">◉</span><span className={styles.rowCopy}><strong>Подписка</strong><small>Бесплатный доступ и Pro</small></span><span aria-hidden="true">›</span></a>
      <a className={styles.row} href="/support"><span className={styles.icon} aria-hidden="true">?</span><span className={styles.rowCopy}><strong>Поддержка</strong><small>Помощь команды Тарелки</small></span><span aria-hidden="true">›</span></a>
      <a className={styles.row} href="/cabinet"><span className={styles.icon} aria-hidden="true">▦</span><span className={styles.rowCopy}><strong>{cabinetLabel(me)}</strong><small>{me?.authenticated && (me.owner || me.partner) ? 'Ваш кабинет и отчёты' : 'Как стать партнёром'}</small></span><span aria-hidden="true">›</span></a>
    </nav>
    <details className={styles.privacy} onToggle={event => setPwaOpen(event.currentTarget.open)}>
      <summary><span className={styles.icon} aria-hidden="true">▣</span><span className={styles.rowCopy}><strong>Приложение и напоминания</strong><small>Установка и уведомления</small></span><span className={styles.chevron} aria-hidden="true">›</span></summary>
      <div className={styles.privacyExplanation}><PwaInstallPanel busy={accountBusy || authOpen} /><PwaReminderPanel active={pwaOpen} busy={accountBusy || authOpen || recoveryRequired} /></div>
    </details>
    <DeleteDataScreen account={account} accountBusy={accountBusy} erasing={recoveryRequired} onSignIn={openAuth} onRefresh={refresh} onBusyChange={privacyBusyChanged} onErasing={() => { if (active.current) { setErasing(true); void refresh(); } }} />
    <SettingsDialog open={authOpen} title={mode === 'register' ? 'Создать аккаунт' : 'Вход в аккаунт'} onDismiss={closeAuth} fallbackFocus={() => login.current ?? camera.current}>
      <EmailCredentialsForm mode={mode} email={email} password={password} onMode={setMode} onEmail={(value) => { setEmail(value); setVerificationPending(false); setRetryAt(0); }} onPassword={setPassword} verificationPending={verificationPending} registrationAvailable={me?.email_verification_available} retryAt={mode === 'register' ? retryAt : 0} pending={credentialPhase === 'pending' || (credentialPhase === 'accepted' && account.kind === 'loading')} accepted={credentialPhase === 'accepted'} notice={visibleNotice} onSubmit={() => void submit()} onRefresh={() => void refresh()} />
      {authOpen && credentialPhase === 'idle' ? <div className={styles.telegram}><p className={styles.separator}>или</p><TelegramLoginButton botDeepLink={botDeepLink} nonce={nonce} /></div> : null}
      <p className={styles.help}>Аккаунт нужен для подписки и кабинета. Снимать и вести дневник можно и без него.</p>
    </SettingsDialog>
  </main>;
}
