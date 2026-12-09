import { createECDH, randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import dns from 'node:dns';
import https from 'node:https';
import { buildPushConfig, selectedPushHosts, validatePushEndpoint } from '../../apps/api/src/pwa/config.js';
import { parsePwaOptIn, parsePwaPreferences } from '../../apps/api/src/pwa/validation.js';
import { openPushSecret, sealPushSecret } from '../../apps/api/src/pwa/crypto.js';
import { nextPwaOccurrence } from '../../packages/db/src/pwa/time.js';

import { syntheticPushConfig } from '../helpers/pwa-state.js';

function subscription() {
  const key = createECDH('prime256v1'); key.generateKeys();
  return { endpoint: 'https://updates.push.services.mozilla.com/wpush/v1/synthetic', expirationTime: null, keys: { p256dh: key.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') } };
}
const prefs = { timezone: 'Europe/Moscow', lunch: { enabled: true, time: '12:30' }, dinner: { enabled: false, time: '19:00' }, quiet: { start: '22:00', end: '09:00' }, paused_until: null, show_remaining: false };
describe('PWA state pure trust boundary', () => {
  it('AC9-N1 refuses unknown env-selected public hosts before DNS or HTTPS and AC9-P1 accepts a reviewed pure control', () => {
    const resolve = vi.spyOn(dns, 'lookup'), send = vi.spyOn(https, 'request');
    try {
      expect(() => selectedPushHosts('example.com')).toThrow('push_invalid_provider_policy');
      expect(() => validatePushEndpoint('https://example.com/push/synthetic', { allowedHosts: ['example.com'] })).toThrow();
      expect(selectedPushHosts('updates.push.services.mozilla.com')).toEqual(['updates.push.services.mozilla.com']);
      expect(validatePushEndpoint(subscription().endpoint, { allowedHosts: ['updates.push.services.mozilla.com'] })).toContain('/wpush/v1/');
      expect(resolve).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
    } finally { resolve.mockRestore(); send.mockRestore(); }
  });
  it('refuses absent empty unknown wildcard and duplicate live policy selection', () => {
    for (const value of [undefined, '', '*', '.push.apple.com', '*.push.apple.com', 'web.push.apple.com,', 'WEB.PUSH.APPLE.COM', 'web.push.apple.com,web.push.apple.com', 'fcm.googleapis.com.example.com']) expect(() => selectedPushHosts(value)).toThrow();
    expect(() => selectedPushHosts('web.push.apple.com', 'v-unknown')).toThrow();
    expect(buildPushConfig({})).toEqual({ mode: 'disabled' }); expect(buildPushConfig({ N4_PUSH_MODE: 'disabled' })).toEqual({ mode: 'disabled' });
    for (const value of ['', 'fake', 'LIVE']) expect(() => buildPushConfig({ N4_PUSH_MODE: value })).toThrow();
    expect(() => buildPushConfig({ N4_PUSH_MODE: 'live' })).toThrow();
  });
  it('rejects syntactically valid but mismatched VAPID pair, missing data key and arbitrary modes', () => {
    const c = syntheticPushConfig(), other = createECDH('prime256v1'); other.generateKeys();
    const env = { N4_PUSH_MODE: 'live', N4_PUSH_VAPID_PUBLIC_KEY: c.publicKey, N4_PUSH_VAPID_PRIVATE_KEY: c.privateKey, N4_PUSH_VAPID_KEY_ID: c.vapidKeyId, N4_PUSH_SUBJECT: c.subject, N4_PUSH_ALLOWED_HOSTS: c.allowedHosts.join(','), N4_PUSH_DATA_KEYRING: JSON.stringify({ 'data-v1': randomBytes(32).toString('base64url') }), N4_PUSH_DATA_ACTIVE_KEY_ID: 'data-v1' };
    expect(() => buildPushConfig({ ...env, N4_PUSH_VAPID_PRIVATE_KEY: other.getPrivateKey().toString('base64url') })).toThrow('push_invalid_keypair');
    expect(() => buildPushConfig({ ...env, N4_PUSH_DATA_ACTIVE_KEY_ID: 'missing' })).toThrow('push_invalid_keyring');
    expect(() => buildPushConfig({ ...env, N4_PUSH_DATA_KEYRING: '{}' })).toThrow();
    for (const subject of ['https://[', 'https://user:password@example.test', 'mailto:missing', 'https://example.test/?secret=yes']) expect(() => buildPushConfig({ ...env, N4_PUSH_SUBJECT: subject })).toThrow('push_invalid_subject');
  });
  it('rejects endpoint credentials query fragment private literal malformed port and policy-deselected provider', () => {
    const c = syntheticPushConfig();
    for (const endpoint of ['http://updates.push.services.mozilla.com/wpush', 'https://u:p@updates.push.services.mozilla.com/wpush', 'https://updates.push.services.mozilla.com/wpush?token=x', 'https://updates.push.services.mozilla.com/wpush#x', 'https://updates.push.services.mozilla.com:444/wpush', 'https://127.0.0.1/wpush', 'https://[::1]/wpush', 'https://fcm.googleapis.com/wp/x', 'https://updates.push.services.mozilla.com.evil.test/x', 'https://updates.push.services.mozilla.com\\@evil.test/x', 'https://updates.push.services.mozilla.com/x\n']) expect(() => validatePushEndpoint(endpoint, c)).toThrow();
  });
  it('parses explicit choices and rejects unknown nested fields malformed points auth expiry and unchosen categories', () => {
    const c = syntheticPushConfig(), s = subscription(), body = { expected_generation: 1, confirm_rebind: false, subscription: s, preferences: prefs };
    expect(parsePwaOptIn(body, c)).toEqual(body);
    for (const bad of [{ ...body, account_id: 'injected' }, { ...body, expected_generation: '1' }, { ...body, subscription: { ...s, keys: { ...s.keys, auth: 'not-base64' } } }, { ...body, subscription: { ...s, keys: { ...s.keys, p256dh: Buffer.alloc(65, 4).toString('base64url') } } }, { ...body, subscription: { ...s, expirationTime: -1 } }, { ...body, preferences: { ...prefs, lunch: { ...prefs.lunch, enabled: false } } }, { ...body, preferences: { ...prefs, lunch: { ...prefs.lunch, implied: true } } }]) expect(() => parsePwaOptIn(bad, c)).toThrow();
  });
  it('accepts actual runtime UTC and canonical zones while rejecting impossible wall times dates and unknown fields', () => {
    expect(parsePwaPreferences({ ...prefs, timezone: 'UTC' }).timezone).toBe('UTC');
    for (const bad of [{ ...prefs, timezone: 'Imaginary/City' }, { ...prefs, quiet: { start: '24:00', end: '09:00' } }, { ...prefs, paused_until: '2027-02-31T12:00:00Z' }, { ...prefs, paused_until: new Date(Date.now() + 91 * 86400000).toISOString() }, { ...prefs, show_remaining: 'true' }, { ...prefs, show_remaining: undefined }, { ...prefs, account: 'a' }]) expect(() => parsePwaPreferences(bad)).toThrow();
  });
  it('authenticates installation generation and VAPID AAD and never stores a plaintext tuple', () => {
    const c = syntheticPushConfig(), s = subscription(), id = 'a4d52901-7c55-4a43-92b0-55eed7dd23ad', sealed = sealPushSecret(c, s, id, 1);
    expect(openPushSecret(c, sealed, id, 1)).toEqual(s);
    expect(sealed.ciphertext.includes(Buffer.from(s.endpoint))).toBe(false); expect(sealed.ciphertext.includes(Buffer.from(s.keys.auth))).toBe(false);
    expect(() => openPushSecret(c, sealed, id, 2)).toThrow('push_secret_invalid');
    expect(() => openPushSecret(c, sealed, 'b4d52901-7c55-4a43-92b0-55eed7dd23ad', 1)).toThrow();
    expect(() => openPushSecret(c, { ...sealed, vapidKeyId: 'other' }, id, 1)).toThrow();
  });
  it('maps future chosen local times without catchup, skips DST gaps and chooses only first fold occurrence', () => {
    expect(nextPwaOccurrence(new Date('2026-12-09T10:00:00Z'), 'Europe/Moscow', '12:30').toISOString()).toBe('2026-12-10T09:30:00.000Z');
    expect(nextPwaOccurrence(new Date('2026-03-08T05:00:00Z'), 'America/New_York', '02:30').toISOString()).toBe('2026-03-09T06:30:00.000Z');
    expect(nextPwaOccurrence(new Date('2026-11-01T04:00:00Z'), 'America/New_York', '01:30').toISOString()).toBe('2026-11-01T05:30:00.000Z');
    expect(nextPwaOccurrence(new Date('2026-11-01T05:45:00Z'), 'America/New_York', '01:30').toISOString()).toBe('2026-11-02T06:30:00.000Z');
  });
});
