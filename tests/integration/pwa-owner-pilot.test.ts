import { createECDH, createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPwaDispatchRepository, createPwaRepository, type DbPool } from '@n4/db';
import { createLogger, type PwaOptInInput } from '@n4/shared';
import { buildServer } from '../../apps/api/src/server.js';
import { buildPushConfig, type LivePushConfig } from '../../apps/api/src/pwa/config.js';
import { copyLivePushConfig } from '../../apps/api/src/pwa/request-builder.js';
import { sealPushSecret } from '../../apps/api/src/pwa/crypto.js';
import { migratedPool, truncateAll } from '../helpers/db.js';
import { testApiConfig } from '../helpers/config.js';
import { syntheticPushConfig } from '../helpers/pwa-state.js';

const owner = 'pilot@fixture.test', origin = 'https://tarelka.test';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const logger = createLogger({ service: 'pilot-test', sink: () => undefined });
const live = syntheticPushConfig(), pilot = { ...live, mode: 'pilot' as const };
let pool: DbPool;
beforeAll(async () => { pool = await migratedPool('n4-pilot'); });
beforeEach(async () => { await truncateAll(pool); });
afterAll(async () => { await pool?.end(); });

async function actor(email?: string) {
  const account = email ? (await pool.query<{ id: string }>("INSERT INTO account(email,password_hash) VALUES($1,'unused') RETURNING id", [email])).rows[0]!.id : null;
  const token = randomBytes(32).toString('base64url');
  await pool.query("INSERT INTO device_session(cookie_token_hash,ip_prefix,anonymous_diary_expires_at,account_id) VALUES($1,'192.0.2.0/24',clock_timestamp()+interval '7 days',$2)", [hash(token), account]);
  return { account, token };
}
function input(): PwaOptInInput {
  const browser = createECDH('prime256v1'); browser.generateKeys();
  return { expected_generation: 1, confirm_rebind: false, subscription: {
    endpoint: 'https://updates.push.services.mozilla.com/wpush/v1/' + randomUUID(), expirationTime: null,
    keys: { p256dh: browser.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') },
  }, preferences: { timezone: 'UTC', lunch: { enabled: true, time: '12:30' }, dinner: { enabled: false, time: '19:00' },
    quiet: { start: '00:00', end: '00:00' }, paused_until: null, show_remaining: false } };
}
const headers = () => ({ origin, 'content-type': 'application/json', 'idempotency-key': randomUUID() });
const base = '/api/v1/pwa/';
const isPilot = (a: { email: string | null }) => a.email === owner;

describe('Owner push pilot', () => {
  it('validates full key material and preserves the pilot boundary across sender copy', () => {
    const p = buildPushConfig({ N4_PUSH_MODE: 'pilot', N4_PUSH_VAPID_PUBLIC_KEY: live.publicKey,
      N4_PUSH_VAPID_PRIVATE_KEY: live.privateKey, N4_PUSH_VAPID_KEY_ID: live.vapidKeyId, N4_PUSH_SUBJECT: live.subject,
      N4_PUSH_ALLOWED_HOSTS: live.allowedHosts.join(','), N4_PUSH_DATA_ACTIVE_KEY_ID: live.activeKeyId,
      N4_PUSH_DATA_KEYRING: JSON.stringify({ [live.activeKeyId]: live.keyring.get(live.activeKeyId)!.toString('base64url') }) });
    expect(p.mode).toBe('pilot');
    expect(copyLivePushConfig(p as LivePushConfig).mode).toBe('pilot');
    expect(() => buildPushConfig({ N4_PUSH_MODE: 'pilot' })).toThrow();
  });
  it('hides capabilities and rejects direct enrollment for guest and unrelated account', async () => {
    const app = buildServer({ pool, config: testApiConfig(), logger, pushConfig: pilot, ownerEmails: [owner] });
    try {
      for (const a of [await actor(), await actor('other@fixture.test')]) {
        const cookies = { n4_session: a.token };
        const c = await app.inject({ url: base+'capabilities', cookies });
        expect(c.json().data).toEqual({ available: false, reason: 'disabled' });
        expect(c.headers['cache-control']).toContain('no-store');
        for (const [method,path,payload] of [['POST','installations/current',{}], ['PUT','current/opt-in',input()]] as const) {
          expect((await app.inject({ method, url: base+path, headers: headers(), cookies, payload })).statusCode).toBe(503);
        }
      }
      expect((await pool.query('SELECT id FROM pwa_installation')).rowCount).toBe(0);
    } finally { await app.close(); }
  });
  it.each([pilot, live])('allows opt-in and explicit disable for the eligible session in $mode', async mode => {
    const a = await actor(mode.mode === 'pilot' ? owner : undefined);
    const app = buildServer({ pool, config: testApiConfig(), logger, pushConfig: mode, ownerEmails: [owner] });
    try {
      const session = { n4_session: a.token };
      expect((await app.inject({ url: base+'capabilities', cookies: session })).json().data.available).toBe(true);
      const start = await app.inject({ method: 'POST', url: base+'installations/current', headers: headers(), cookies: session, payload: {} });
      expect(start.statusCode).toBe(201);
      const cookies = { ...session, n4_pwa_install: start.cookies.find(c => c.name === 'n4_pwa_install')!.value };
      const result = await app.inject({ method: 'PUT', url: base+'current/opt-in', headers: headers(), cookies, payload: input() });
      expect(result.json().data?.state).toBe('active');
      const stop = await app.inject({ method: 'DELETE', url: base+'current/subscription', headers: headers(), cookies, payload: { expected_generation: 1 } });
      expect(stop.json().data.enabled).toBe(false);
    } finally { await app.close(); }
  });
  it('checks locked account on enrollment, replay, and after leasing before admission', async () => {
    const a = await actor('other@fixture.test'), data = input();
    const repo = createPwaRepository(pool, { eligible: isPilot, sealSecret: (s, id, gen) => sealPushSecret(pilot, s, id, gen) });
    const mutation = { sessionHash: hash(a.token), key: randomUUID(), requestHash: hash('{}') };
    const installed = await repo.bootstrap(mutation);
    const proof = { ...mutation, key: randomUUID(), installHash: hash(installed.issuedToken!), requestHash: hash(JSON.stringify(data)) };
    await expect(repo.optIn(proof, data)).rejects.toMatchObject({ status: 503 });
    await pool.query('UPDATE account SET email=$1 WHERE id=$2', [owner, a.account]);
    expect((await repo.optIn(proof, data)).state).toBe('active');
    await pool.query("UPDATE pwa_schedule SET next_due_at=clock_timestamp()-interval '1 second' WHERE enabled");
    const queue = createPwaDispatchRepository(pool, isPilot);
    expect(await queue.enqueueDue(true)).toBe(1);
    const [lease] = await queue.claim(true, randomUUID());
    expect(lease).toBeDefined();
    await pool.query("UPDATE account SET email='other@fixture.test' WHERE id=$1", [a.account]);
    await expect(repo.optIn(proof, data)).rejects.toMatchObject({ status: 503 });
    expect(await queue.admit(lease!, true, pilot.vapidKeyId)).toBeNull();
    expect((await pool.query('SELECT status,admitted_at,payload_snapshot FROM pwa_dispatch')).rows).toEqual([{ status: 'skipped', admitted_at: null, payload_snapshot: null }]);
  });
});
