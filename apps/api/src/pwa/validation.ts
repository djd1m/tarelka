import type { PwaOptInInput, PwaPreferenceInput, PwaPreferences } from '@n4/shared';
import { decodeBase64Url, validateP256, validatePushEndpoint, type LivePushConfig } from './config.js';
const time = /^([01]\d|2[0-3]):[0-5]\d$/;
export const PWA_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function object(value: unknown, fields: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== fields.length || fields.some(k => !Object.hasOwn(value, k))) throw new Error('pwa_invalid_body');
  return value as Record<string, unknown>;
}
export function positiveInteger(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 1) throw new Error('pwa_invalid_body'); return value as number;
}
function meal(value: unknown): { enabled: boolean; time: string } {
  const m = object(value, ['enabled', 'time']);
  if (typeof m.enabled !== 'boolean' || typeof m.time !== 'string' || !time.test(m.time)) throw new Error('pwa_invalid_body');
  return { enabled: m.enabled, time: m.time };
}
export function parsePwaPreferences(value: unknown, now = Date.now()): PwaPreferences {
  const p = object(value, ['timezone', 'lunch', 'dinner', 'quiet', 'paused_until', 'show_remaining']);
  if (typeof p.timezone !== 'string' || p.timezone.length > 100 || !/^[A-Za-z0-9_+/-]+$/.test(p.timezone) || typeof p.show_remaining !== 'boolean') throw new Error('pwa_invalid_body');
  try { new Intl.DateTimeFormat('en', { timeZone: p.timezone }).format(0); } catch { throw new Error('pwa_invalid_body'); }
  const quiet = object(p.quiet, ['start', 'end']);
  if (typeof quiet.start !== 'string' || typeof quiet.end !== 'string' || !time.test(quiet.start) || !time.test(quiet.end)) throw new Error('pwa_invalid_body');
  const paused = p.paused_until;
  if (paused !== null && (typeof paused !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(paused) || !Number.isFinite(Date.parse(paused)) || Date.parse(paused) <= now || Date.parse(paused) > now + 90 * 86400000 || new Date(paused).toISOString().replace('.000Z','Z') !== paused.replace('.000Z','Z'))) throw new Error('pwa_invalid_body');
  return { timezone: p.timezone, lunch: meal(p.lunch), dinner: meal(p.dinner), quiet: { start: quiet.start, end: quiet.end }, paused_until: paused as string | null, show_remaining: p.show_remaining };
}
export function parsePwaOptIn(value: unknown, config: LivePushConfig, now = Date.now()): PwaOptInInput {
  const input = object(value, ['expected_generation', 'confirm_rebind', 'subscription', 'preferences']);
  if (typeof input.confirm_rebind !== 'boolean') throw new Error('pwa_invalid_body');
  const s = object(input.subscription, ['endpoint', 'expirationTime', 'keys']), keys = object(s.keys, ['p256dh', 'auth']);
  validatePushEndpoint(s.endpoint, config); validateP256(keys.p256dh); decodeBase64Url(keys.auth, 16);
  if (s.expirationTime !== null && (!Number.isSafeInteger(s.expirationTime) || (s.expirationTime as number) <= now || (s.expirationTime as number) > now + 90 * 86400000)) throw new Error('pwa_invalid_body');
  const preferences = parsePwaPreferences(input.preferences, now);
  if (!preferences.lunch.enabled && !preferences.dinner.enabled) throw new Error('pwa_invalid_body');
  return { expected_generation: positiveInteger(input.expected_generation), confirm_rebind: input.confirm_rebind, subscription: { endpoint: s.endpoint as string, expirationTime: s.expirationTime as number | null, keys: { p256dh: keys.p256dh as string, auth: keys.auth as string } }, preferences };
}
export function parsePwaPreferenceUpdate(value: unknown, now = Date.now()): PwaPreferenceInput {
  const p = object(value, ['expected_generation', 'expected_version', 'preferences']);
  return { expected_generation: positiveInteger(p.expected_generation), expected_version: positiveInteger(p.expected_version), preferences: parsePwaPreferences(p.preferences, now) };
}
