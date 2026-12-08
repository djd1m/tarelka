import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { DbPool } from '@n4/db';
import { createLogger } from '@n4/shared';
import { migratedPool, seedSession, truncateAll } from '../helpers/db.js';
import { buildServer } from '../../apps/api/src/server.js';
import { testScanApiConfig } from '../helpers/scan-config.js';
import { generateSessionToken, hashSessionToken } from '../../apps/api/src/session/create-device-session.js';
import { createFakePaymentProvider } from '../../apps/api/src/payments/fake.js';
import { recordServiceEvent } from '../../apps/api/src/analytics/record-event.js';
import { serviceAnalytics } from '../../apps/api/src/analytics/report.js';
import { createMeteredProvider } from '../../apps/recognizer/src/observability/metered-provider.js';
import { MODEL_RESPONSE_SCHEMA, ModelDeadlineExceeded, ModelSchemaViolationError, type ModelProvider } from '../../apps/recognizer/src/provider/types.js';
import { runErasureJob, NOOP_PHOTO_STORE } from '../../apps/recognizer/src/consent/erasure-job.js';

let pool: DbPool;
beforeAll(async () => { pool = await migratedPool('n4-tests-service-analytics'); });
afterAll(async () => { await pool.end(); });
beforeEach(async () => { await truncateAll(pool); });
const range = { from: '2026-12-08', through: '2026-12-08' };
async function account(email: string) {
  return (await pool.query<{ id: string }>(`INSERT INTO account (email, password_hash) VALUES ($1, 'test') RETURNING id`, [email])).rows[0]!.id;
}
async function sessionFor(accountId: string | null, marker: string) {
  const token = generateSessionToken();
  const result = await pool.query<{ id: string }>(`INSERT INTO device_session (cookie_token_hash, ip_prefix, account_id, anonymous_diary_expires_at) VALUES ($1, '192.0.2.0/24', $2, now() + interval '7 days') RETURNING id`, [hashSessionToken(token), accountId]);
  return { id: result.rows[0]!.id, headers: { cookie: `n4_session=${token}` }, marker };
}
async function scan(sessionId: string, marker: string) {
  return (await pool.query<{ id: string }>(`INSERT INTO recognition (device_session_id, idempotency_key, status, created_at) VALUES ($1, $2, 'done', '2026-12-08T00:00:00Z') RETURNING id`, [sessionId, marker])).rows[0]!.id;
}
async function payment(accountId: string, date: string, provider = 'yookassa', status = 'succeeded', needsReview = false) {
  await pool.query(`INSERT INTO payment (account_id, provider, provider_payment_id, gross_minor, fee_minor, net_minor, status, paid_at, needs_review) VALUES ($1, $2, $3, 100000, 4000, 96000, $4, $5, $6)`, [accountId, provider, randomUUID(), status, date, needsReview]);
}

describe('owner analytics and events on PostgreSQL', () => {
  it('actual account erasure anonymizes analytics while retaining content-free costs', async () => {
    const accountId = await account('erasure@example.invalid');
    const session = await sessionFor(accountId, 'erasure');
    await recordServiceEvent(pool, 'pro_view', session.id);
    await pool.query(`INSERT INTO model_usage_attempt (attempt_id, device_session_id, provider, model_role, cost_usd) VALUES ('erasure-test', $1, 'requesty', 'haiku-4.5', 0.01)`, [session.id]);
    await pool.query(`UPDATE account SET status='erasing', deletion_requested_at=now() WHERE id=$1`, [accountId]);
    const result = await runErasureJob({ pool, photoStore: NOOP_PHOTO_STORE, logger: createLogger({ service: 'test', sink: () => undefined }) });
    expect(result.erased).toBe(1);
    expect((await pool.query(`SELECT account_id, device_session_id, recognition_id, partner_code_id FROM service_event`)).rows[0]).toEqual({ account_id: null, device_session_id: null, recognition_id: null, partner_code_id: null });
    const usage = (await pool.query(`SELECT device_session_id, recognition_id, cost_usd FROM model_usage_attempt`)).rows[0]!;
    expect(usage.device_session_id).toBeNull(); expect(usage.recognition_id).toBeNull(); expect(Number(usage.cost_usd)).toBe(0.01);
  });
  it('keeps unknown totals null and conversion without denominator unknown', async () => {
    const report = await serviceAnalytics(pool, range);
    expect(report.usage.knownCostUsd).toBeNull();
    expect(report.usage.costPerFullyPricedScanUsd).toBeNull();
    expect(report.funnel.checkoutToPaidPercent).toBeNull();
    expect(report.usage.liveAttempts).toBe(0);
  });
  it('deduplicates parallel client events, rejects foreign scans and protects owner reporting', async () => {
    const ownerId = await account('owner@example.invalid');
    const owner = await sessionFor(ownerId, 'owner');
    const other = await sessionFor(null, 'other');
    const scanId = await scan(owner.id, 'own');
    const app = buildServer({ pool, config: testScanApiConfig(), logger: createLogger({ service: 'test', sink: () => undefined }), payments: createFakePaymentProvider(), ownerEmails: ['owner@example.invalid'], ownerTelegramUserIds: [] });
    try {
      expect((await app.inject({ url: '/api/v1/admin/analytics' })).statusCode).toBe(404);
      expect((await app.inject({ url: '/api/v1/admin/analytics', headers: other.headers })).statusCode).toBe(404);
      const event = { method: 'POST' as const, url: '/api/v1/analytics/events', headers: owner.headers, payload: { event: 'pro_view' } };
      const responses = await Promise.all(Array.from({ length: 10 }, () => app.inject(event)));
      expect(responses.every((response) => response.statusCode === 200)).toBe(true);
      expect(Number((await pool.query(`SELECT count(*) FROM service_event`)).rows[0]!.count)).toBe(1);
      expect((await app.inject({ ...event, headers: other.headers, payload: { event: 'lenta_open', scan_id: scanId } })).statusCode).toBe(404);
      expect((await app.inject({ ...event, payload: { event: 'lenta_open', scan_id: scanId } })).statusCode).toBe(200);
      expect((await app.inject({ ...event, payload: { event: 'lenta_cart_ready', scan_id: scanId } })).statusCode).toBe(422);
      expect((await app.inject({ ...event, payload: { event: 'pro_view', address: 'must not be accepted' } })).statusCode).toBe(422);
      await pool.query(`UPDATE service_event SET created_at='2026-12-08T00:00:00Z'`);
      const report = await app.inject({ url: '/api/v1/admin/analytics?from=2026-12-08&through=2026-12-08', headers: owner.headers });
      expect(report.statusCode).toBe(200);
      expect(report.headers['cache-control']).toBe('no-store');
      expect(report.json().data.funnel.proViewSessions).toBe(1);
      expect(report.json().data.funnel.lentaOpenedScans).toBe(1);
      expect((await app.inject({ url: '/api/v1/admin/analytics?from=2026-02-31', headers: owner.headers })).statusCode).toBe(422);
      await pool.query(`UPDATE account SET status='erasing' WHERE id=$1`, [ownerId]);
      expect((await app.inject({ url: '/api/v1/admin/analytics', headers: owner.headers })).statusCode).toBe(404);
    } finally { await app.close(); }
  });
  it('reports exact known cost, incomplete coverage, full-scan average and excludes demo', async () => {
    const session = await seedSession(pool, 'metering');
    const a = await scan(session.id, 'a'); const b = await scan(session.id, 'b');
    for (const [id, provider, role, cost, tokens] of [[a, 'requesty', 'haiku-4.5', '0.01', 100], [a, 'requesty', 'sonnet-5', '0.02', 200], [b, 'requesty', 'haiku-4.5', '0.005', 50], [b, 'requesty', 'sonnet-5', null, null], [a, 'fake', 'haiku-4.5', '999', 999]] as const) {
      await pool.query(`INSERT INTO model_usage_attempt (attempt_id, recognition_id, provider, model_role, cost_usd, input_tokens, output_tokens, created_at) VALUES ($1,$2,$3,$4,$5,$6,$6,'2026-12-07T21:00:00Z')`, [randomUUID(), id, provider, role, cost, tokens]);
    }
    const report = await serviceAnalytics(pool, range);
    expect(report.usage.liveAttempts).toBe(4);
    expect(report.usage.demoAttempts).toBe(1);
    expect(report.usage.pricedAttempts).toBe(3);
    expect(report.usage.unknownCostAttempts).toBe(1);
    expect(Number(report.usage.knownCostUsd)).toBe(0.035);
    expect(report.usage.inputTokens).toBe('350');
    expect(report.usage.fullyPricedScans).toBe(1);
    expect(Number(report.usage.costPerFullyPricedScanUsd)).toBe(0.03);
    expect(report.usage.byModel).toHaveLength(2);
  });
  it('uses account cohorts, historical first payments and separates refunds/demo/review', async () => {
    const a = await account('a@example.invalid'); const b = await account('b@example.invalid'); const c = await account('c@example.invalid'); const d = await account('d@example.invalid');
    const sa = await sessionFor(a, 'a'); const sb = await sessionFor(b, 'b'); const sc = await sessionFor(c, 'c');
    await recordServiceEvent(pool, 'checkout_started', sa.id, null, 'a', 'live');
    await recordServiceEvent(pool, 'checkout_started', sb.id, null, 'b', 'live');
    await recordServiceEvent(pool, 'checkout_started', sc.id, null, 'c', 'fake');
    await recordServiceEvent(pool, 'checkout_started', (await sessionFor(d, 'd')).id, null, 'd', 'live');
    await pool.query(`UPDATE service_event SET created_at='2026-12-08T00:00:00Z'`);
    await payment(a, '2026-11-01T10:00:00Z'); await payment(a, '2026-12-08T06:00:00Z');
    await payment(b, '2026-12-08T07:00:00Z');
    await payment(c, '2026-12-08T07:00:00Z', 'fake');
    await payment(c, '2026-12-08T08:00:00Z', 'yookassa', 'succeeded', true);
    await payment(c, '2026-12-08T09:00:00Z', 'yookassa', 'refunded');
    const report = await serviceAnalytics(pool, range);
    expect(report.funnel.checkoutAccounts).toBe(2);
    expect(report.funnel.convertedCheckoutAccounts).toBe(1);
    expect(report.funnel.checkoutToPaidPercent).toBe(50);
    expect(report.payments).toEqual({ firstPayments: 1, repeatPayments: 1, refunds: 1, demoPayments: 1, grossMinor: 200000, netMinor: 192000 });
  });
  it('persists billed schema failures, leaves timeouts unknown, and prevents duplicate spending', async () => {
    const session = await seedSession(pool, 'observer');
    const scanId = await scan(session.id, 'observer');
    let calls = 0;
    const inner: ModelProvider = { kind: 'requesty', async recognize(request) { calls++; await request.onUsage?.({ modelName: 'google/test', inputTokens: 123, outputTokens: 7, costUsd: '0.001' }); throw new ModelSchemaViolationError('bad payload'); } };
    const metered = createMeteredProvider(pool, inner);
    const request = { scanId, attemptId: `${scanId}:1:1`, imageKey: 'test.jpg', schema: MODEL_RESPONSE_SCHEMA, model: 'haiku-4.5' as const, deadlineMs: 1000, signal: new AbortController().signal };
    await expect(metered.recognize(request)).rejects.toThrow();
    await expect(metered.recognize(request)).rejects.toThrow();
    expect(calls).toBe(1);
    const billed = (await pool.query(`SELECT outcome, cost_usd, input_tokens FROM model_usage_attempt`)).rows[0]!;
    expect(billed.outcome).toBe('failed'); expect(Number(billed.cost_usd)).toBe(0.001); expect(billed.input_tokens).toBe('123');
    const timeout = createMeteredProvider(pool, { kind: 'requesty', async recognize() { throw new ModelDeadlineExceeded(1000); } });
    await expect(timeout.recognize({ ...request, attemptId: `${scanId}:1:2`, model: 'sonnet-5' })).rejects.toThrow();
    const missing = (await pool.query(`SELECT outcome, cost_usd FROM model_usage_attempt WHERE attempt_id = $1`, [`${scanId}:1:2`])).rows[0]!;
    expect(missing).toEqual({ outcome: 'timeout', cost_usd: null });
  });
});
