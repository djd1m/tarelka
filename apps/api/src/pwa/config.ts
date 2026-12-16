import { createECDH, ECDH } from 'node:crypto';

/** Env may SELECT these reviewed records; it cannot extend this universe. */
export const PUSH_PROVIDER_POLICY = 'webpush-providers-20261209-v1';
export const PUSH_PROVIDER_HOSTS = Object.freeze(['web.push.apple.com', 'fcm.googleapis.com', 'updates.push.services.mozilla.com'] as const);
export interface LivePushConfig {
  readonly mode: 'live' | 'pilot'; readonly publicKey: string; readonly privateKey: string; readonly vapidKeyId: string;
  readonly subject: string; readonly allowedHosts: readonly string[];
  readonly keyring: ReadonlyMap<string, Buffer>; readonly activeKeyId: string;
}
export type PushConfig = { readonly mode: 'disabled' } | LivePushConfig;
const identifier = /^[A-Za-z0-9_-]{1,64}$/;
export function decodeBase64Url(value: unknown, length: number): Buffer {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('push_invalid_key');
  const decoded = Buffer.from(value, 'base64url');
  if (decoded.length !== length || decoded.toString('base64url') !== value) throw new Error('push_invalid_key');
  return decoded;
}
export function validateP256(value: unknown): Buffer {
  const key = decodeBase64Url(value, 65);
  if (key[0] !== 4) throw new Error('push_invalid_key');
  try { ECDH.convertKey(key, 'prime256v1', undefined, undefined, 'uncompressed'); } catch { throw new Error('push_invalid_key'); }
  return key;
}
export function selectedPushHosts(raw: unknown, policy: unknown = PUSH_PROVIDER_POLICY): readonly string[] {
  if (policy !== PUSH_PROVIDER_POLICY || typeof raw !== 'string' || raw.length > 256) throw new Error('push_invalid_provider_policy');
  const hosts = raw.split(',').map(s => s.trim());
  if (hosts.length === 0 || hosts.some(h => !(PUSH_PROVIDER_HOSTS as readonly string[]).includes(h)) || new Set(hosts).size !== hosts.length) throw new Error('push_invalid_provider_policy');
  return Object.freeze(hosts);
}
export function buildPushConfig(env: Readonly<Record<string, string | undefined>>): PushConfig {
  const mode = env.N4_PUSH_MODE;
  if (mode === undefined || mode === 'disabled') return Object.freeze({ mode: 'disabled' });
  if (mode !== 'live' && mode !== 'pilot') throw new Error('push_invalid_mode');
  const publicKey = env.N4_PUSH_VAPID_PUBLIC_KEY, privateKey = env.N4_PUSH_VAPID_PRIVATE_KEY;
  const pub = validateP256(publicKey), priv = decodeBase64Url(privateKey, 32);
  const ecdh = createECDH('prime256v1');
  try { ecdh.setPrivateKey(priv); } catch { throw new Error('push_invalid_key'); }
  if (!ecdh.getPublicKey().equals(pub)) throw new Error('push_invalid_keypair');
  const vapidKeyId = env.N4_PUSH_VAPID_KEY_ID, activeKeyId = env.N4_PUSH_DATA_ACTIVE_KEY_ID;
  if (!vapidKeyId || !identifier.test(vapidKeyId) || !activeKeyId || !identifier.test(activeKeyId)) throw new Error('push_invalid_key_id');
  const subject = env.N4_PUSH_SUBJECT;
  if (!subject || subject.length > 256 || !/^(mailto:[^\s@]+@[^\s@]+\.[^\s@]+|https:\/\/[^\s?#]+)$/.test(subject)) throw new Error('push_invalid_subject');
  if (subject.startsWith('https:')) {
    let url: URL;
    try { url = new URL(subject); } catch { throw new Error('push_invalid_subject'); }
    if (url.username || url.password || !url.hostname || url.search || url.hash) throw new Error('push_invalid_subject');
  }
  let raw: unknown;
  try { raw = JSON.parse(env.N4_PUSH_DATA_KEYRING ?? ''); } catch { throw new Error('push_invalid_keyring'); }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('push_invalid_keyring');
  const entries = Object.entries(raw);
  if (entries.length < 1 || entries.length > 8) throw new Error('push_invalid_keyring');
  const keyring = new Map<string, Buffer>();
  for (const [id, value] of entries) {
    if (!identifier.test(id)) throw new Error('push_invalid_keyring');
    keyring.set(id, decodeBase64Url(value, 32));
  }
  if (!keyring.has(activeKeyId)) throw new Error('push_invalid_keyring');
  return Object.freeze({ mode, publicKey: publicKey!, privateKey: privateKey!, vapidKeyId, subject, allowedHosts: selectedPushHosts(env.N4_PUSH_ALLOWED_HOSTS), keyring, activeKeyId });
}

/** Pure check, before any DNS. Retain the complete opaque endpoint path. */
export function validatePushEndpoint(value: unknown, config: Pick<LivePushConfig, 'allowedHosts'>): string {
  if (typeof value !== 'string' || value.length > 2048 || !/^[\x21-\x7e]+$/.test(value) || value.includes('\\')) throw new Error('push_invalid_endpoint');
  let u: URL;
  try { u = new URL(value); } catch { throw new Error('push_invalid_endpoint'); }
  if (u.protocol !== 'https:' || (u.port !== '' && u.port !== '443') || u.username || u.password || u.search || u.hash
      || !(PUSH_PROVIDER_HOSTS as readonly string[]).includes(u.hostname) || !config.allowedHosts.includes(u.hostname)
      || !/^https:\/\/[A-Za-z0-9.-]+(?::443)?\//.test(value)) throw new Error('push_invalid_endpoint');
  return value;
}
