import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { PwaBrowserSubscription } from '@n4/shared';
import type { LivePushConfig } from './config.js';
export interface SealedPushSecret {
  readonly endpointDigest: string; readonly ciphertext: Buffer; readonly keyId: string;
  readonly nonce: Buffer; readonly tag: Buffer; readonly vapidKeyId: string;
}
function aad(id: string, generation: number, vapid: string): Buffer { return Buffer.from(`${id}|${generation}|${vapid}`); }
export function sealPushSecret(config: LivePushConfig, subscription: PwaBrowserSubscription, id: string, generation: number): SealedPushSecret {
  const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', config.keyring.get(config.activeKeyId)!, nonce);
  cipher.setAAD(aad(id, generation, config.vapidKeyId));
  const plaintext = Buffer.from(JSON.stringify(subscription));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]); plaintext.fill(0);
  // Canonical authority/default-port identity prevents duplicate bindings by case/:443 aliases.
  // Ciphertext retains the original complete opaque endpoint; no provider path is invented.
  return { endpointDigest: createHash('sha256').update(new URL(subscription.endpoint).href).digest('hex'), ciphertext, keyId: config.activeKeyId, nonce, tag: cipher.getAuthTag(), vapidKeyId: config.vapidKeyId };
}
/** Return unknown: sender must revalidate the decrypted browser tuple and provider policy. */
export function openPushSecret(config: LivePushConfig, secret: SealedPushSecret, id: string, generation: number): unknown {
  const key = config.keyring.get(secret.keyId);
  if (!key) throw new Error('push_key_unavailable');
  const cipher = createDecipheriv('aes-256-gcm', key, secret.nonce); cipher.setAAD(aad(id, generation, secret.vapidKeyId)); cipher.setAuthTag(secret.tag);
  let plaintext: Buffer | undefined;
  try { plaintext = Buffer.concat([cipher.update(secret.ciphertext), cipher.final()]); return JSON.parse(plaintext.toString('utf8')); }
  catch { throw new Error('push_secret_invalid'); }
  finally { plaintext?.fill(0); }
}
