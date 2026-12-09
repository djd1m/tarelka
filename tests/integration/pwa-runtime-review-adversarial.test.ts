import { createECDH, createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createPwaRepository, type DbPool } from '@n4/db';
import { createLogger, type PwaOptInInput, type PwaPreferences } from '@n4/shared';
import { createPwaDispatchRepository } from '../../packages/db/src/pwa/dispatch.js';
import { buildServer } from '../../apps/api/src/server.js';
import { sealPushSecret } from '../../apps/api/src/pwa/crypto.js';
import { hashPassword } from '../../apps/api/src/auth/password.js';
import { syntheticPushConfig } from '../helpers/pwa-state.js';
import { migratedPool, truncateAll } from '../helpers/db.js';
import { testApiConfig } from '../helpers/config.js';

const config = syntheticPushConfig();
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const preferences: PwaPreferences = { timezone: 'UTC', lunch: { enabled: true, time: '12:30' }, dinner: { enabled: true, time: '19:00' }, quiet: { start: '00:00', end: '00:00' }, paused_until: null, show_remaining: true };
let pool: DbPool, app: FastifyInstance, passwordHash: string;
beforeAll(async () => {
  pool = await migratedPool('n4-pwa-r7-adversarial');
  passwordHash = await hashPassword('fixture-review-password');
  app = buildServer({ pool, config: testApiConfig({ rateLimits: { mutatePerMinute: 1000, readPerMinute: 1000 } }), pushConfig: config, logger: createLogger({ service: 'pwa-review', sink: () => undefined }) });
  await app.ready();
});
beforeEach(async () => { await truncateAll(pool); });
afterAll(async () => { await app?.close(); await pool?.end(); });
async function actor() {
  const email = `${randomUUID()}@review.example.test`;
  const account = (await pool.query<{ id: string }>('INSERT INTO account(email,password_hash,email_verified_at) VALUES($1,$2,clock_timestamp()) RETURNING id', [email, passwordHash])).rows[0]!.id;
  const token = randomBytes(32).toString('base64url');
  const session = (await pool.query<{ id: string }>(`INSERT INTO device_session(cookie_token_hash,ip_prefix,anonymous_diary_expires_at,account_id) VALUES($1,'198.18.2.0/24',clock_timestamp()+interval '7 days',$2) RETURNING id`, [hash(token), account])).rows[0]!.id;
  const budget = (await pool.query<{ id: string }>('INSERT INTO free_trial_budget(used) VALUES(7) RETURNING id')).rows[0]!.id;
  await pool.query('UPDATE account SET free_trial_budget_id=$2 WHERE id=$1', [account, budget]);
  await pool.query('UPDATE device_session SET free_trial_budget_id=$2 WHERE id=$1', [session, budget]);
  return { email, account, token, session };
}
function proof(token: string, install?: string, body: unknown = {}) { return { sessionHash: hash(token), ...(install ? { installHash: hash(install) } : {}), key: randomUUID(), requestHash: hash(JSON.stringify(body)) }; }
async function bind(token: string) {
  const repository = createPwaRepository(pool, { sealSecret: (s, id, gen) => sealPushSecret(config, s, id, gen) });
  const boot = await repository.bootstrap(proof(token));
  const key = createECDH('prime256v1'); key.generateKeys();
  const input: PwaOptInInput = { expected_generation: 1, confirm_rebind: false, preferences, subscription: { endpoint: `https://updates.push.services.mozilla.com/wpush/v1/${randomUUID()}`, expirationTime: null, keys: { p256dh: key.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') } } };
  await repository.optIn(proof(token, boot.issuedToken!, input), input);
  return boot.issuedToken!;
}
async function replaceExpiredSession(install: string) {
  // The seven-day n4_session cookie is absent; the ninety-day install cookie survived.
  const created = await app.inject({ method: 'POST', url: '/api/v1/auth/device', cookies: { n4_pwa_install: install }, payload: {} });
  expect(created.statusCode).toBe(201);
  return created.cookies.find(cookie => cookie.name === 'n4_session')!.value;
}
describe('Independent R7 browser binding recovery adversarial probes', () => {
  it('AC4 replacement bootstrap proof for one session must not leave four independently admitted meal events', async () => {
    const a = await actor();
    const first = await bind(a.token), second = await bind(a.token);
    expect(first).not.toBe(second);
    await pool.query(`UPDATE pwa_schedule SET next_due_at=clock_timestamp()-interval '1 second'`);
    const dispatch = createPwaDispatchRepository(pool); await dispatch.enqueueDue(true);
    const claims = await dispatch.claim(true, randomUUID());
    const admissions = (await Promise.all(claims.map(claim => dispatch.admit(claim, true, config.vapidKeyId)))).filter(Boolean);
    expect(admissions.length, 'one browser/session must not bypass the two-admission daily limit through replacement install cookies').toBeLessThanOrEqual(2);
    expect((await pool.query(`SELECT id FROM pwa_installation WHERE device_session_id=$1 AND state='active'`, [a.session])).rowCount).toBeLessThanOrEqual(1);
  });
  it('AC4 surviving install cookie permits recovery after the shorter session cookie expires', async () => {
    const a = await actor(), install = await bind(a.token), newToken = await replaceExpiredSession(install);
    const current = await app.inject({ url: '/api/v1/pwa/current', cookies: { n4_session: newToken, n4_pwa_install: install } });
    expect(current.statusCode).toBe(404);
    const recovered = await app.inject({ method: 'POST', url: '/api/v1/pwa/installations/current', headers: { origin: 'https://tarelka.test', 'idempotency-key': randomUUID() }, cookies: { n4_session: newToken, n4_pwa_install: install }, payload: {} });
    expect([200, 201], 'the actual frontend recovery roundtrip must not loop on a foreign-install404 forever').toContain(recovered.statusCode);
  });
  it('AC4 new-session actual login must stop the previous browser binding from admitting the former account quota', async () => {
    const a = await actor(), install = await bind(a.token), b = await actor(), newToken = await replaceExpiredSession(install);
    const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', cookies: { n4_session: newToken, n4_pwa_install: install }, payload: { email: b.email, password: 'fixture-review-password' } });
    expect(login.statusCode).toBe(200);
    expect((await pool.query('SELECT account_id FROM device_session WHERE cookie_token_hash=$1', [hash(newToken)])).rows[0]?.account_id).toBe(b.account);
    await pool.query(`UPDATE pwa_schedule SET next_due_at=clock_timestamp()-interval '1 second'`);
    const dispatch = createPwaDispatchRepository(pool); await dispatch.enqueueDue(true);
    const claims = await dispatch.claim(true, randomUUID());
    const admitted = (await Promise.all(claims.map(claim => dispatch.admit(claim, true, config.vapidKeyId)))).filter(Boolean);
    expect(admitted.map(value => value!.payload.free_remaining), 'new actor B in the same container must not allow fresh A quota snapshots after login').toEqual([]);
    expect((await pool.query(`SELECT state FROM pwa_installation WHERE install_token_hash=$1`, [hash(install)])).rows[0]?.state).toBe('revoked');
  });
});
