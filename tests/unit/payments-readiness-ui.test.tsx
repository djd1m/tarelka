import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  BillingUiError, CHECKOUT_KEY_STORAGE, MAX_POLL_ATTEMPTS, POLL_INTERVAL_MS, billingMessage, createCheckoutKeyStore,
  loadBillingContext, loadRefundReviews, normalizeReceiptEmail, parseCheckout, parseMoneyInput, parseOwnedStatus,
  parseReviewPage, parseSubscription, pollOwnedStatus, resolutionInput, submitCheckout, submitRefundResolution,
} from '../../apps/web/app/pro/payment-request.js';
import { PurchaseStatus } from '../../apps/web/app/pro/payment-status.js';

const id = '003b849f-d803-4eb6-a45a-767bc028be55', other = '103b849f-d803-4eb6-a45a-767bc028be55';
const fields = { intent_id: id, fulfillment_state: 'unfulfilled', refund_state: 'none', current_period_end: null, receipt_registration: 'unknown', mode: 'fake' };
const owned = { ...fields, payment_state: 'created', refunded_minor: 0 };
const review = { payment_id: id, created_at: '2026-12-09T12:00:00.123456Z', gross_minor: 10000, refunded_minor: 2000, refund_state: 'partial',
  refund_version: 'a'.repeat(64), fulfillment_state: 'granted', original_accrual_minor: 500, current_clawback_minor: 100,
  expected_end: '2027-01-09T12:00:00.123456Z', review_reason: null, receipt_registration: 'pending' };
const response = (data: unknown, status = 200) => new Response(JSON.stringify(status >= 400 ? { error: { code: data } } : { data }), { status, headers: { 'content-type': 'application/json' } });
function client(handler: (path: string, init?: RequestInit) => Response | Promise<Response>) {
  return vi.fn((path: unknown, init?: RequestInit) => Promise.resolve(handler(String(path), init))) as unknown as typeof fetch;
}
const actor = { authenticated: true, owner: true };

describe('Payments UI canonical wire and actual request boundaries', () => {
  it('accepts only201 pending with safe URL and200 completed with null redirect', () => {
    expect(parseCheckout({ ...fields, payment_state: 'pending', redirect_url: 'https://pay.example.test/form' }, 201).payment_state).toBe('pending');
    expect(parseCheckout({ ...fields, payment_state: 'paid', redirect_url: null }, 200).redirect_url).toBeNull();
    for (const [status, patch] of [[200, { payment_state: 'pending', redirect_url: 'https://pay.example.test' }], [201, { payment_state: 'paid', redirect_url: null }], [200, { payment_state: 'paid', redirect_url: 'https://evil.test' }], [201, { payment_state: 'pending', redirect_url: null }]] as const) {
      expect(() => parseCheckout({ ...fields, ...patch }, status)).toThrow();
    }
    for (const url of ['javascript:alert(1)', 'http://pay.example.test', 'https://a:b@pay.example.test']) expect(() => parseCheckout({ ...fields, payment_state: 'pending', redirect_url: url }, 201)).toThrow();
    expect(() => parseCheckout({ ...fields, payment_state: 'pending', redirect_url: 'https://pay.example.test', extra: true }, 201)).toThrow();
  });
  it('ties owned response to the requested intent and refuses impossible refund or date evidence', () => {
    expect(parseOwnedStatus(owned, id).intent_id).toBe(id);
    expect(() => parseOwnedStatus(owned, other)).toThrow();
    expect(() => parseOwnedStatus({ ...owned, refund_state: 'partial' }, id)).toThrow();
    expect(() => parseOwnedStatus({ ...owned, current_period_end: '2027-02-31T12:00:00Z' }, id)).toThrow();
    expect(() => parseOwnedStatus({ ...owned, receipt_registration: 'delivered' }, id)).toThrow();
  });
  it('subscription label alone cannot create paid access and private reads precede any payment request', async () => {
    const subscription = { status: 'active', current_period_end: '2020-01-01T00:00:00Z', price_minor: 10000, canceled_at: null, mode: 'fake', paid_access: false, manual_renewal: true };
    expect(parseSubscription(subscription).paid_access).toBe(false);
    expect(() => parseSubscription({ ...subscription, paid_access: true })).toThrow();
    const calls: string[] = [], f = client((path, init) => { calls.push(path); expect(init).toMatchObject({ credentials: 'same-origin', cache: 'no-store', redirect: 'error' }); return response(path.endsWith('/me') ? actor : subscription); });
    expect((await loadBillingContext(undefined, f)).subscription?.paid_access).toBe(false);
    expect(calls).toEqual(['/api/v1/auth/me', '/api/v1/subscription']);
  });
  it('requires explicit contact confirmation and fresh active account before the actualPOST', async () => {
    const bodies: unknown[] = [], calls: string[] = [];
    const f = client((path, init) => { calls.push(path); if (path.endsWith('/me')) return response(actor); bodies.push(JSON.parse(String(init?.body))); return response({ ...fields, payment_state: 'unconfirmed', redirect_url: null }); });
    await expect(submitCheckout({ key: id, email: 'Bill@EXAMPLE.test', confirmed: false }, undefined, f)).rejects.toMatchObject({ code: 'receipt_confirmation_required' }); expect(calls).toEqual([]);
    await submitCheckout({ key: id, email: ' Bill@EXAMPLE.test ', confirmed: true }, undefined, f);
    expect(calls).toEqual(['/api/v1/auth/me', '/api/v1/subscription/checkout']); expect(bodies).toEqual([{ idempotency_key: id, receipt_email: 'Bill@example.test' }]);
    for (const identity of [{ authenticated: false }, { authenticated: true, session_reset_required: true }]) {
      const noPost = client(path => { expect(path).toBe('/api/v1/auth/me'); return response(identity); });
      await expect(submitCheckout({ key: id, email: 'b@example.test', confirmed: true }, undefined, noPost)).rejects.toMatchObject({ code: 'account_required' });
    }
    const canceled = new AbortController(); canceled.abort(); const noPost = client(path => { expect(path).toBe('/api/v1/auth/me'); return response(actor); });
    await expect(submitCheckout({ key: id, email: 'b@example.test', confirmed: true }, canceled.signal, noPost)).rejects.toBeInstanceOf(BillingUiError);
  });
  it('billing validation preserves local-case and rejects controls without mutating authentication', () => {
    expect(normalizeReceiptEmail('Local.Name@EXAMPLE.TEST')).toBe('Local.Name@example.test');
    for (const email of ['a\n@example.test', 'а@example.test', 'a..b@example.test', '.a@example.test', 'a@example', 'a@-example.test', 'a @example.test']) expect(() => normalizeReceiptEmail(email)).toThrow();
  });
  it('unknown outcome can retry the identical contact and key, including a tab-reload key store', async () => {
    const persisted = new Map<string, string>(), storage = { getItem: (key: string) => persisted.get(key) ?? null, setItem: (key: string, value: string) => { persisted.set(key, value); }, removeItem: (key: string) => { persisted.delete(key); } };
    const first = createCheckoutKeyStore(storage), key = first.get(), bodies: string[] = [];
    const f = client((path, init) => { if (path.endsWith('/me')) return response(actor); bodies.push(String(init?.body)); return bodies.length === 1 ? response('payment_provider_unavailable', 503) : response({ ...fields, payment_state: 'unconfirmed', redirect_url: null }); });
    await expect(submitCheckout({ key, email: 'a@example.test', confirmed: true }, undefined, f)).rejects.toMatchObject({ status: 503 });
    const afterReload = createCheckoutKeyStore(storage); expect(afterReload.get()).toBe(key);
    await submitCheckout({ key: afterReload.get(), email: 'a@example.test', confirmed: true }, undefined, f); expect(bodies[1]).toBe(bodies[0]);
    expect([...persisted]).toEqual([[CHECKOUT_KEY_STORAGE, key]]); expect(key).toMatch(/^[a-f0-9-]{36}$/); expect([...persisted.values()].join('')).not.toContain('@');
    afterReload.clear(); expect(persisted.size).toBe(0);
    const blockedStore = createCheckoutKeyStore({ getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } }); expect(blockedStore.get()).toBe(blockedStore.get());
  });
  it('polls only the exact owned intent at most20 times and stops on a verified terminal state', async () => {
    const paths: string[] = [], waits: number[] = [], f = client(path => { paths.push(path); return response(path.endsWith('/me') ? actor : owned); });
    const count: unknown[] = [];
    expect(await pollOwnedStatus(id, { signal: new AbortController().signal, onStatus: value => count.push(value), wait: async ms => { waits.push(ms); } }, f)).toBe('unconfirmed');
    expect(count.length).toBe(MAX_POLL_ATTEMPTS); expect(waits).toEqual(Array(19).fill(POLL_INTERVAL_MS));
    expect(paths.filter(path => path.includes('/intents/'))).toEqual(Array(20).fill(`/api/v1/subscription/intents/${id}`)); expect(paths).not.toContain('/api/v1/subscription');
    const terminal = client(path => response(path.endsWith('/me') ? actor : { ...owned, payment_state: 'paid', fulfillment_state: 'granted' }));
    expect(await pollOwnedStatus(id, { signal: new AbortController().signal, onStatus: () => undefined, wait: async () => { throw new Error('must stop'); } }, terminal)).toBe('terminal');
    expect(vi.mocked(terminal).mock.calls.length).toBe(2);
  });
  it('abort and unavailable ownership stop old-state delivery instead of inferring success elsewhere', async () => {
    const abort = new AbortController(), seen: unknown[] = [], paths: string[] = [];
    const f = client(path => { paths.push(path); return response(path.endsWith('/me') ? actor : owned); });
    await pollOwnedStatus(id, { signal: abort.signal, onStatus: value => { seen.push(value); abort.abort(); }, wait: async () => { throw new Error('no wait after abort'); } }, f);
    expect(seen.length).toBe(1); expect(paths.length).toBe(2);
    const foreign = client(path => response(path.endsWith('/me') ? actor : 'not_found', path.endsWith('/me') ? 200 : 404));
    await expect(pollOwnedStatus(id, { signal: new AbortController().signal, onStatus: () => { throw new Error('foreign data'); } }, foreign)).rejects.toMatchObject({ status: 404 });
  });
  it('keeps receipt registration and refund classification distinct from access and mailbox claims', () => {
    const partial = { ...owned, payment_state: 'needs_review', refund_state: 'partial', refunded_minor: 2000 };
    const parsed = parseOwnedStatus(partial, id), html = renderToStaticMarkup(<PurchaseStatus value={parsed} />);
    expect(html).toContain('Частичный возврат'); expect(html).toContain('20 ₽'); expect(html).toContain('Регистрация чека пока не подтверждена'); expect(html).not.toContain('автоматически');
    const registered = renderToStaticMarkup(<PurchaseStatus value={parseOwnedStatus({ ...owned, receipt_registration: 'succeeded' }, id)} />);
    expect(registered).toContain('Это не подтверждает доставку письма');
    expect(billingMessage(new BillingUiError(503, 'payment_provider_unavailable'))).not.toMatch(/не списаны|вернутся автоматически/);
  });
  it('owner review preserves exact full-microsecond evidence and validates bounded cumulative decisions', () => {
    const row = parseReviewPage({ entries: [review], next_cursor: null }).entries[0]!;
    const input = resolutionInput(row, { action: 'preserve', newEnd: null, target: '2,00', evidence: 'CASE-1042' }, other);
    expect(input).toMatchObject({ expected_end: '2027-01-09T12:00:00.123456Z', target_clawback_minor: 200, expected_refund_version: 'a'.repeat(64) });
    expect(parseMoneyInput('0,01')).toBe(1); expect(parseMoneyInput('20.05')).toBe(2005);
    for (const target of ['0,99', '5,01', '-1', '1e2', '1,001']) expect(() => resolutionInput(row, { action: 'preserve', newEnd: null, target, evidence: 'CASE-1' }, other)).toThrow();
    expect(() => resolutionInput(row, { action: 'preserve', newEnd: null, target: '2', evidence: 'https://example.test' }, other)).toThrow();
    expect(() => resolutionInput(row, { action: 'set_end', newEnd: '2028-01-09T00:00:00Z', target: '2', evidence: 'CASE-1' }, other)).toThrow();
    expect(() => parseReviewPage({ entries: [{ ...review, refunded_minor: 11000 }], next_cursor: null })).toThrow();
    expect(() => parseReviewPage({ entries: [review, review], next_cursor: null })).toThrow();
  });
  it('owner requests check fresh authority before inbox or mutation and keep identical review replay evidence', async () => {
    const row = parseReviewPage({ entries: [review], next_cursor: 'cursor1' }).entries[0]!, input = resolutionInput(row, { action: 'preserve', newEnd: null, target: '2', evidence: 'CASE-1' }, other);
    const bodies: string[] = [], paths: string[] = [], f = client((path, init) => { paths.push(path); if (path.endsWith('/me')) return response(actor); if (path.includes('/resolve')) { bodies.push(String(init?.body)); return response({ resolution_id: other, target_clawback_minor: 200 }, bodies.length === 1 ? 201 : 200); } return response({ entries: [review], next_cursor: null }); });
    await loadRefundReviews(null, undefined, f); await submitRefundResolution(id, input, undefined, f); await submitRefundResolution(id, input, undefined, f);
    expect(paths[0]).toBe('/api/v1/auth/me'); expect(paths[1]).toContain('/api/v1/admin/refund-reviews?'); expect(bodies[0]).toBe(bodies[1]); expect(JSON.parse(bodies[0]!).expected_end).toBe(review.expected_end);
    const denied = client(path => { expect(path).toBe('/api/v1/auth/me'); return response({ authenticated: true, owner: false }); });
    await expect(loadRefundReviews(null, undefined, denied)).rejects.toMatchObject({ status: 404 });
    await expect(submitRefundResolution(id, input, undefined, denied)).rejects.toMatchObject({ status: 404 });
  });
});
