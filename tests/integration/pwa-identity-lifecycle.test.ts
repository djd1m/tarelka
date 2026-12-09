import { createECDH, createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createPwaRepository, lockIdentityParticipants, lockScanBudget, withTransaction, type DbPool } from '@n4/db';
import { createLogger, type PwaOptInInput } from '@n4/shared';
import { buildServer } from '../../apps/api/src/server.js';
import { linkSessionToAccount } from '../../apps/api/src/auth/link-session-to-account.js';
import { hashSessionToken } from '../../apps/api/src/session/create-device-session.js';
import { sealPushSecret } from '../../apps/api/src/pwa/crypto.js';
import { runErasureJob, NOOP_PHOTO_STORE } from '../../apps/recognizer/src/consent/erasure-job.js';
import { migratedPool, truncateAll } from '../helpers/db.js';
import { testApiConfig } from '../helpers/config.js';
import { syntheticPushConfig } from '../helpers/pwa-state.js';
import { TEST_MAIL_CONFIG, EMAIL_TEST_ORIGIN } from '../helpers/email-registration.js';
import type { VerificationMessage } from '../../apps/api/src/email/mailer.js';
import { buildInitData } from '../helpers/telegram.js';

let pool: DbPool, app: FastifyInstance;
const config = syntheticPushConfig();
const logger = createLogger({ service: 'pwa-lifecycle-fixture', sink: () => undefined });
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const captures: VerificationMessage[] = [];
beforeAll(async () => { pool = await migratedPool('n4-pwa-identity-lifecycle'); app = buildServer({ pool, config: { ...testApiConfig(), mail: TEST_MAIL_CONFIG }, logger, mailCapture: async message => { captures.push(message); } }); await app.ready(); });
beforeEach(async () => { await truncateAll(pool); captures.length = 0; });
afterAll(async () => { await app.close(); await pool.end(); });

async function actor(telegramId?: string) {
  const account = telegramId ? (await pool.query<{ id: string }>('INSERT INTO account(telegram_user_id) VALUES($1) RETURNING id', [telegramId])).rows[0]!.id : null;
  const token = randomBytes(32).toString('base64url');
  const id = (await pool.query<{ id: string }>(`INSERT INTO device_session(cookie_token_hash,ip_prefix,anonymous_diary_expires_at,account_id)
    VALUES($1,'198.18.1.0/24',clock_timestamp()+interval '7 days',$2) RETURNING id`, [hash(token), account])).rows[0]!.id;
  return { id, token, account };
}
async function bind(session: { id: string; token: string }) {
  const repository = createPwaRepository(pool, { sealSecret: (s, id, generation) => sealPushSecret(config, s, id, generation) });
  const bootstrap = await repository.bootstrap({ sessionHash: hash(session.token), key: randomUUID(), requestHash: hash('{}') });
  const key = createECDH('prime256v1'); key.generateKeys();
  const input: PwaOptInInput = { expected_generation: 1, confirm_rebind: false,
    subscription: { endpoint: `https://updates.push.services.mozilla.com/wpush/v1/${randomUUID()}`, expirationTime: null,
      keys: { p256dh: key.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') } },
    preferences: { timezone: 'Europe/Moscow', lunch: { enabled: true, time: '12:30' }, dinner: { enabled: false, time: '19:00' },
      quiet: { start: '22:00', end: '09:00' }, paused_until: null, show_remaining: true } };
  await repository.optIn({ sessionHash: hash(session.token), installHash: hash(bootstrap.issuedToken!), key: randomUUID(), requestHash: hash(JSON.stringify(input)) }, input);
  return (await pool.query<{ id: string }>('SELECT id FROM pwa_installation WHERE install_token_hash=$1', [hash(bootstrap.issuedToken!)])).rows[0]!.id;
}
const stored = async (id: string) => (await pool.query('SELECT state,secret_ciphertext,generation::text,account_id FROM pwa_installation WHERE id=$1', [id])).rows[0];

describe('Actual identity and erase callers revoke PWA before actor transitions', () => {
  it('actual server wires disabled capability without state and preserves privacy on an early encoded-route rate refusal', async () => {
    const before = (await pool.query('SELECT count(*)::int AS n FROM pwa_installation')).rows[0]!.n;
    const capability = await app.inject({ url: '/api/v1/pwa/capabilities' });
    expect(capability.json().data).toEqual({ available: false, reason: 'disabled' });
    expect((await pool.query('SELECT count(*)::int AS n FROM pwa_installation')).rows[0]!.n).toBe(before);
    const limited = buildServer({ pool, config: testApiConfig({ rateLimits: { mutatePerMinute: 1, readPerMinute: 10 } }), logger });
    try {
      await limited.ready();
      const request = () => limited.inject({ method: 'POST', url: '/api/v1/pwa/installations/%63urrent', headers: { origin: EMAIL_TEST_ORIGIN, 'content-type': 'application/json' }, payload: '{' });
      expect((await request()).statusCode).toBe(422);
      const refused = await request(); expect(refused.statusCode).toBe(429);
      expect(refused.headers['cache-control']).toContain('no-store'); expect(refused.headers['referrer-policy']).toBe('no-referrer');
    } finally { await limited.close(); }
  });
  it('pending email registration preserves anonymous choice until actual proof then revokes before linking', async () => {
    const a = await actor(), install = await bind(a);
    const issued = await app.inject({ method: 'POST', url: '/api/v1/auth/register', headers: { origin: EMAIL_TEST_ORIGIN }, cookies: { n4_session: a.token },
      payload: { email: 'pwa-proof@example.test', password: 'pwa-proof-password' } });
    expect(issued.statusCode).toBe(202); expect(await stored(install)).toMatchObject({ state: 'active', generation: '1' });
    const token = new URLSearchParams(new URL(captures.at(-1)!.url).hash.slice(1)).get('token')!;
    const confirmed = await app.inject({ method: 'POST', url: '/api/v1/auth/register/confirm', headers: { origin: EMAIL_TEST_ORIGIN }, cookies: { n4_session: a.token }, payload: { token } });
    expect(confirmed.statusCode).toBe(201); expect(await stored(install)).toMatchObject({ state: 'revoked', generation: '2', secret_ciphertext: null });
    expect((await pool.query('SELECT email_verified_at FROM account WHERE email=$1', ['pwa-proof@example.test'])).rows[0]?.email_verified_at).toBeInstanceOf(Date);
  });
  it('a Telegram replay cannot revoke a newly chosen current-account subscription', async () => {
    const a = await actor(), data = buildInitData('995000007');
    const login = () => app.inject({ method: 'POST', url: '/api/v1/auth/telegram', cookies: { n4_session: a.token }, payload: { init_data: data } });
    expect((await login()).statusCode).toBe(200);
    const install = await bind(a), before = await stored(install);
    expect((await login()).statusCode).toBe(401); expect(await stored(install)).toEqual(before);
  });
  it('logout clears the subscription before detach and preserves the same lifetime budget', async () => {
    const a = await actor('995000001'), install = await bind(a);
    await app.inject({ url: '/api/v1/auth/me', cookies: { n4_session: a.token } });
    const before = (await pool.query('SELECT free_trial_budget_id FROM device_session WHERE id=$1', [a.id])).rows[0]!.free_trial_budget_id;
    await pool.query('UPDATE free_trial_budget SET used=7 WHERE id=$1', [before]);
    const response = await app.inject({ method: 'POST', url: '/api/v1/auth/logout', cookies: { n4_session: a.token } });
    expect(response.statusCode).toBe(200);
    expect(await stored(install)).toMatchObject({ state: 'revoked', secret_ciphertext: null, generation: '2' });
    expect((await pool.query('SELECT account_id,free_trial_budget_id FROM device_session WHERE id=$1', [a.id])).rows[0]).toEqual({ account_id: null, free_trial_budget_id: before });
    expect((await pool.query('SELECT used FROM free_trial_budget WHERE id=$1', [before])).rows[0]?.used).toBe(7);
  });
  it('withdraw immediately revokes current and retained anonymous snapshots without erasing the account', async () => {
    const a = await actor('995000002'), install = await bind(a);
    // A conservative legacy/anomalous snapshot with a current owned session must
    // also be covered by the documented current-session union, not only account_id.
    await pool.query('UPDATE pwa_installation SET account_id=NULL WHERE id=$1', [install]);
    const response = await app.inject({ method: 'DELETE', url: '/api/v1/account', cookies: { n4_session: a.token }, payload: { confirm: true, scope: 'withdraw_consent' } });
    expect(response.statusCode).toBe(200); expect(await stored(install)).toMatchObject({ state: 'revoked', secret_ciphertext: null });
    expect((await pool.query('SELECT status FROM account WHERE id=$1', [a.account])).rows[0]?.status).toBe('active');
  });
  it('erase removes retained A snapshots while preserving the same device current B subscription', async () => {
    const a = await actor('995000003'), b = await actor('995000004'), oldInstall = await bind(a);
    await withTransaction(pool, async db => {
      await lockScanBudget(db); await lockIdentityParticipants(db, { accountIds: [b.account!], sessionIds: [a.id] });
      await linkSessionToAccount(db, { sessionId: a.id, accountId: b.account!, sessionWasUnlinked: false });
    });
    expect(await stored(oldInstall)).toMatchObject({ state: 'revoked', account_id: a.account });
    const currentB = await bind(a), ownerA = await actor();
    await pool.query('UPDATE device_session SET account_id=$2 WHERE id=$1', [ownerA.id, a.account]);
    const response = await app.inject({ method: 'DELETE', url: '/api/v1/account', cookies: { n4_session: ownerA.token }, payload: { confirm: true, scope: 'erase_all' } });
    expect(response.statusCode).toBe(200); expect(await stored(currentB)).toMatchObject({ state: 'active', account_id: b.account });
    const outcome = await runErasureJob({ pool, photoStore: NOOP_PHOTO_STORE, logger });
    expect(outcome.erased).toBe(1); expect(await stored(oldInstall)).toBeUndefined();
    expect(await stored(currentB)).toMatchObject({ state: 'active', account_id: b.account });
    expect((await pool.query('SELECT account_id FROM device_session WHERE id=$1', [a.id])).rows[0]?.account_id).toBe(b.account);
    expect((await pool.query('SELECT status FROM account WHERE id=$1', [a.account])).rows[0]?.status).toBe('erased');
  });
  it('a stale account hint after budget-gate wait cannot erase the former account', async () => {
    const a = await actor('995000005'), b = await actor('995000006'), gate = await pool.connect();
    let completion: Promise<{ statusCode: number }> | undefined;
    try {
      await gate.query('BEGIN'); await lockScanBudget(gate);
      completion = app.inject({ method: 'DELETE', url: '/api/v1/account', cookies: { n4_session: a.token }, payload: { confirm: true, scope: 'erase_all' } }).then(value => value);
      let blocked = false;
      for (let n = 0; n < 100; n++) {
        if ((await pool.query(`SELECT 1 FROM pg_stat_activity WHERE application_name='n4-pwa-identity-lifecycle' AND wait_event_type='Lock'`)).rowCount) { blocked = true; break; }
        await new Promise(resolve => setTimeout(resolve, 5));
      }
      expect(blocked).toBe(true);
      await gate.query('UPDATE device_session SET account_id=$2 WHERE cookie_token_hash=$1', [hashSessionToken(a.token), b.account]);
      await gate.query('COMMIT');
      expect((await completion).statusCode).toBe(401);
      expect((await pool.query('SELECT status FROM account WHERE id=$1', [a.account])).rows[0]?.status).toBe('active');
    } finally { await gate.query('ROLLBACK'); gate.release(); await completion; }
  });
});
