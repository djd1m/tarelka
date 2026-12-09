// OWN-012, путь плательщика: активная подписка — единственный источник «оплачен».
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DbPool } from '@n4/db';
import { hasActiveSubscription, resolveTier } from '../../apps/api/src/subscription/is-pro.js';
import { quotaLimitsForSession, checkAndConsumeQuota } from '@n4/db';
import { createLogger } from '@n4/shared';
import { createWorker } from '../../apps/recognizer/src/worker.js';
import { createFakeModelProvider } from '../../apps/recognizer/src/provider/fake.js';
import { createNullMatchIngredientPort } from '../../apps/recognizer/src/match/null-port.js';
import { seedPhoto, seedSession } from '../helpers/db.js';
import { buildServer } from '../../apps/api/src/server.js';
import { testScanApiConfig } from '../helpers/scan-config.js';
import { createFakePaymentProvider } from '../../apps/api/src/payments/fake.js';
import { generateSessionToken, hashSessionToken } from '../../apps/api/src/session/create-device-session.js';
import { migratedPool, truncateAll } from '../helpers/db.js';

let pool: DbPool;
beforeAll(async () => { pool = await migratedPool('n4-tests-subscription-tier'); }, 60_000);
afterAll(async () => { await pool.end(); });
beforeEach(async () => { await truncateAll(pool); });

async function account(): Promise<string> {
  return (await pool.query<{ id: string }>(`INSERT INTO account (email, password_hash) VALUES ('p@example.com', 'x') RETURNING id`)).rows[0]!.id;
}
async function subscription(accountId: string, status: string, endsInDays: number): Promise<void> {
  await pool.query(
    `INSERT INTO subscription (account_id, status, price_minor, current_period_start, current_period_end, provider)
     VALUES ($1, $2::subscription_status, 100000, now() + make_interval(days => $3) - interval '30 days', now() + make_interval(days => $3), 'fake')`,
    [accountId, status, endsInDays],
  );
}

describe('resolveTier / hasActiveSubscription', () => {
  it('анонимная сессия и аккаунт без подписки — free', async () => {
    expect(await resolveTier(pool, null)).toBe('free');
    expect(await resolveTier(pool, await account())).toBe('free');
  });
  it('активная подписка с неистёкшим периодом — paid', async () => {
    const id = await account();
    await subscription(id, 'active', 10);
    expect(await hasActiveSubscription(pool, id)).toBe(true);
    expect(await resolveTier(pool, id)).toBe('paid');
  });
  it('активная по статусу, но период кончился — free (истечение не ждёт уборщика)', async () => {
    const id = await account();
    await subscription(id, 'active', -1);
    expect(await resolveTier(pool, id)).toBe('free');
  });
  it('past_due / expired — free', async () => {
    for (const status of ['past_due', 'expired']) {
      await truncateAll(pool);
      const id = await account();
      await subscription(id, status, 10);
      expect(await resolveTier(pool, id), status).toBe('free');
    }
  });
  it('отмена сохраняет Pro до конца оплаченного периода; истечение и возврат отключают его', async () => {
    const id = await account();
    await subscription(id, 'canceled', 10);
    expect(await resolveTier(pool, id)).toBe('paid');
    await pool.query(`UPDATE subscription SET current_period_start = now() - interval '31 days', current_period_end = now() - interval '1 second'`);
    expect(await resolveTier(pool, id)).toBe('free');
    await pool.query(`UPDATE subscription SET status = 'expired', current_period_end = now() + interval '10 days'`);
    expect(await resolveTier(pool, id)).toBe('free');
  });
  it('эскалация Pro проходит после бесплатного потолка и атомарно останавливается на платном', async () => {
    const id = await account();
    await subscription(id, 'canceled', 10);
    const session = (await pool.query<{ id: string }>(`INSERT INTO device_session (cookie_token_hash, ip_prefix, account_id, anonymous_diary_expires_at) VALUES ('pro-quota-test', '192.0.2.0/24', $1, now() + interval '7 days') RETURNING id`, [id])).rows[0]!.id;
    const base = { scanLimitUser: 10, scanLimitDay: 1000, escalationLimitDay: 1000 };
    const limits = await quotaLimitsForSession(pool, session, base, 20);
    expect(limits.scanLimitUser).toBe(20);
    for (let n = 0; n < 19; n++) expect((await checkAndConsumeQuota(pool, { sessionId: session, ipPrefix: '192.0.2.0/24', reason: 'primary', limits })).outcome).toBe('granted');
    const results = await Promise.all(Array.from({ length: 10 }, () => checkAndConsumeQuota(pool, { sessionId: session, ipPrefix: '192.0.2.0/24', reason: 'escalation', limits })));
    expect(results.filter((r) => r.outcome === 'granted')).toHaveLength(1);
    await pool.query(`UPDATE subscription SET status = 'expired'`);
    expect((await quotaLimitsForSession(pool, session, base, 20)).scanLimitUser).toBe(10);
  });
  it('настоящий worker вызывает вторую модель для Pro после 10 попыток Free', async () => {
    const id = await account();
    await subscription(id, 'canceled', 10);
    const session = await seedSession(pool, 'pro-worker');
    await pool.query(`UPDATE device_session SET account_id = $1 WHERE id = $2`, [id, session.id]);
    const photoId = await seedPhoto(pool, session.id, 'pro-worker');
    const base = { scanLimitUser: 10, scanLimitDay: 1000, escalationLimitDay: 1000 };
    for (let n = 0; n < 11; n++) await checkAndConsumeQuota(pool, { sessionId: session.id, ipPrefix: '203.0.113.0/24', reason: 'primary', limits: { ...base, scanLimitUser: 100 } });
    await pool.query(`INSERT INTO recognition (device_session_id, photo_id, status, idempotency_key) VALUES ($1, $2, 'queued', 'pro-worker')`, [session.id, photoId]);
    const calls: string[] = [];
    const provider = createFakeModelProvider({ confidenceOverride: (request) => { calls.push(request.model); return 0.4; } });
    const worker = createWorker({ pool, provider, matchPort: createNullMatchIngredientPort(), quotaLimits: base, scanLimitPro: 100, normalize: async () => ({ ok: true, normalizedKey: 'test.jpg' }), logger: createLogger({ service: 'test', sink: () => undefined }) });
    expect(await worker.tick()).toBe(true);
    expect(calls).toEqual(['haiku-4.5', 'sonnet-5']);
  });
  it('cancel → auth/me остаётся paid; повторный checkout запрещён до конца периода', async () => {
    const id = await account();
    await subscription(id, 'active', 10);
    const token = generateSessionToken();
    await pool.query(`INSERT INTO device_session (cookie_token_hash, ip_prefix, account_id, anonymous_diary_expires_at) VALUES ($1, '192.0.2.0/24', $2, now() + interval '7 days')`, [hashSessionToken(token), id]);
    const app = buildServer({ pool, config: testScanApiConfig(), logger: createLogger({ service: 'test', sink: () => undefined }), payments: createFakePaymentProvider() });
    const headers = { origin: 'https://tarelka.test',  cookie: `n4_session=${token}` };
    try {
      expect((await app.inject({ method: 'POST', url: '/api/v1/subscription/cancel', headers })).statusCode).toBe(200);
      const me = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers });
      expect(me.json().data.tier).toBe('paid');
      expect((await app.inject({ method: 'POST', url: '/api/v1/subscription/checkout', headers, payload: { idempotency_key: 'no-double-charge', receipt_email: 'fixture@example.test' } })).statusCode).toBe(409);
      expect(Number((await pool.query(`SELECT count(*) FROM payment_intent`)).rows[0]!.count)).toBe(0);
      await pool.query(`UPDATE subscription SET current_period_start = now() - interval '31 days', current_period_end = now() - interval '1 second'`);
      expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers })).json().data.tier).toBe('free');
    } finally { await app.close(); }
  });
});
