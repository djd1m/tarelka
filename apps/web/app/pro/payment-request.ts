import type { CheckoutResult, OwnedPaymentIntentStatus } from '@n4/db';

export const MAX_POLL_ATTEMPTS = 20;
export const POLL_INTERVAL_MS = 1500;
export const CHECKOUT_KEY_STORAGE = 'tarelka:checkout-key:v1';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;
export type PaymentMode = 'fake' | 'test' | 'live';
export interface BillingActor { readonly authenticated: boolean; readonly resetRequired: boolean; readonly owner: boolean }
export interface SubscriptionView {
  readonly status: 'none' | 'active' | 'past_due' | 'canceled' | 'expired';
  readonly current_period_end: string | null; readonly price_minor: number; readonly canceled_at: string | null;
  readonly mode: PaymentMode; readonly paid_access: boolean; readonly manual_renewal: true;
}
export class BillingUiError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); this.name = 'BillingUiError'; }
}
function bad(): never { throw new BillingUiError(502, 'invalid_response'); }
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) bad();
  return value as Record<string, unknown>;
}
function closed(value: unknown, keys: readonly string[]): Record<string, unknown> {
  const row = object(value); if (Object.keys(row).length !== keys.length || keys.some(k => !(k in row))) bad(); return row;
}
function member<T extends string>(value: unknown, allowed: readonly T[]): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) bad(); return value as T;
}
function minor(value: unknown, positive = false): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < (positive ? 1 : 0)) bad(); return value;
}
export function opaqueTimestamp(value: unknown, nullable = true): string | null {
  if (nullable && value === null) return null;
  if (typeof value !== 'string' || !DATE.test(value) || !Number.isFinite(Date.parse(value))
    || new Date(value).toISOString().slice(0, 19) !== value.slice(0, 19)) bad();
  // Keep the original microseconds. Date serialization would destroy optimistic evidence.
  return value;
}
export function intentId(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new BillingUiError(422, 'invalid_intent'); return value;
}
export function parseBillingActor(value: unknown): BillingActor {
  const row = object(value);
  if (typeof row.authenticated !== 'boolean' || row.session_reset_required !== undefined && typeof row.session_reset_required !== 'boolean'
    || row.owner !== undefined && typeof row.owner !== 'boolean') bad();
  return { authenticated: row.authenticated, resetRequired: row.session_reset_required === true, owner: row.owner === true };
}
export function parseSubscription(value: unknown): SubscriptionView {
  const row = closed(value, ['status', 'current_period_end', 'price_minor', 'canceled_at', 'mode', 'paid_access', 'manual_renewal']);
  if (typeof row.paid_access !== 'boolean' || row.manual_renewal !== true) bad();
  const status = member(row.status, ['none', 'active', 'past_due', 'canceled', 'expired'] as const), end = opaqueTimestamp(row.current_period_end);
  if (row.paid_access && (!(status === 'active' || status === 'canceled') || end === null || Date.parse(end) <= Date.now())) bad();
  return { status, current_period_end: end, price_minor: minor(row.price_minor, true), canceled_at: opaqueTimestamp(row.canceled_at),
    mode: member(row.mode, ['fake', 'test', 'live'] as const), paid_access: row.paid_access, manual_renewal: true };
}
function statusFields(row: Record<string, unknown>) {
  return { fulfillment_state: member(row.fulfillment_state, ['unfulfilled', 'granted', 'blocked'] as const),
    refund_state: member(row.refund_state, ['none', 'partial', 'full'] as const),
    current_period_end: opaqueTimestamp(row.current_period_end),
    receipt_registration: member(row.receipt_registration, ['unknown', 'pending', 'succeeded', 'canceled'] as const),
    mode: member(row.mode, ['fake', 'test', 'live'] as const), intent_id: intentId(row.intent_id) };
}
export function parseOwnedStatus(value: unknown, expected: string): OwnedPaymentIntentStatus {
  const row = closed(value, ['intent_id', 'payment_state', 'fulfillment_state', 'refund_state', 'refunded_minor', 'receipt_registration', 'current_period_end', 'mode']);
  const common = statusFields(row); if (common.intent_id !== intentId(expected)) bad();
  const refunded = minor(row.refunded_minor);
  if ((common.refund_state === 'none') !== (refunded === 0)) bad();
  return { ...common, payment_state: member(row.payment_state, ['created', 'pending', 'paid', 'canceled', 'unconfirmed', 'needs_review'] as const), refunded_minor: refunded };
}
export function parseCheckout(value: unknown, status: number): CheckoutResult {
  const row = closed(value, ['intent_id', 'payment_state', 'redirect_url', 'fulfillment_state', 'refund_state', 'receipt_registration', 'current_period_end', 'mode']);
  const common = statusFields(row);
  if (status === 201 && row.payment_state === 'pending') {
    if (common.refund_state !== 'none' || common.fulfillment_state !== 'unfulfilled') bad();
    if (typeof row.redirect_url !== 'string' || row.redirect_url.length > 2048) bad();
    let url: URL; try { url = new URL(row.redirect_url); } catch { bad(); }
    if (url.protocol !== 'https:' || url.username || url.password) bad();
    return { ...common, payment_state: 'pending', redirect_url: row.redirect_url };
  }
  if (status !== 200 || row.redirect_url !== null) bad();
  return { ...common, payment_state: member(row.payment_state, ['paid', 'canceled', 'needs_review', 'unconfirmed'] as const), redirect_url: null };
}
export function normalizeReceiptEmail(value: string): string {
  if (/[\r\n]/.test(value)) throw new BillingUiError(422, 'invalid_receipt_email');
  const email = value.trim(), parts = email.split('@'), local = parts[0], domain = parts[1];
  if (email.length > 254 || !/^[\x21-\x7e]+$/.test(email) || parts.length !== 2 || !local || !domain || local.length > 64
    || !/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+$/.test(local) || local.startsWith('.') || local.endsWith('.') || local.includes('..')
    || domain.split('.').length < 2 || domain.split('.').some(s => s.length > 63 || !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(s))) throw new BillingUiError(422, 'invalid_receipt_email');
  return `${local}@${domain.toLowerCase()}`;
}
export async function billingRequest(path: string, options: { body?: unknown; signal?: AbortSignal } = {}, fetcher: typeof fetch = fetch): Promise<{ status: number; data: unknown }> {
  let response: Response;
  try { response = await fetcher(path, { method: options.body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: options.signal,
    ...(options.body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(options.body) }) }); }
  catch { throw new BillingUiError(0, 'outcome_unknown'); }
  if (options.signal?.aborted) throw new BillingUiError(0, 'canceled_read');
  let body: unknown; try { body = await response.json(); } catch { throw new BillingUiError(502, 'invalid_response'); }
  if (!response.ok) {
    const error = object(object(body).error), code = typeof error.code === 'string' && /^[a-z_]{1,80}$/.test(error.code) ? error.code : 'unavailable';
    throw new BillingUiError(response.status, code);
  }
  return { status: response.status, data: object(body).data };
}
export async function freshBillingActor(signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<BillingActor> {
  return parseBillingActor((await billingRequest('/api/v1/auth/me', { signal }, fetcher)).data);
}
export async function loadBillingContext(signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<{ actor: BillingActor; subscription: SubscriptionView | null }> {
  const actor = await freshBillingActor(signal, fetcher);
  if (signal?.aborted) throw new BillingUiError(0, 'canceled_read');
  return { actor, subscription: actor.authenticated && !actor.resetRequired ? parseSubscription((await billingRequest('/api/v1/subscription', { signal }, fetcher)).data) : null };
}
export async function submitCheckout(input: { key: string; email: string; confirmed: boolean }, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<CheckoutResult> {
  if (!input.confirmed) throw new BillingUiError(422, 'receipt_confirmation_required');
  const email = normalizeReceiptEmail(input.email); intentId(input.key);
  const actor = await freshBillingActor(signal, fetcher);
  if (!actor.authenticated || actor.resetRequired || signal?.aborted) throw new BillingUiError(401, 'account_required');
  const response = await billingRequest('/api/v1/subscription/checkout', { body: { idempotency_key: input.key, receipt_email: email }, signal }, fetcher);
  return parseCheckout(response.data, response.status);
}
export function billingMessage(error: unknown): string {
  const code = error instanceof BillingUiError ? error.code : 'outcome_unknown';
  const messages: Record<string, string> = {
    invalid_receipt_email: 'Укажите почту для чека без пробелов и опечаток.', receipt_confirmation_required: 'Подтвердите адрес для чека.',
    account_required: 'Для оплаты войдите в аккаунт в настройках.', account_erasing: 'Прежний аккаунт недоступен. Продолжите через настройки.',
    already_subscribed: 'Оплаченный период ещё действует. Обновите состояние подписки.',
    idempotency_conflict: 'Это попытка оплаты с другим адресом. Повторите с прежней почтой для чека или обратитесь в поддержку.',
    intent_pending: 'Другая оплата ещё не завершена. Проверьте прежнюю попытку или обратитесь в поддержку.',
    payment_reconciliation_required: 'Эту оплату должна проверить команда. Не создавайте новую попытку.',
    payment_identity_conflict: 'Эту попытку оплаты должна проверить команда. Обратитесь в поддержку.',
    fiscal_configuration_unavailable: 'Приём оплаты пока недоступен. Обратитесь в поддержку.',
    dispatch_in_progress: 'Предыдущая попытка ещё обрабатывается. Проверьте её статус или повторите ту же попытку позже.',
    stale_review: 'Данные возврата изменились. Обновите список и примите новое решение.',
    unsafe_entitlement_change: 'Так изменить срок доступа нельзя. Обновите данные и проверьте оплаченные периоды.',
    invalid_resolution: 'Проверьте сумму, даты и код подтверждающего документа.',
  };
  return messages[code] ?? 'Результат операции пока неизвестен. Проверьте статус или повторите ту же попытку. Новая оплата не создаётся автоматически.';
}
export function formatMoney(value: number): string {
  if (!Number.isSafeInteger(value)) throw new Error('invalid_minor');
  const sign = value < 0 ? '−' : '', abs = Math.abs(value), cents = abs % 100;
  return `${sign}${Math.floor(abs / 100)}${cents ? `,${String(cents).padStart(2, '0')}` : ''} ₽`;
}
export function parseMoneyInput(value: string): number {
  if (!/^(?:0|[1-9]\d{0,8})(?:[,.]\d{1,2})?$/.test(value)) throw new BillingUiError(422, 'invalid_resolution');
  const [whole, fraction = ''] = value.replace(',', '.').split('.'), result = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(result)) throw new BillingUiError(422, 'invalid_resolution'); return result;
}
/** Only this random non-authorizing UUID may survive a tab reload. No contact/actor/status. */
export function createCheckoutKeyStore(storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
  let memory: string | null = null;
  return {
    peek(): string | null { try { const saved = storage?.getItem(CHECKOUT_KEY_STORAGE); if (saved && UUID.test(saved)) memory = saved; } catch { /* Memory remains useful when tab storage is unavailable. */ } return memory; },
    get(): string { const saved = this.peek(); if (saved) return saved; memory = crypto.randomUUID(); try { storage?.setItem(CHECKOUT_KEY_STORAGE, memory); } catch { /* No PII or provider state is persisted. */ } return memory; },
    clear(): void { memory = null; try { storage?.removeItem(CHECKOUT_KEY_STORAGE); } catch { /* Optional tab storage. */ } },
  };
}
export function browserCheckoutKeyStore() {
  let storage: Storage | undefined; try { storage = typeof window !== 'undefined' ? window.sessionStorage : undefined; } catch { /* Private mode. */ }
  return createCheckoutKeyStore(storage);
}
export async function readOwnedStatus(id: string, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<OwnedPaymentIntentStatus> {
  intentId(id); const actor = await freshBillingActor(signal, fetcher);
  if (!actor.authenticated || actor.resetRequired || signal?.aborted) throw new BillingUiError(401, 'account_required');
  return parseOwnedStatus((await billingRequest(`/api/v1/subscription/intents/${encodeURIComponent(id)}`, { signal }, fetcher)).data, id);
}
export function terminalPurchase(status: OwnedPaymentIntentStatus): boolean {
  return status.refund_state !== 'none' || ['paid', 'canceled', 'needs_review'].includes(status.payment_state);
}
export async function pollOwnedStatus(id: string, options: { signal: AbortSignal; onStatus: (value: OwnedPaymentIntentStatus) => void; wait?: (ms: number, signal: AbortSignal) => Promise<void> }, fetcher: typeof fetch = fetch): Promise<'terminal' | 'unconfirmed'> {
  const wait = options.wait ?? ((ms, signal) => new Promise<void>(resolve => { const timer = setTimeout(done, ms); function done() { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); } signal.addEventListener('abort', done, { once: true }); if (signal.aborted) done(); }));
  intentId(id);
  for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS && !options.signal.aborted; attempt++) {
    try { const value = await readOwnedStatus(id, options.signal, fetcher); if (options.signal.aborted) break; options.onStatus(value); if (terminalPurchase(value)) return 'terminal'; }
    catch (error) { if (error instanceof BillingUiError && [401, 403, 404].includes(error.status)) throw error; }
    if (attempt + 1 < MAX_POLL_ATTEMPTS && !options.signal.aborted) await wait(POLL_INTERVAL_MS, options.signal);
  }
  return 'unconfirmed';
}

export interface RefundReviewRow {
  readonly payment_id: string; readonly created_at: string; readonly gross_minor: number; readonly refunded_minor: number;
  readonly refund_state: 'partial' | 'full'; readonly refund_version: string; readonly fulfillment_state: 'unfulfilled' | 'granted' | 'blocked';
  readonly original_accrual_minor: number; readonly current_clawback_minor: number; readonly expected_end: string | null;
  readonly review_reason: string | null; readonly receipt_registration: 'unknown' | 'pending' | 'succeeded' | 'canceled';
}
export function parseReviewPage(value: unknown): { entries: readonly RefundReviewRow[]; next_cursor: string | null } {
  const row = closed(value, ['entries', 'next_cursor']);
  if (!Array.isArray(row.entries) || row.entries.length > 100 || row.next_cursor !== null && (typeof row.next_cursor !== 'string' || row.next_cursor.length < 1 || row.next_cursor.length > 4096 || [...row.next_cursor].some(char => char.charCodeAt(0) < 33 || char.charCodeAt(0) === 127 || /\s/.test(char)))) bad();
  const entries = row.entries.map(value => {
    const r = closed(value, ['payment_id', 'created_at', 'gross_minor', 'refunded_minor', 'refund_state', 'refund_version', 'fulfillment_state', 'original_accrual_minor', 'current_clawback_minor', 'expected_end', 'review_reason', 'receipt_registration']);
    const gross = minor(r.gross_minor, true), refunded = minor(r.refunded_minor, true), accrual = minor(r.original_accrual_minor), clawback = minor(r.current_clawback_minor);
    if (typeof r.refund_version !== 'string' || !/^[a-f0-9]{64}$/.test(r.refund_version) || refunded > gross || clawback > accrual
      || r.review_reason !== null && (typeof r.review_reason !== 'string' || !/^[a-z_]{1,80}$/.test(r.review_reason))) bad();
    const state = member(r.refund_state, ['partial', 'full'] as const); if ((state === 'full') !== (refunded === gross)) bad();
    return { payment_id: intentId(r.payment_id), created_at: opaqueTimestamp(r.created_at, false)!, gross_minor: gross, refunded_minor: refunded,
      refund_state: state, refund_version: r.refund_version, fulfillment_state: member(r.fulfillment_state, ['unfulfilled', 'granted', 'blocked'] as const),
      original_accrual_minor: accrual, current_clawback_minor: clawback, expected_end: opaqueTimestamp(r.expected_end), review_reason: r.review_reason as string | null,
      receipt_registration: member(r.receipt_registration, ['unknown', 'pending', 'succeeded', 'canceled'] as const) };
  });
  if (new Set(entries.map(r => r.payment_id)).size !== entries.length) bad();
  return { entries, next_cursor: row.next_cursor as string | null };
}
export interface RefundResolutionInput {
  readonly idempotency_key: string; readonly expected_refund_version: string; readonly entitlement_action: 'preserve' | 'set_end';
  readonly expected_end: string | null; readonly new_end: string | null; readonly target_clawback_minor: number; readonly evidence_ref: string;
}
export function resolutionInput(row: RefundReviewRow, draft: { action: 'preserve' | 'set_end'; newEnd: string | null; target: string; evidence: string }, key: string): RefundResolutionInput {
  intentId(key); const target = parseMoneyInput(draft.target);
  if (target < row.current_clawback_minor || target > row.original_accrual_minor || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(draft.evidence)) throw new BillingUiError(422, 'invalid_resolution');
  let newEnd: string | null = null;
  if (draft.action === 'set_end') {
    if (row.fulfillment_state !== 'granted' || row.expected_end === null || draft.newEnd === null) throw new BillingUiError(422, 'invalid_resolution');
    newEnd = opaqueTimestamp(draft.newEnd, false); if (Date.parse(newEnd!) > Date.parse(row.expected_end)) throw new BillingUiError(422, 'invalid_resolution');
  }
  return Object.freeze({ idempotency_key: key, expected_refund_version: row.refund_version, entitlement_action: draft.action,
    expected_end: row.expected_end, new_end: newEnd, target_clawback_minor: target, evidence_ref: draft.evidence });
}
export async function loadRefundReviews(cursor: string | null, signal?: AbortSignal, fetcher: typeof fetch = fetch) {
  const actor = await freshBillingActor(signal, fetcher);
  if (!actor.authenticated || !actor.owner || actor.resetRequired || signal?.aborted) throw new BillingUiError(404, 'not_found');
  const query = new URLSearchParams({ limit: '50', ...(cursor ? { cursor } : {}) });
  return parseReviewPage((await billingRequest(`/api/v1/admin/refund-reviews?${query}`, { signal }, fetcher)).data);
}
export async function submitRefundResolution(payment: string, input: RefundResolutionInput, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<{ resolution_id: string; target_clawback_minor: number }> {
  intentId(payment); const actor = await freshBillingActor(signal, fetcher);
  if (!actor.authenticated || !actor.owner || actor.resetRequired || signal?.aborted) throw new BillingUiError(404, 'not_found');
  const response = await billingRequest(`/api/v1/admin/refund-reviews/${encodeURIComponent(payment)}/resolve`, { body: input, signal }, fetcher);
  if (![200, 201].includes(response.status)) bad();
  const row = closed(response.data, ['resolution_id', 'target_clawback_minor']);
  if (row.target_clawback_minor !== input.target_clawback_minor) bad();
  return { resolution_id: intentId(row.resolution_id), target_clawback_minor: minor(row.target_clawback_minor) };
}
