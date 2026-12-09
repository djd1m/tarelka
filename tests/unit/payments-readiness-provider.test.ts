import { performance } from 'node:perf_hooks';
import { createServer } from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { parseReceiptProfile, FAKE_RECEIPT_PROFILE } from '../../apps/api/src/payments/receipt-config.js';
import { serializePaymentPurchase, validateFrozenPaymentRequest } from '../../apps/api/src/payments/purchase.js';
import { requestPaymentJson } from '../../apps/api/src/payments/transport.js';
import { createYooKassaProvider } from '../../apps/api/src/payments/yookassa.js';
import { selectPaymentProvider } from '../../apps/api/src/payments/select-provider.js';
import { PaymentProviderUnavailable } from '../../apps/api/src/payments/provider.js';

const ORDER = '71df4356-3e50-4896-a514-e74622fd8d09';
const PAYMENT = '2f3a1b4c-5d6e-4f70-8901-23456789abcd';
const REFUND = '1cfd0201-e936-4e27-8c81-1b26c492d323';
const env = { YOOKASSA_RECEIPT_VAT_CODE: '1', YOOKASSA_RECEIPT_PAYMENT_SUBJECT: 'service', YOOKASSA_RECEIPT_PAYMENT_MODE: 'full_payment' };
const base = { orderId: ORDER, amountMinor: 99000, periodDays: 30, description: 'Подписка «Тарелка» Pro',
  appOrigin: 'https://xn--80aaoue2am.site', receiptEmail: 'Buyer@Example.TEST', profile: FAKE_RECEIPT_PROFILE };
const deadline = (ms: number) => { const at = performance.now(); return { startedAtMonotonicMs: at, deadlineMonotonicMs: at + ms }; };
function streamed(chunks: Uint8Array[], headers: Record<string, string> = {}, canceled: () => void = () => undefined): Response {
  return new Response(new ReadableStream<Uint8Array>({ start(controller) { for (const chunk of chunks) controller.enqueue(chunk); controller.close(); }, cancel: canceled }),
    { headers: { 'content-type': 'application/json', ...headers } });
}
const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
const payment = (extra: Record<string, unknown> = {}) => ({ id: PAYMENT, status: 'succeeded', paid: true, test: false,
  amount: { value: '990.00', currency: 'RUB' }, recipient: { account_id: '123456' }, metadata: { order_id: ORDER },
  captured_at: '2026-12-09T12:00:00.123456789Z', ...extra });

describe('payment readiness fiscal configuration and frozen service request', () => {
  it('requires each explicit approved fiscal value before selecting a real provider', () => {
    expect(parseReceiptProfile(env)).toEqual(FAKE_RECEIPT_PROFILE);
    for (const key of Object.keys(env) as (keyof typeof env)[]) {
      for (const value of [undefined, '', 'wrong']) expect(() => parseReceiptProfile({ ...env, [key]: value })).toThrow(key);
    }
    expect(() => selectPaymentProvider({ N4_PAYMENTS_MODE: 'live', N4_PAYMENTS_PROVIDER: 'yookassa',
      YOOKASSA_SHOP_ID: '123456', YOOKASSA_SECRET_KEY: 'synthetic-only', YOOKASSA_TEST_MODE: 'false' })).toThrow('YOOKASSA_RECEIPT_VAT_CODE');
    expect(selectPaymentProvider({ N4_PAYMENTS_MODE: 'fake' }).mode).toBe('fake');
  });

  it('freezes exact cents, own intent return and one full-payment service receipt without altering email identity', () => {
    const frozen = serializePaymentPurchase(base);
    const request = JSON.parse(new TextDecoder().decode(frozen.providerRequestBytes));
    expect(frozen.receipt.email).toBe('Buyer@example.test');
    expect(request.amount).toEqual({ value: '990.00', currency: 'RUB' });
    expect(request.confirmation).toEqual({ type: 'redirect', return_url: `https://xn--80aaoue2am.site/pro/return?intent=${ORDER}` });
    expect(request.receipt).toEqual({ customer: { email: 'Buyer@example.test' }, internet: true,
      items: [{ description: base.description, quantity: '1.00', amount: request.amount,
        vat_code: 1, payment_subject: 'service', payment_mode: 'full_payment' }] });
    expect(Object.keys(request).sort()).toEqual(['amount', 'capture', 'confirmation', 'description', 'metadata', 'receipt']);
    expect(request.receipt.tax_system_code).toBeUndefined(); expect(request.receipt.timezone).toBeUndefined();
    expect(request.save_payment_method).toBeUndefined(); expect(request.payment_method_id).toBeUndefined();
    expect(validateFrozenPaymentRequest(frozen.providerRequestBytes, ORDER)).toEqual({ orderId: ORDER, amountMinor: 99000 });
  });

  it('rejects altered persisted card/receipt/order semantics before a POST can be invoked', () => {
    const original = JSON.parse(new TextDecoder().decode(serializePaymentPurchase(base).providerRequestBytes));
    for (const change of [
      (v: typeof original) => { v.save_payment_method = true; },
      (v: typeof original) => { v.receipt.items[0].vat_code = 2; },
      (v: typeof original) => { v.receipt.items[0].amount.value = '9.00'; },
      (v: typeof original) => { v.metadata.order_id = PAYMENT; },
      (v: typeof original) => { v.receipt.customer.email = 'x\r\n@example.test'; },
    ]) {
      const value = structuredClone(original); change(value);
      expect(() => validateFrozenPaymentRequest(new TextEncoder().encode(JSON.stringify(value)), ORDER)).toThrow();
    }
    expect(() => serializePaymentPurchase({ ...base, appOrigin: 'invalid-Buyer@example.test' })).toThrow('app_origin_invalid');
  });
});

describe('actual byte-stream and original body deadline controls', () => {
  for (const headers of [{}, { 'content-length': '1' }] as Record<string, string>[]) {
    it(`refuses multibyte overflow independently of small/absent Content-Length ${JSON.stringify(headers)}`, async () => {
      const bytes = new TextEncoder().encode(JSON.stringify({ value: 'я'.repeat(33000) }));
      expect(new TextDecoder().decode(bytes).length).toBeLessThan(65536);
      const fetchImpl = vi.fn(async () => streamed([bytes.subarray(0, 32000), bytes.subarray(32000)], headers));
      await expect(requestPaymentJson({ path: `/payments/${PAYMENT}`, authorization: 'synthetic', fetchImpl })).rejects.toThrow('provider_body_limit');
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    });
  }
  it('accepts exactly65536 bytes and refuses malformed UTF8 instead of replacing it', async () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ x: 'a'.repeat(65528) }));
    expect(bytes.byteLength).toBe(65536);
    const result = await requestPaymentJson({ path: `/payments/${PAYMENT}`, authorization: 'synthetic', fetchImpl: async () => streamed([bytes]) });
    expect(String(result.x).length).toBe(65528);
    const broken = Uint8Array.from([123, 34, 120, 34, 58, 34, 255, 34, 125]);
    await expect(requestPaymentJson({ path: `/payments/${PAYMENT}`, authorization: 'synthetic', fetchImpl: async () => streamed([broken]) })).rejects.toThrow(PaymentProviderUnavailable);
  });
  it('spent original budget makes zero fetch calls', async () => {
    const fetchImpl = vi.fn(async () => json({}));
    const expired = deadline(1); await new Promise(resolve => setTimeout(resolve, 5));
    await expect(requestPaymentJson({ path: `/payments/${PAYMENT}`, authorization: 'synthetic', fetchImpl, deadline: expired })).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it('public read helper cannot turn extra raw bytes into a POST backdoor', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => json({}));
    const injected = { path: '/payments', authorization: 'synthetic', fetchImpl,
      bytes: new TextEncoder().encode('{"capture":true}'), idempotenceKey: ORDER };
    await requestPaymentJson(injected);
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('GET');
    expect(fetchImpl.mock.calls[0]?.[1]?.body).toBeUndefined();
  });
  it('a stalled reader is aborted and canceled after the original remaining budget', async () => {
    let canceled = false, signal: AbortSignal | undefined;
    const fetchImpl: typeof fetch = async (_url, init) => {
      signal = init?.signal ?? undefined;
      return new Response(new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode('{"x":')); },
        cancel() { canceled = true; } }), { headers: { 'content-type': 'application/json' } });
    };
    const started = performance.now();
    await expect(requestPaymentJson({ path: `/payments/${PAYMENT}`, authorization: 'synthetic', fetchImpl, deadline: deadline(100) })).rejects.toThrow();
    expect(performance.now() - started).toBeLessThan(1000); expect(signal?.aborted).toBe(true); expect(canceled).toBe(true);
  });
  it('redirect/nonJSON/status errors cannot be parsed as successful provider objects', async () => {
    for (const response of [new Response('{}', { status: 302 }), new Response('{}', { status: 503 }),
      new Response('{}', { headers: { 'content-type': 'text/html' } })]) {
      await expect(requestPaymentJson({ path: `/payments/${PAYMENT}`, authorization: 'synthetic', fetchImpl: async () => response })).rejects.toThrow(PaymentProviderUnavailable);
    }
  });
});

describe('fetched remote provenance and fiscal facts', () => {
  it('preserves exact remote identity and nanosecond timestamp; unknown receipt and fee remain unknown', async () => {
    const provider = createYooKassaProvider({ shopId: '123456', secretKey: 'synthetic', testMode: false,
      receiptProfile: FAKE_RECEIPT_PROFILE, fetchImpl: async () => json(payment({ receipt_registration: 'future_value' })) });
    const result = await provider.getPayment(PAYMENT);
    expect(result.identity).toEqual({ provider: 'yookassa', environment: 'live', merchantId: '123456' });
    expect(result.receiptRegistration).toBe('unknown'); expect(result.feeMinor).toBeNull();
    expect(result.paidAt).toBe('2026-12-09T12:00:00.123456789Z');
  });
  it('rejects foreign shop/environment/negative-fee/impossible dates and incompatible paid status', async () => {
    for (const extra of [{ recipient: { account_id: '999999' } }, { test: true },
      { income_amount: { value: '991.00', currency: 'RUB' } }, { captured_at: '2026-02-31T12:00:00Z' }, { paid: false }]) {
      const provider = createYooKassaProvider({ shopId: '123456', secretKey: 'synthetic', testMode: false,
        receiptProfile: FAKE_RECEIPT_PROFILE, fetchImpl: async () => json(payment(extra)) });
      await expect(provider.getPayment(PAYMENT)).rejects.toThrow();
    }
  });
  it('refund fetch preserves exact ID, original timestamp and separate receipt registration', async () => {
    const provider = createYooKassaProvider({ shopId: '123456', secretKey: 'synthetic', testMode: false,
      receiptProfile: FAKE_RECEIPT_PROFILE, fetchImpl: async () => json({ id: REFUND, status: 'succeeded',
        payment_id: PAYMENT, amount: { value: '10.00', currency: 'RUB' }, created_at: '2026-12-09T12:01:00.123456789Z', receipt_registration: 'canceled' }) });
    const result = await provider.getRefund(REFUND);
    expect(result).toMatchObject({ id: REFUND, paymentId: PAYMENT, amountMinor: 1000,
      refundedAt: '2026-12-09T12:01:00.123456789Z', receiptRegistration: 'canceled', identity: provider.identity });
  });
});

describe('real loopback HTTP response streams through the Yoo transport', () => {
  let origin = '';
  let hits = 0;
  const server = createServer((request, response) => {
    hits += 1; response.writeHead(200, { 'content-type': 'application/json' });
    if (request.url === '/stall') { response.write('{"pending":'); return; }
    response.write('{"value":"'); response.write('я'.repeat(33000)); response.end('"}');
  });
  beforeAll(async () => { await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address(); if (!address || typeof address === 'string') throw new Error('fixture not listening');
    origin = `http://127.0.0.1:${address.port}`; });
  afterAll(async () => { server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); });
  it('reads actual chunked bytes and aborts a real stalled body, with no external target', async () => {
    const bridge = (path: string): typeof fetch => async (url, init) => {
      expect(String(url)).toBe(`https://api.yookassa.ru/v3/payments/${PAYMENT}`);
      return fetch(`${origin}${path}`, init);
    };
    await expect(requestPaymentJson({ path: `/payments/${PAYMENT}`, authorization: 'synthetic', fetchImpl: bridge('/overflow') })).rejects.toThrow('provider_body_limit');
    await expect(requestPaymentJson({ path: `/payments/${PAYMENT}`, authorization: 'synthetic', fetchImpl: bridge('/stall'), deadline: deadline(200) })).rejects.toThrow();
    expect(hits).toBe(2);
  });
});
