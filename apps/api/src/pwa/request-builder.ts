import webPush from 'web-push';
import type { PwaBrowserSubscription, PwaPushPayload, PwaSendAdmission } from '@n4/shared';
import type { PwaSealedSecret } from '@n4/db';
import { buildPushConfig, decodeBase64Url, validateP256, validatePushEndpoint, type LivePushConfig } from './config.js';
import { openPushSecret } from './crypto.js';
import { object, PWA_UUID } from './validation.js';

export interface PushRequest {
  readonly endpoint: string;
  readonly body: Buffer;
  readonly headers: Readonly<Record<string, string | number>>;
}
/** Copy and validate local config once; callers retain no mutable key buffers. */
export function copyLivePushConfig(config: LivePushConfig): LivePushConfig {
  return buildPushConfig({ N4_PUSH_MODE: config.mode, N4_PUSH_VAPID_PUBLIC_KEY: config.publicKey, N4_PUSH_VAPID_PRIVATE_KEY: config.privateKey,
    N4_PUSH_VAPID_KEY_ID: config.vapidKeyId, N4_PUSH_SUBJECT: config.subject, N4_PUSH_ALLOWED_HOSTS: config.allowedHosts.join(','),
    N4_PUSH_DATA_ACTIVE_KEY_ID: config.activeKeyId, N4_PUSH_DATA_KEYRING: JSON.stringify(Object.fromEntries([...config.keyring].map(([key, value]) => [key, value.toString('base64url')]))) }) as LivePushConfig;
}
export function validatePushPayload(payload: PwaPushPayload, now = Date.now()): string {
  const keys = Object.keys(payload), required = ['v','event_id','expires_at','category'];
  if (keys.some(key => ![...required,'free_remaining'].includes(key)) || required.some(key => !Object.hasOwn(payload, key))
    || payload.v !== 1 || typeof payload.event_id !== 'string' || !PWA_UUID.test(payload.event_id)
    || !['lunch','dinner'].includes(payload.category) || typeof payload.expires_at !== 'string'
    || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(payload.expires_at)) throw new Error('push_invalid_payload');
  const expires = Date.parse(payload.expires_at);
  if (!Number.isFinite(expires) || new Date(expires).toISOString() !== payload.expires_at || expires <= now || expires > now + 900000
    || Object.hasOwn(payload, 'free_remaining') && (!Number.isInteger(payload.free_remaining) || payload.free_remaining! < 0 || payload.free_remaining! > 10)) throw new Error('push_invalid_payload');
  const bytes = JSON.stringify(payload);
  if (Buffer.byteLength(bytes, 'utf8') > 512) throw new Error('push_invalid_payload');
  return bytes;
}
function subscription(value: unknown, config: LivePushConfig, now: number): PwaBrowserSubscription {
  const row = object(value, ['endpoint','expirationTime','keys']), keys = object(row.keys, ['p256dh','auth']);
  validatePushEndpoint(row.endpoint, config); validateP256(keys.p256dh); decodeBase64Url(keys.auth, 16);
  if (row.expirationTime !== null && (!Number.isSafeInteger(row.expirationTime) || (row.expirationTime as number) <= now)) throw new Error('push_invalid_subscription');
  return { endpoint: row.endpoint as string, expirationTime: row.expirationTime as number | null, keys: { p256dh: keys.p256dh as string, auth: keys.auth as string } };
}
/** Standards encryption/signing only; generateRequestDetails never sends. */
export function buildEncryptedPushRequest(config: LivePushConfig, admission: PwaSendAdmission<PwaSealedSecret>, now = Date.now()): PushRequest {
  if (admission.secret.vapidKeyId !== config.vapidKeyId || admission.expiresAt !== admission.payload.expires_at || admission.secret.ciphertext.length > 8192) throw new Error('push_invalid_admission');
  const plaintext = validatePushPayload(admission.payload, now);
  const browser = subscription(openPushSecret(config, admission.secret, admission.claim.installationId, admission.generation), config, now);
  const ttl = Math.min(900, Math.floor((Date.parse(admission.expiresAt) - now) / 1000));
  if (ttl < 1) throw new Error('push_expired');
  const request = webPush.generateRequestDetails(browser, plaintext, { contentEncoding: 'aes128gcm', TTL: ttl, urgency: 'normal',
    topic: admission.payload.event_id.replaceAll('-', '').slice(0, 32), vapidDetails: { subject: config.subject, publicKey: config.publicKey, privateKey: config.privateKey } });
  if (request.method !== 'POST' || request.endpoint !== browser.endpoint || request.body.length > 4096) throw new Error('push_invalid_request');
  return { endpoint: request.endpoint, body: request.body, headers: request.headers };
}
