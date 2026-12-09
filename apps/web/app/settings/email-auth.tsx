'use client';

import { useCallback, useEffect, useState } from 'react';
import { fetchMe, LOGIN_URL, logout, REGISTER_URL, submitCredentials, type Me } from '../auth/auth-request';
import { credentialSuccessMessage } from './settings-request';
import { LegalLinks } from '../legal/legal-links';
import styles from './settings.module.css';

export type AuthMode = 'login' | 'register';

/** Controlled form: the screen keeps ownership of an issued request when this dialog is closed. */
export function EmailCredentialsForm({ mode, email, password, pending, accepted, notice, onMode, onEmail, onPassword, onSubmit, onRefresh }: {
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
  return <>
    <div className={styles.modes} role="group" aria-label="Вход или регистрация">
      <button type="button" aria-pressed={mode === 'login'} disabled={blocked} onClick={() => onMode('login')}>Вход</button>
      <button type="button" aria-pressed={mode === 'register'} disabled={blocked} onClick={() => onMode('register')}>Регистрация</button>
    </div>
    <form className={styles.form} onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
      <label htmlFor="auth-email">Почта
        <input id="auth-email" type="email" inputMode="email" autoComplete="email" required value={email} disabled={blocked} onChange={(event) => onEmail(event.target.value)} />
      </label>
      <label htmlFor="auth-password">Пароль{mode === 'register' ? ' (от 8 знаков)' : ''}
        <input id="auth-password" type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} required minLength={8} value={password} disabled={blocked} onChange={(event) => onPassword(event.target.value)} />
      </label>
      {mode === 'register' ? <div className={styles.legal}>
        <p>Перед регистрацией ознакомьтесь с документами.</p>
        <LegalLinks newTab />
      </div> : null}
      {!accepted ? <button className={styles.primary} type="submit" disabled={pending}>{pending ? 'Проверяем…' : mode === 'login' ? 'Войти' : 'Создать аккаунт'}</button> : null}
      {notice ? <p className={notice.kind === 'error' ? styles.error : styles.help} role={notice.kind === 'error' ? 'alert' : 'status'}>{notice.text}</p> : null}
      {accepted ? <button className={styles.secondary} type="button" disabled={pending} onClick={onRefresh}>Обновить аккаунт</button> : null}
    </form>
  </>;
}

/** Backward-compatible embedded auth entry for partner invitations; shares the same form markup. */
export function EmailAuth({ onChange }: { readonly onChange?: (me: Me) => void }): React.JSX.Element {
  const [me, setMe] = useState<Me | null>(null);
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<{ readonly kind: 'ok' | 'error'; readonly text: string } | null>(null);
  const refresh = useCallback(async (): Promise<void> => {
    const current = await fetchMe(); setMe(current); onChange?.(current);
  }, [onChange]);
  useEffect(() => { void refresh(); }, [refresh]);
  const submit = async (): Promise<void> => {
    if (pending) return;
    setPending(true); setNotice(null);
    try {
      const outcome = await submitCredentials(mode === 'login' ? LOGIN_URL : REGISTER_URL, email, password);
      const message = credentialSuccessMessage(outcome, mode);
      if (message !== null) { setPassword(''); setNotice({ kind: 'ok', text: message }); await refresh(); }
      else setNotice({ kind: 'error', text: outcome.kind === 'rejected' ? outcome.message : 'Не удалось подтвердить вход.' });
    } catch { setNotice({ kind: 'error', text: 'Не удалось проверить вход. Попробуйте ещё раз.' }); }
    finally { setPending(false); }
  };
  if (me === null) return <p className="muted">Проверяем вход…</p>;
  if (me.authenticated) return <section className="card">
    <p>Вы вошли как <strong>{me.email ?? 'аккаунт Telegram'}</strong>{me.partner ? ' · партнёр' : ''}{me.owner ? ' · владелец' : ''}</p>
    {me.partner || me.owner ? <a className="btn btn--primary btn--wide" href="/cabinet">Открыть кабинет</a> : null}
    <button type="button" className="btn btn--ghost btn--wide" disabled={pending} onClick={() => { setPending(true); void logout().then(refresh).finally(() => setPending(false)); }}>Выйти на этом устройстве</button>
    {notice ? <p className={notice.kind === 'error' ? 'limit__error' : 'muted'}>{notice.text}</p> : null}
  </section>;
  return <section className="card">
    <EmailCredentialsForm mode={mode} email={email} password={password} pending={pending} accepted={false} notice={notice} onMode={setMode} onEmail={setEmail} onPassword={setPassword} onSubmit={() => void submit()} onRefresh={() => void refresh()} />
    <p className="muted">Аккаунт нужен для подписки и кабинета. Снимать и вести дневник можно и без него.</p>
  </section>;
}
