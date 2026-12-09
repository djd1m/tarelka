import { createECDH, randomBytes } from 'node:crypto';
import { buildPushConfig, type LivePushConfig } from '../../apps/api/src/pwa/config.js';

export function syntheticPushConfig(): LivePushConfig {
  const pair = createECDH('prime256v1'); pair.generateKeys();
  return buildPushConfig({ N4_PUSH_MODE: 'live', N4_PUSH_VAPID_PUBLIC_KEY: pair.getPublicKey().toString('base64url'), N4_PUSH_VAPID_PRIVATE_KEY: pair.getPrivateKey().toString('base64url'), N4_PUSH_VAPID_KEY_ID: 'test-v1', N4_PUSH_SUBJECT: 'mailto:fixture@example.test', N4_PUSH_ALLOWED_HOSTS: 'updates.push.services.mozilla.com', N4_PUSH_DATA_KEYRING: JSON.stringify({ 'data-v1': randomBytes(32).toString('base64url') }), N4_PUSH_DATA_ACTIVE_KEY_ID: 'data-v1' }) as LivePushConfig;
}
