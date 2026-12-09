import { notifyAuthStateChanged } from './auth-lifecycle';

export interface TelegramLoginSDK {
  auth(options: { bot_id: number; lang: 'ru' }, callback: (result: unknown) => void): void | Promise<void>;
}
export interface TelegramChallenge { readonly nonce: string; readonly client_id: number; readonly expires_at: string }
export function isTelegramMiniApp(app: { initData?: string } | undefined): boolean {
  return typeof app?.initData === 'string' && app.initData.trim() !== '';
}
export async function prepareTelegramLogin(signal?: AbortSignal): Promise<TelegramChallenge> {
  const response = await fetch('/api/v1/auth/telegram/browser/challenge', { method: 'POST', credentials: 'same-origin', signal });
  const body: unknown = await response.json();
  const data = body && typeof body === 'object' && 'data' in body ? body.data : null;
  if (!response.ok || !data || typeof data !== 'object' || !('nonce' in data) || typeof data.nonce !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(data.nonce) || !('client_id' in data) || typeof data.client_id !== 'number' || !Number.isSafeInteger(data.client_id) || data.client_id <= 0 || !('expires_at' in data) || typeof data.expires_at !== 'string' || !Number.isFinite(Date.parse(data.expires_at))) throw new Error('Вход через Telegram временно недоступен. Попробуйте позже.');
  return { nonce: data.nonce, client_id: data.client_id, expires_at: data.expires_at };
}
export async function completeTelegramBrowserLogin(result: unknown, nonce: string, signal?: AbortSignal): Promise<boolean> {
  if (!result || typeof result !== 'object' || !('hash' in result) || typeof result.hash !== 'string') return false;
  notifyAuthStateChanged();
  try {
  const response = await fetch('/api/v1/auth/telegram/browser', { method: 'POST', credentials: 'same-origin', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ widget_user: result, nonce }) });
  return response.ok;
  } finally { notifyAuthStateChanged(); }
}
