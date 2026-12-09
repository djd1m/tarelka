import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createOrReusePaymentIntent, type DbPool } from '@n4/db';
import { createLogger } from '@n4/shared';
import { buildServer } from '../../apps/api/src/server.js';
import { createYooKassaProvider } from '../../apps/api/src/payments/yookassa.js';
import { createFakePaymentProvider } from '../../apps/api/src/payments/fake.js';
import { FAKE_RECEIPT_PROFILE } from '../../apps/api/src/payments/receipt-config.js';
import { serializePaymentPurchase } from '../../apps/api/src/payments/purchase.js';
import { reconcileKnownPaymentIntents } from '../../apps/api/src/billing/reconcile.js';
import { migratedPool, truncateAll } from '../helpers/db.js';
import { testApiConfig } from '../helpers/config.js';
import { seedKnownPaymentPurchase } from '../helpers/payment-purchase.js';

let pool: DbPool;
const origin = 'https://tarelka.test';
const applications: FastifyInstance[] = [], closers: (() => Promise<void>)[] = [];
beforeAll(async () => { pool = await migratedPool('n4-payments-independent-review'); });
beforeEach(async () => { await truncateAll(pool); });
afterEach(async () => {
  while (applications.length) await applications.pop()!.close();
  while (closers.length) await closers.pop()!();
});
afterAll(async () => { await pool.end(); });

async function actor(telegram = '889910001') {
  const accountId = (await pool.query<{ id: string }>('INSERT INTO account(telegram_user_id) VALUES($1) RETURNING id', [telegram])).rows[0]!.id;
  const token = randomBytes(32).toString('base64url');
  await pool.query(`INSERT INTO device_session(account_id,cookie_token_hash,ip_prefix,anonymous_diary_expires_at)
    VALUES($1,$2,'198.18.39.0/24',clock_timestamp()+interval '7 days')`, [accountId, createHash('sha256').update(token).digest('hex')]);
  return { accountId, token };
}
async function fixture() {
  const paymentId = randomUUID(), orderId = randomUUID();
  const payment: Record<string, unknown> = {
    id: paymentId, status: 'succeeded', paid: true, test: true, recipient: { account_id: '123456' },
    amount: { value: '10.00', currency: 'RUB' }, metadata: { order_id: orderId },
    captured_at: '2026-12-01T10:00:00.123456Z', receipt_registration: 'pending',
  };
  const state = { remote: payment, status: 200, followPurchase: false, raw: null as Buffer | null, stallBody: false };
  const requests: { method: string; path: string; bytes: Buffer; key: string }[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const bytes = Buffer.concat(chunks);
    requests.push({ method: req.method ?? '', path: req.url ?? '', bytes, key: String(req.headers['idempotence-key'] ?? '') });
    if (req.method === 'POST' && state.followPurchase) {
      const body = JSON.parse(bytes.toString()) as Record<string, unknown>;
      state.remote = { ...payment, status: 'pending', paid: false, captured_at: undefined,
        metadata: body.metadata, amount: body.amount, confirmation: { confirmation_url: 'https://yoomoney.ru/synthetic' } };
    }
    res.statusCode = state.status; res.setHeader('content-type', 'application/json');
    if (state.stallBody) { res.write('{"id":'); return; }
    if (state.raw) {
      // Real HTTP chunk framing, deliberately no Content-Length. Split a UTF-8
      // codepoint across chunks so string length cannot stand in for byte count.
      res.write(state.raw.subarray(0, 101)); res.end(state.raw.subarray(101)); return;
    }
    res.end(JSON.stringify(state.remote));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); if (!address || typeof address === 'string') throw new Error('fixture_listener');
  closers.push(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const provider = createYooKassaProvider({ shopId: '123456', secretKey: 'synthetic-only', testMode: true, receiptProfile: FAKE_RECEIPT_PROFILE,
    fetchImpl: async (url, init) => {
      expect(new URL(String(url)).origin).toBe('https://api.yookassa.ru');
      return fetch(`http://127.0.0.1:${address.port}${new URL(String(url)).pathname}`, init);
    } });
  const app = buildServer({ pool, payments: provider, ownerTelegramUserIds: [42],
    logger: createLogger({ service: 'independent-payments', sink: () => undefined }),
    config: testApiConfig({ rateLimits: { mutatePerMinute: 1000, readPerMinute: 1000 } }) });
  applications.push(app); await app.ready();
  return { payment, state, requests, provider, app, paymentId, orderId };
}
async function seed(f: Awaited<ReturnType<typeof fixture>>, accountId: string) {
  const purchase = serializePaymentPurchase({ orderId: f.orderId, amountMinor: 1000, periodDays: 30,
    description: 'Synthetic review purchase', appOrigin: origin, receiptEmail: 'Buyer@example.test', profile: FAKE_RECEIPT_PROFILE });
  await createOrReusePaymentIntent(pool, { id: f.orderId, accountId, idempotencyKey: randomUUID(), priceMinor: 1000,
    identity: f.provider.identity, purchase });
  await pool.query('UPDATE payment_intent SET provider_payment_id=$2 WHERE id=$1', [f.orderId, f.paymentId]);
}
function deliver(f: Awaited<ReturnType<typeof fixture>>, claimed: Record<string, unknown> = f.payment, ip = '185.71.76.1') {
  return f.app.inject({ method: 'POST', url: '/api/v1/webhooks/payments/yookassa', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    payload: Buffer.from(JSON.stringify({ type: 'notification', event: 'payment.succeeded', object: claimed })) });
}

for (const variant of ['origin', 'merchant', 'test-live', 'metadata', 'unavailable'] as const) {
  it(`independent native HTTP ${variant} failure cannot poison the later verified webhook/reconcile race`, async () => {
    const buyer = await actor(), f = await fixture(); await seed(f, buyer.accountId);
    if (variant === 'merchant') f.state.remote = { ...f.payment, recipient: { account_id: '999999' } };
    if (variant === 'test-live') f.state.remote = { ...f.payment, test: false };
    if (variant === 'metadata') f.state.remote = { ...f.payment, metadata: { order_id: randomUUID() } };
    if (variant === 'unavailable') f.state.status = 503;
    const rejected = await deliver(f, f.payment, variant === 'origin' ? '198.18.1.1' : undefined);
    expect(rejected.statusCode, rejected.body).toBe(variant === 'unavailable' ? 503 : 400);
    expect((await pool.query('SELECT id FROM payment_event')).rowCount).toBe(0);
    expect((await pool.query('SELECT id FROM payment')).rowCount).toBe(0);
    expect((await pool.query('SELECT account_id FROM partner_first_paid_attribution')).rowCount).toBe(0);
    if (variant === 'origin') expect(f.requests).toHaveLength(0);
    f.state.remote = f.payment; f.state.status = 200;
    await Promise.all([deliver(f), deliver(f), reconcileKnownPaymentIntents({ pool, payments: f.provider, holdDays: 14 })]);
    expect((await pool.query('SELECT id FROM payment_event')).rowCount).toBe(1);
    expect((await pool.query('SELECT id FROM subscription')).rowCount).toBe(1);
    expect((await pool.query('SELECT fee_minor,net_minor,fulfillment_state FROM payment')).rows).toEqual([{ fee_minor: null, net_minor: null, fulfillment_state: 'granted' }]);
    expect((await pool.query('SELECT id FROM commission_entry')).rowCount).toBe(0);
    expect((await pool.query('SELECT account_id FROM partner_first_paid_attribution')).rowCount).toBe(1);
    expect(f.requests.every(request => request.method === 'GET')).toBe(true);
  });
}

it('independent verified amount mismatch holds money without fixing a first-paid attribution decision', async () => {
  const buyer = await actor(), f = await fixture(); await seed(f, buyer.accountId);
  f.state.remote = { ...f.payment, amount: { value: '12.00', currency: 'RUB' } };
  const rejected = await deliver(f, f.state.remote);
  expect(rejected.statusCode, rejected.body).toBe(200);
  expect((await pool.query('SELECT fulfillment_state,review_reason FROM payment')).rows).toEqual([{ fulfillment_state: 'blocked', review_reason: 'amount_mismatch' }]);
  expect((await pool.query('SELECT id FROM subscription')).rowCount).toBe(0);
  const firstDecision = (await pool.query('SELECT decision,partner_id FROM partner_first_paid_attribution')).rows;
  // The failed purchase must not freeze `none` and suppress a later valid first
  // funded purchase after this customer activates a real partner attribution.
  const partnerId = (await pool.query<{ id: string }>("INSERT INTO partner(display_name,contact) VALUES('Synthetic partner','fixture@example.test') RETURNING id")).rows[0]!.id;
  const codeId = (await pool.query<{ id: string }>("INSERT INTO partner_code(partner_id,code) VALUES($1,'REVIEW23') RETURNING id", [partnerId])).rows[0]!.id;
  await pool.query(`INSERT INTO attribution(device_session_id,partner_code_id,status,source)
    SELECT id,$2,'activated','explicit' FROM device_session WHERE account_id=$1`, [buyer.accountId, codeId]);
  const valid = await fixture(); await seed(valid, buyer.accountId);
  const accepted = await deliver(valid); expect(accepted.statusCode, accepted.body).toBe(200);
  expect((await pool.query('SELECT id FROM subscription')).rowCount).toBe(1);
  expect({ beforeValidPurchase: firstDecision, afterValidPurchase: (await pool.query('SELECT decision,partner_id FROM partner_first_paid_attribution')).rows })
    .toEqual({ beforeValidPurchase: [], afterValidPurchase: [{ decision: 'fixed', partner_id: partnerId }] });
});

it('independent ambiguous native POST retry preserves original recipient and every wire byte after offer/origin changes', async () => {
  const buyer = await actor(), f = await fixture(), key = randomUUID();
  f.state.followPurchase = true; f.state.status = 503;
  const checkout = (app: FastifyInstance, appOrigin: string, email = 'Buyer@example.test') => app.inject({
    method: 'POST', url: '/api/v1/subscription/checkout', headers: { origin: appOrigin }, cookies: { n4_session: buyer.token },
    payload: { idempotency_key: key, receipt_email: email },
  });
  const first = await checkout(f.app, origin); expect(first.statusCode, first.body).toBe(503);
  expect(f.requests).toHaveLength(1);
  const original = JSON.parse(f.requests[0]!.bytes.toString()) as { receipt: { customer: { email: string } }; confirmation: { return_url: string } };
  const config = testApiConfig({ rateLimits: { mutatePerMinute: 1000, readPerMinute: 1000 } });
  const changed = buildServer({ pool, payments: f.provider, logger: createLogger({ service: 'independent-retry', sink: () => undefined }),
    config: { ...config, appOrigin: 'https://changed.test', subscription: { ...config.subscription, priceMinor: 200000, periodDays: 60 } } });
  applications.push(changed); await changed.ready(); f.state.status = 200;
  const retry = await checkout(changed, 'https://changed.test'); expect(retry.statusCode, retry.body).toBe(201);
  expect(f.requests).toHaveLength(2); expect(f.requests[1]!.bytes.equals(f.requests[0]!.bytes)).toBe(true);
  expect(f.requests[1]!.key).toBe(f.requests[0]!.key);
  expect(original.receipt.customer.email).toBe('Buyer@example.test'); expect(new URL(original.confirmation.return_url).origin).toBe(origin);
  expect((await checkout(changed, 'https://changed.test', 'Other@example.test')).statusCode).toBe(409);
  expect(f.requests).toHaveLength(2);
  expect((await pool.query('SELECT email,email_verified_at FROM account WHERE id=$1', [buyer.accountId])).rows).toEqual([{ email: null, email_verified_at: null }]);
});

it('independent native chunked multibyte response exceeds raw byte cap before application', async () => {
  const f = await fixture(); f.state.raw = Buffer.from(JSON.stringify({ ...f.payment, ignored: 'я'.repeat(40000) }));
  expect(f.state.raw.byteLength).toBeGreaterThan(65536);
  await expect(f.provider.getPayment(f.paymentId)).rejects.toThrow();
  expect(f.requests).toHaveLength(1); expect((await pool.query('SELECT id FROM payment_event')).rowCount).toBe(0);
});

it('independent native invalid UTF-8 is refused before JSON/application', async () => {
  const f = await fixture(); f.state.raw = Buffer.from([0xc3, 0x28]);
  await expect(f.provider.getPayment(f.paymentId)).rejects.toThrow();
  expect(f.requests).toHaveLength(1); expect((await pool.query('SELECT id FROM payment_event')).rowCount).toBe(0);
});

it('independent native headers plus stalled body share the original five-second deadline', async () => {
  const f = await fixture(); f.state.stallBody = true;
  const began = performance.now(); await expect(f.provider.getPayment(f.paymentId)).rejects.toThrow();
  const elapsed = performance.now() - began;
  expect(elapsed).toBeGreaterThanOrEqual(4800); expect(elapsed).toBeLessThan(6500);
  expect(f.requests).toHaveLength(1); expect((await pool.query('SELECT id FROM payment_event')).rowCount).toBe(0);
});

it('independent fresh owner overview and inbox agree after a known-fee partial refund is resolved', async () => {
  const buyer = await actor(), owner = await actor('42'), payments = createFakePaymentProvider();
  const app = buildServer({ pool, payments, ownerTelegramUserIds: [42],
    logger: createLogger({ service: 'independent-owner-review', sink: () => undefined }),
    config: testApiConfig({ rateLimits: { mutatePerMinute: 1000, readPerMinute: 1000 } }) });
  applications.push(app); await app.ready();
  const purchase = await seedKnownPaymentPurchase(pool, payments, buyer.accountId, 1000);
  const callback = (refundId?: string) => app.inject({ method: 'POST', url: '/api/v1/webhooks/payments/fake',
    headers: { 'content-type': 'application/json' }, payload: Buffer.from(payments.notificationFor(purchase.remote.id, refundId ? 'refund_succeeded' : 'payment_succeeded', refundId)) });
  expect((await callback()).statusCode).toBe(200); const refund = payments.refund(purchase.remote.id, 100);
  expect((await callback(refund.id)).statusCode).toBe(200);
  const ownerRead = (url: string) => app.inject({ url, cookies: { n4_session: owner.token } });
  const row = (await ownerRead('/api/v1/admin/refund-reviews')).json().data.entries[0];
  expect((await ownerRead('/api/v1/admin/overview')).json().data.needs_review_count).toBe(1);
  const response = await app.inject({ method: 'POST', url: `/api/v1/admin/refund-reviews/${row.payment_id}/resolve`,
    headers: { origin }, cookies: { n4_session: owner.token }, payload: { idempotency_key: randomUUID(), expected_refund_version: row.refund_version,
      entitlement_action: 'preserve', expected_end: row.expected_end, new_end: null, target_clawback_minor: 0, evidence_ref: 'synthetic-reviewed' } });
  expect(response.statusCode, response.body).toBe(201);
  expect((await ownerRead('/api/v1/admin/refund-reviews')).json().data.entries).toEqual([]);
  expect((await ownerRead('/api/v1/admin/overview')).json().data.needs_review_count).toBe(0);
});

it('independent owner inbox preserves submillisecond and tied-row pagination without contact disclosure', async () => {
  const owner = await actor('42'), payments = createFakePaymentProvider();
  const app = buildServer({ pool, payments, ownerTelegramUserIds: [42],
    logger: createLogger({ service: 'independent-owner-page', sink: () => undefined }),
    config: testApiConfig({ rateLimits: { mutatePerMinute: 1000, readPerMinute: 1000 } }) });
  applications.push(app); await app.ready();
  for (let index = 0; index < 4; index++) {
    const buyer = await actor(String(889920001 + index)), purchase = await seedKnownPaymentPurchase(pool, payments, buyer.accountId, 1000);
    const refund = payments.refund(purchase.remote.id, 100);
    const callback = await app.inject({ method: 'POST', url: '/api/v1/webhooks/payments/fake', headers: { 'content-type': 'application/json' },
      payload: Buffer.from(payments.notificationFor(purchase.remote.id, 'refund_succeeded', refund.id)) });
    expect(callback.statusCode, callback.body).toBe(200);
    await pool.query('UPDATE payment SET created_at=$2::timestamptz WHERE intent_id=$1', [purchase.id, `2026-12-01T10:00:00.00000${index % 2 + 1}Z`]);
  }
  const expected = (await pool.query('SELECT id FROM payment ORDER BY created_at DESC,id DESC')).rows.map(row => row.id);
  const found: string[] = []; let cursor: string | null = null;
  for (let page = 0; page < 8; page++) {
    const query: URLSearchParams = new URLSearchParams({ limit: '1', ...(cursor ? { cursor } : {}) });
    const response = await app.inject({ url: `/api/v1/admin/refund-reviews?${query}`, cookies: { n4_session: owner.token } });
    expect(response.statusCode, response.body).toBe(200); expect(response.headers['cache-control']).toContain('no-store');
    expect(response.body).not.toContain('fixture@example.test'); expect(response.body).not.toContain('account_id');
    const data: { entries: { payment_id: string }[]; next_cursor: string | null } = response.json().data;
    expect(data.entries).toHaveLength(1); found.push(data.entries[0]!.payment_id); cursor = data.next_cursor;
    if (!cursor) break;
    expect(JSON.parse(Buffer.from(cursor, 'base64url').toString()).at).toMatch(/\.00000[12]Z$/);
  }
  expect(cursor).toBeNull(); expect(found).toEqual(expected); expect(new Set(found).size).toBe(4);
});
