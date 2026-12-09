import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOrReusePaymentIntent, queuePaymentDispatch, finishPaymentDispatch, bindPaymentProviderId,
  scrubPaymentDispatchForErasure, lockScanBudget, withTransaction, type DbPool, type DispatchClaim } from '@n4/db';
import { migratedPool, truncateAll } from '../helpers/db.js';
import { createYooKassaProvider } from '../../apps/api/src/payments/yookassa.js';
import { createFakePaymentProvider } from '../../apps/api/src/payments/fake.js';
import { FAKE_RECEIPT_PROFILE } from '../../apps/api/src/payments/receipt-config.js';
import { serializePaymentPurchase } from '../../apps/api/src/payments/purchase.js';
import type { PaymentDispatchToken } from '../../apps/api/src/payments/dispatch.js';

let pool: DbPool;
beforeAll(async () => { pool = await migratedPool('n4-test-payments-provider'); });
beforeEach(async () => { await truncateAll(pool); });
afterAll(async () => { await pool.end(); });
const PAYMENT = '2f3a1b4c-5d6e-4f70-8901-23456789abcd';
const identity = { provider: 'yookassa', environment: 'live', merchantId: '123456' } as const;
it('fractional monotonic precision preserves a valid fresh admission and one counted create', async () => {
  const seeded = await seed(), { provider, fetchImpl } = nativeProvider(seeded.orderId);
  const now = vi.spyOn(performance, 'now').mockReturnValue(3192.6923076923076);
  try {
    const token = await provider.prepareDispatch(pool, seeded.claim);
    expect((await provider.createAdmittedPayment(token)).id).toBe(PAYMENT);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  } finally { now.mockRestore(); }
});
function nativeProvider(orderId: string, budgetMs = 5000, responseOverrides: Record<string, unknown> = {}) {
  const fetchImpl = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify({
    id: PAYMENT, status: 'pending', paid: false, test: false, recipient: { account_id: '123456' },
    amount: { value: '990.00', currency: 'RUB' }, metadata: { order_id: orderId },
    confirmation: { confirmation_url: 'https://yoomoney.ru/checkout/synthetic' }, receipt_registration: 'pending', ...responseOverrides,
  }), { headers: { 'content-type': 'application/json' } }));
  return { provider: createYooKassaProvider({ shopId: '123456', secretKey: 'synthetic-only', testMode: false,
    receiptProfile: FAKE_RECEIPT_PROFILE, fetchImpl, requestBudgetMs: budgetMs }), fetchImpl };
}
async function seed(selectedIdentity = identity as typeof identity | { provider: 'fake'; environment: 'fake'; merchantId: null }) {
  const accountId = (await pool.query<{ id: string }>("INSERT INTO account(telegram_user_id) VALUES('994182000') RETURNING id")).rows[0]!.id;
  const orderId = randomUUID(), idempotencyKey = randomUUID();
  const purchase = serializePaymentPurchase({ orderId, amountMinor: 99000, periodDays: 30, description: 'Подписка «Тарелка» Pro',
    appOrigin: 'https://xn--80aaoue2am.site', receiptEmail: 'Buyer@example.test', profile: FAKE_RECEIPT_PROFILE });
  const input = { id: orderId, accountId, idempotencyKey, priceMinor: 99000, identity: selectedIdentity, purchase };
  await createOrReusePaymentIntent(pool, input);
  const claim = await queuePaymentDispatch(pool, { accountId, intentId: orderId, identity: selectedIdentity });
  return { accountId, orderId, claim, input, purchase };
}
async function erase(accountId: string) {
  await withTransaction(pool, async db => {
    await lockScanBudget(db);
    await db.query('SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE', [accountId]);
    await scrubPaymentDispatchForErasure(db, accountId);
    await db.query("UPDATE account SET status='erasing',deletion_requested_at=clock_timestamp() WHERE id=$1", [accountId]);
  });
}
/** Seed an initially old row instead of weakening the immutable created_at trigger. */
async function agedFixture(seeded: Awaited<ReturnType<typeof seed>>, age: string): Promise<{ orderId: string; claim: DispatchClaim }> {
  const orderId = randomUUID();
  const purchase = serializePaymentPurchase({ orderId, amountMinor: 99000, periodDays: 30, description: 'Подписка «Тарелка» Pro',
    appOrigin: 'https://xn--80aaoue2am.site', receiptEmail: 'Buyer@example.test', profile: FAKE_RECEIPT_PROFILE });
  await pool.query("UPDATE payment_intent SET status='failed' WHERE id=$1", [seeded.orderId]);
  await pool.query(`INSERT INTO payment_intent(id,created_at,account_id,idempotency_key,price_minor,snapshot_version,provider,environment,merchant_id,
    period_days,description,receipt_snapshot,return_url,provider_request_version,provider_request_bytes,request_fingerprint,next_attempt_generation)
    SELECT $2::uuid,clock_timestamp()-$3::interval,account_id,$2::text,price_minor,snapshot_version,provider,environment,merchant_id,
      period_days,description,receipt_snapshot,$4,provider_request_version,$5,request_fingerprint,1
    FROM payment_intent WHERE id=$1`, [seeded.orderId, orderId, age, purchase.returnUrl, Buffer.from(purchase.providerRequestBytes)]);
  const attempt = (await pool.query<{ id: string; epoch: string }>(`INSERT INTO payment_dispatch_attempt(intent_id,account_epoch,generation,state)
    SELECT $1,payment_dispatch_epoch,1,'queued' FROM account WHERE id=$2 RETURNING id,account_epoch::text AS epoch`, [orderId, seeded.accountId])).rows[0]!;
  return { orderId, claim: { accountId: seeded.accountId, intentId: orderId, attemptId: attempt.id, accountEpoch: attempt.epoch, generation: '1' } };
}

describe('P2 actual PostgreSQL admission plus counted Yoo adapter transport', () => {
  for (const [label, overrides] of [
    ['shop', { recipient: { account_id: '999999' } }], ['environment', { test: true }],
    ['order', { metadata: { order_id: '9a686c55-3387-4ab9-941e-3c72ca7a9cd8' } }],
    ['amount', { amount: { value: '991.00', currency: 'RUB' } }],
  ] as const) {
    it(`refuses mismatched POST ${label} after real admission without binding or reusing its token`, async () => {
      const seeded = await seed(); const { provider, fetchImpl } = nativeProvider(seeded.orderId, 5000, overrides);
      const token = await provider.prepareDispatch(pool, seeded.claim);
      await expect(provider.createAdmittedPayment(token)).rejects.toThrow();
      await expect(provider.createAdmittedPayment(token)).rejects.toThrow('invalid_or_consumed');
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect((await pool.query('SELECT provider_payment_id FROM payment_intent WHERE id=$1', [seeded.orderId])).rows[0]!.provider_payment_id).toBeNull();
    });
  }
  it('only a new committed admission creates a one-use nonserializable token and sends exact frozen bytes', async () => {
    const seeded = await seed(); const { provider, fetchImpl } = nativeProvider(seeded.orderId);
    const token = await provider.prepareDispatch(pool, seeded.claim);
    expect(() => JSON.stringify(token)).toThrow('not_serializable');
    for (const forged of [{}, structuredClone(token), Object.create(Object.getPrototypeOf(token))]) {
      await expect(provider.createAdmittedPayment(forged as PaymentDispatchToken)).rejects.toThrow('invalid_or_consumed');
    }
    const restarted = nativeProvider(seeded.orderId);
    await expect(restarted.provider.createAdmittedPayment(token)).rejects.toThrow('invalid_or_consumed');
    await expect(restarted.provider.prepareDispatch(pool, seeded.claim)).rejects.toThrow();
    expect(restarted.fetchImpl).not.toHaveBeenCalled(); expect(fetchImpl).not.toHaveBeenCalled();
    const [first, competing] = await Promise.allSettled([provider.createAdmittedPayment(token), provider.createAdmittedPayment(token)]);
    expect(first.status).toBe('fulfilled'); expect(competing.status).toBe('rejected');
    if (first.status !== 'fulfilled') throw first.reason;
    const result = first.value;
    expect(result.identity).toEqual(identity); expect(result.receiptRegistration).toBe('pending');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('https://api.yookassa.ru/v3/payments'); expect(init?.method).toBe('POST');
    expect(Buffer.from(init?.body as Uint8Array)).toEqual(Buffer.from(seeded.purchase.providerRequestBytes));
    expect((init?.headers as Record<string, string>)['idempotence-key']).toBe(seeded.orderId);
    await expect(provider.createAdmittedPayment(token)).rejects.toThrow('invalid_or_consumed');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('same-key retry after offer/origin changes sends the original bytes and original order id', async () => {
    const seeded = await seed(); const { provider, fetchImpl } = nativeProvider(seeded.orderId);
    await provider.createAdmittedPayment(await provider.prepareDispatch(pool, seeded.claim));
    await finishPaymentDispatch(pool, seeded.claim, 'unknown');
    const changedId = randomUUID();
    const changed = serializePaymentPurchase({ orderId: changedId, amountMinor: 199000, periodDays: 90,
      description: 'New offer', appOrigin: 'https://changed.example.test', receiptEmail: 'Buyer@example.test', profile: FAKE_RECEIPT_PROFILE });
    const reused = await createOrReusePaymentIntent(pool, { ...seeded.input, id: changedId, priceMinor: 199000, purchase: changed });
    expect(reused.kind).toBe('reused'); expect(reused.intent.id).toBe(seeded.orderId);
    const next = await queuePaymentDispatch(pool, { accountId: seeded.accountId, intentId: seeded.orderId, identity });
    await provider.createAdmittedPayment(await provider.prepareDispatch(pool, next));
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    for (const [, init] of fetchImpl.mock.calls) expect(Buffer.from(init?.body as Uint8Array)).toEqual(Buffer.from(seeded.purchase.providerRequestBytes));
  });

  it('erase before fresh admission gives zero POSTs and no token from a queued reference', async () => {
    const seeded = await seed(); const { provider, fetchImpl } = nativeProvider(seeded.orderId);
    await erase(seeded.accountId);
    await expect(provider.prepareDispatch(pool, seeded.claim)).rejects.toThrow('account_erasing');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('admission before erase permits only its bounded one-use residual without restoring durable recipient', async () => {
    const seeded = await seed(); const { provider, fetchImpl } = nativeProvider(seeded.orderId);
    const token = await provider.prepareDispatch(pool, seeded.claim);
    await erase(seeded.accountId);
    await provider.createAdmittedPayment(token);
    await expect(provider.createAdmittedPayment(token)).rejects.toThrow('invalid_or_consumed');
    await expect(provider.prepareDispatch(pool, seeded.claim)).rejects.toThrow('account_erasing');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const row = (await pool.query('SELECT receipt_snapshot,provider_request_bytes,request_fingerprint FROM payment_intent WHERE id=$1', [seeded.orderId])).rows[0]!;
    expect(row.receipt_snapshot.email).toBeUndefined(); expect(row.provider_request_bytes).toBeNull(); expect(row.request_fingerprint).toBeNull();
    // P3 still owns late-result binding/application and must separately prevent a grant/redirect.
  });

  it('a post-admission pause past its original deadline and a spent retry reference both make zero POSTs', async () => {
    const seeded = await seed(); const { provider, fetchImpl } = nativeProvider(seeded.orderId, 250);
    const token = await provider.prepareDispatch(pool, seeded.claim);
    await new Promise(resolve => setTimeout(resolve, 300));
    await expect(provider.createAdmittedPayment(token)).rejects.toThrow('dispatch_budget_expired');
    await expect(provider.createAdmittedPayment(token)).rejects.toThrow('invalid_or_consumed');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('actual account-lock wait spends the original budget before any transport invocation', async () => {
    const seeded = await seed(); const { provider, fetchImpl } = nativeProvider(seeded.orderId, 250);
    const blocker = await pool.connect();
    let admission: Promise<unknown> | undefined;
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE', [seeded.accountId]);
      const started = performance.now();
      admission = provider.prepareDispatch(pool, seeded.claim).then(() => 'unexpected_token', error => error);
      let blocked = false;
      for (let n = 0; n < 30; n += 1) {
        const row = (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE application_name='n4-test-payments-provider' AND wait_event_type='Lock'`)).rows[0]!;
        if (row.n > 0) { blocked = true; break; }
        await new Promise(resolve => setTimeout(resolve, 5));
      }
      expect(blocked).toBe(true);
      expect(await admission).toBeInstanceOf(Error);
      expect(performance.now() - started).toBeLessThan(1500);
      expect(fetchImpl).not.toHaveBeenCalled();
    } finally { await blocker.query('ROLLBACK'); await admission; blocker.release(); }
    expect(Number((await pool.query("SELECT count(*) FROM payment_dispatch_attempt WHERE state='admitted'")).rows[0]!.count)).toBe(0);
  });

  it('a known provider id remains GET-only after the idempotence window', async () => {
    const seeded = await seed(); const aged = await agedFixture(seeded, '25 hours');
    const { provider, fetchImpl } = nativeProvider(aged.orderId);
    await withTransaction(pool, db => bindPaymentProviderId(db, { accountId: seeded.accountId, intentId: aged.orderId, identity, providerPaymentId: PAYMENT }));
    await expect(provider.prepareDispatch(pool, aged.claim)).rejects.toThrow('provider_payment_known');
    await provider.getPayment(PAYMENT);
    expect(fetchImpl).toHaveBeenCalledTimes(1); expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('GET');
  });

  it('unbound intent older than23h and stale generation make zero POSTs', async () => {
    const seeded = await seed(); const { provider, fetchImpl } = nativeProvider(seeded.orderId);
    const stale: DispatchClaim = { ...seeded.claim, generation: '0' };
    await expect(provider.prepareDispatch(pool, stale)).rejects.toThrow('stale_dispatch_claim');
    const aged = await agedFixture(seeded, '23 hours 1 minute');
    await expect(provider.prepareDispatch(pool, aged.claim)).rejects.toThrow('payment_reconciliation_required');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('fake follows the same fresh-admission shape and explicitly reports simulated identity', async () => {
    const fakeIdentity = { provider: 'fake', environment: 'fake', merchantId: null } as const;
    const seeded = await seed(fakeIdentity); const fake = createFakePaymentProvider();
    const token = await fake.prepareDispatch(pool, seeded.claim);
    const result = await fake.createAdmittedPayment(token);
    expect(fake.mode).toBe('fake'); expect(result.identity).toEqual(fakeIdentity); expect(result.receiptRegistration).toBe('succeeded');
    await expect(fake.createAdmittedPayment(token)).rejects.toThrow('invalid_or_consumed');
    const refund = fake.refund(result.id, 1000);
    expect(await fake.getRefund(refund.id)).toEqual(refund);
    const second = fake.refund(result.id, 2000);
    const event = await fake.verifyNotification({ sourceIp: '127.0.0.1', headers: {}, rawBody: fake.notificationFor(result.id, 'refund_succeeded', second.id) });
    expect(event.kind === 'refund_succeeded' && event.refund.id).toBe(second.id);
  });
});
