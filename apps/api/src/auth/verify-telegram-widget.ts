import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export interface VerifiedTelegramWidget { readonly telegramUserId: string; readonly hash: string }
const allowed = new Set(['id', 'auth_date', 'first_name', 'last_name', 'username', 'photo_url', 'hash']);

/** Login Widget uses SHA256(bot token), unlike Mini App initData's WebAppData key. */
export function verifyTelegramWidget(value: unknown, botToken: string): VerifiedTelegramWidget | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  if (Object.keys(data).some((key) => !allowed.has(key))) return null;
  if (typeof data.hash !== 'string' || !/^[a-f0-9]{64}$/i.test(data.hash)) return null;
  if (typeof data.id !== 'number' || !Number.isSafeInteger(data.id) || data.id <= 0 || typeof data.auth_date !== 'number' || !Number.isSafeInteger(data.auth_date)) return null;
  const fields = Object.keys(data).filter((key) => key !== 'hash').sort();
  if (fields.some((key) => key !== 'id' && key !== 'auth_date' && (typeof data[key] !== 'string' || (data[key] as string).length > 4096))) return null;
  const check = fields.map((key) => `${key}=${String(data[key])}`).join('\n');
  const secret = createHash('sha256').update(botToken).digest();
  const hash = createHmac('sha256', secret).update(check).digest('hex');
  if (!timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(data.hash, 'hex'))) return null;
  const age = Math.floor(Date.now() / 1000) - data.auth_date;
  if (age < -30 || age > 300) return null;
  return { telegramUserId: String(data.id), hash };
}
