import { LOGOUT_URL, ME_URL, type CredentialsOutcome, type Me } from '../auth/auth-request';

export type AccountState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly me: Me }
  | { readonly kind: 'error'; readonly message: string };
export type PrivacyScope = 'withdraw_consent' | 'erase_all';
export type PrivacyOutcome =
  | { readonly kind: 'accepted' }
  | { readonly kind: 'already_erasing' }
  | { readonly kind: 'unauthenticated'; readonly message: string }
  | { readonly kind: 'error'; readonly message: string };

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Settings is stricter than the legacy shared reader used by invitations. Errors are not guests. */
export async function readSettingsAccount(signal?: AbortSignal): Promise<Me> {
  const response = await fetch(ME_URL, { credentials: 'same-origin', cache: 'no-store', signal });
  const body: unknown = await response.json();
  const data = record(body) ? body.data : undefined;
  if (!response.ok || !record(data) || typeof data.authenticated !== 'boolean'
    || (data.email !== undefined && data.email !== null && typeof data.email !== 'string')
    || (data.tier !== undefined && typeof data.tier !== 'string')
    || ['owner', 'partner', 'telegram_linked'].some((key) => data[key] !== undefined && typeof data[key] !== 'boolean')) {
    throw new Error('Не удалось проверить вход. Попробуйте ещё раз.');
  }
  return {
    authenticated: data.authenticated,
    email: data.email as string | null | undefined,
    tier: data.tier as string | undefined,
    owner: data.owner as boolean | undefined,
    partner: data.partner as boolean | undefined,
    telegram_linked: data.telegram_linked as boolean | undefined,
  };
}

/** One request owner per screen. Even a transport that ignores abort cannot commit an old identity. */
export function createSettingsAccountLoader(onChange: (state: AccountState) => void) {
  let generation = 0;
  let controller: AbortController | null = null;
  const invalidate = (): void => { generation++; controller?.abort(); };
  return {
    invalidate,
    async refresh(): Promise<void> {
      invalidate();
      const current = generation;
      const attempt = new AbortController(); controller = attempt;
      onChange({ kind: 'loading' });
      try {
        const me = await readSettingsAccount(attempt.signal);
        if (current === generation) onChange({ kind: 'ready', me });
      } catch {
        if (current === generation && !attempt.signal.aborted) onChange({ kind: 'error', message: 'Не удалось проверить вход. Проверьте соединение и попробуйте ещё раз.' });
      }
    },
  };
}

export async function logoutSettingsAccount(): Promise<void> {
  const response = await fetch(LOGOUT_URL, { method: 'POST', credentials: 'same-origin' });
  if (!response.ok) throw new Error('Не удалось выйти. Попробуйте ещё раз.');
}

export function cabinetLabel(me?: Me): string {
  return me?.authenticated && me.owner ? 'Кабинет'
    : me?.authenticated && me.partner ? 'Партнёрский кабинет' : 'Партнёрская программа';
}

/** Only explicit current success is success. The email-verification feature extends this adapter. */
export function credentialSuccessMessage(outcome: CredentialsOutcome, mode: 'login' | 'register'): string | null {
  if (outcome.kind !== 'ok') return null;
  if (mode === 'register') return 'Аккаунт создан. Всё, что вы делали на этом устройстве, теперь привязано к нему.';
  return outcome.diaryMigrated > 0 ? `Вы вошли. Записей дневника перенесено на аккаунт: ${outcome.diaryMigrated}.` : 'Вы вошли.';
}

export async function requestPrivacyAction(scope: PrivacyScope): Promise<PrivacyOutcome> {
  let response: Response;
  try {
    response = await fetch('/api/v1/account', {
      method: 'DELETE', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: true, scope }),
    });
  } catch {
    return { kind: 'error', message: 'Нет соединения. Действие не подтверждено — проверьте сеть и попробуйте ещё раз.' };
  }
  const body: unknown = await response.json().catch(() => null);
  if (response.status === 401) return { kind: 'unauthenticated', message: 'Для этого действия нужно войти в аккаунт. Проверьте вход и попробуйте ещё раз.' };
  if (response.status === 409 && record(body) && record(body.error) && body.error.code === 'erasure_already_running') return { kind: 'already_erasing' };
  if (response.ok && record(body) && record(body.data) && body.data.accepted === true) return { kind: 'accepted' };
  return { kind: 'error', message: response.status === 422
    ? 'Подтверждение не принято. Откройте действие и подтвердите его ещё раз.'
    : 'Не удалось выполнить действие. Попробуйте ещё раз.' };
}
