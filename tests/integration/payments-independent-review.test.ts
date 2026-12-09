import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createOrReusePaymentIntent, type DbPool } from '@n4/db';
import { createLogger } from '@n4/shared';
import { buildServer } from '../../apps/api/src/server.js';
import { createYooKassaProvider } from '../../apps/api/src/payments/yookassa.js';
import { FAKE_RECEIPT_PROFILE } from '../../apps/api/src/payments/receipt-config.js';
import { serializePaymentPurchase } from '../../apps/api/src/payments/purchase.js';
import { reconcileKnownPaymentIntents } from '../../apps/api/src/billing/reconcile.js';
import { migratedPool, truncateAll } from '../helpers/db.js';
import { testApiConfig } from '../helpers/config.js';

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
  const state = { remote: payment, status: 200 };
  const requests: { method: string; path: string; bytes: Buffer }[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
    requests.push({ method: req.method ?? '', path: req.url ?? '', bytes: Buffer.concat(chunks) });
    res.statusCode = state.status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(state.remote));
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
