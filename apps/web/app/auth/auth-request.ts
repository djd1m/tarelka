import { notifyAuthStateChanged } from './auth-lifecycle';

// Вход по почте (OWN-012) — сетевые обёртки без DOM: `/api/v1/auth/register|login|logout|me`,
// `/api/v1/partner/invites/:token`, `/api/v1/partner/enroll`. Пути только относительные
// (`connect-src 'self'`).

export const ME_URL = '/api/v1/auth/me';
export const REGISTER_URL = '/api/v1/auth/register';
export const LOGIN_URL = '/api/v1/auth/login';
export const LOGOUT_URL = '/api/v1/auth/logout';
export const ENROLL_URL = '/api/v1/partner/enroll';

export interface Me {
  readonly authenticated: boolean;
  readonly email?: string | null;
  readonly email_verified?: boolean;
  readonly email_verification_available?: boolean;
  readonly session_reset_required?: boolean;
  readonly telegram_linked?: boolean;
  readonly tier?: string;
  readonly partner?: boolean;
  readonly owner?: boolean;
}

export function accountEnvelope(body: unknown): Me {
  const data = body && typeof body === 'object' && 'data' in body ? body.data : null;
  if (!data || typeof data !== 'object' || !('authenticated' in data) || typeof data.authenticated !== 'boolean') throw new Error('Не удалось проверить вход.');
  const row = data as Record<string, unknown>;
  if (row.email !== undefined && row.email !== null && typeof row.email !== 'string'
    || row.tier !== undefined && typeof row.tier !== 'string'
    || ['owner','partner','telegram_linked','email_verified','email_verification_available','session_reset_required'].some(key => row[key] !== undefined && typeof row[key] !== 'boolean')) throw new Error('Не удалось проверить вход.');
  return data as Me;
}
export async function fetchMe(signal?: AbortSignal): Promise<Me> {
  const response = await fetch(ME_URL, { credentials: 'same-origin', cache: 'no-store', signal });
  if (!response.ok) throw new Error('Не удалось проверить вход.');
  return accountEnvelope(await response.json());
}

export type CredentialsOutcome =
  | { readonly kind: 'ok'; readonly email: string; readonly diaryMigrated: number }
  | { readonly kind: 'verification_required'; readonly email: string }
  | { readonly kind: 'rejected'; readonly message: string; readonly code?: string; readonly retryAfter?: number; readonly verificationPending?: boolean };

const MESSAGES: Record<string, string> = {
  invalid_email: 'Почта не похожа на адрес.',
  invalid_password: 'Пароль — от 8 до 200 знаков.',
  email_taken: 'На эту почту уже есть аккаунт — войдите.',
  invalid_credentials: 'Почта или пароль неверны.',
  account_erasing: 'Аккаунт удаляется, вход закрыт.',
  email_unavailable: 'Отправка писем пока не подключена. Регистрация станет доступна позже. Вход и работа без аккаунта доступны.',
  email_delivery_unknown: 'Не удалось подтвердить отправку. Проверьте почту или повторите позже.',
  email_delivery_failed: 'Не удалось отправить письмо. Повторите позже.',
  already_authenticated: 'Вы уже вошли. Обновите аккаунт.',
  dependency_unavailable: 'Сервис временно недоступен — попробуйте через минуту.',
};

export async function submitCredentials(url: string, email: string, password: string): Promise<CredentialsOutcome> {
  let response: Response;
  notifyAuthStateChanged();
  try {
    response = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
  } catch {
    return { kind: 'rejected', message: 'Нет соединения — проверьте сеть.' };
  } finally { notifyAuthStateChanged(); }
  const body = (await response.json().catch(() => null)) as { data?: { email?: string; diary_migrated?: number; verification_required?: boolean }; error?: { code?: string } } | null;
  if (url === REGISTER_URL && response.status === 202 && body?.data?.verification_required === true && typeof body.data.email === 'string') return { kind: 'verification_required', email: body.data.email };
  if (url === LOGIN_URL && response.status === 200 && typeof body?.data?.email === 'string') {
    return { kind: 'ok', email: body.data.email, diaryMigrated: body.data.diary_migrated ?? 0 };
  }
  if (response.status === 429) return { kind: 'rejected', code: 'rate_limited', retryAfter: Number(response.headers.get('Retry-After')) || 60, message: 'Слишком много попыток — подождите перед повторной отправкой.' };
  const code = body?.error?.code;
  return { kind: 'rejected', code, verificationPending: code === 'email_delivery_unknown' || code === 'email_delivery_failed', message: (code !== undefined && MESSAGES[code]) || `Сервер ответил неожиданно (${response.status}).` };
}

export async function logout(): Promise<void> {
  notifyAuthStateChanged();
  try { await fetch(LOGOUT_URL, { method: 'POST', credentials: 'same-origin' }).catch(() => undefined); }
  finally { notifyAuthStateChanged(); }
}

export function buildInvitePreviewUrl(token: string): string {
  return `/api/v1/partner/invites/${encodeURIComponent(token)}`;
}

export type EnrollOutcome = { readonly kind: 'ok' } | { readonly kind: 'rejected'; readonly message: string };

export async function enroll(token: string): Promise<EnrollOutcome> {
  const response = await fetch(ENROLL_URL, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  }).catch(() => null);
  if (response === null) return { kind: 'rejected', message: 'Нет соединения.' };
  if (response.status === 200) return { kind: 'ok' };
  const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  if (response.status === 410) return { kind: 'rejected', message: 'Приглашение просрочено или уже использовано.' };
  if (response.status === 409) return { kind: 'rejected', message: body?.error?.message ?? 'Приглашение нельзя принять этим аккаунтом.' };
  if (response.status === 401) return { kind: 'rejected', message: 'Сначала войдите или зарегистрируйтесь.' };
  return { kind: 'rejected', message: body?.error?.message ?? `Сервер ответил неожиданно (${response.status}).` };
}
