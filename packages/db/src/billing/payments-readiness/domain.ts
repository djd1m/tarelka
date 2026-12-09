import { createHash } from 'node:crypto';
import { PaymentDomainError, type FrozenPurchase, type PaymentIdentity, type RefundResolutionRequest, type RefundSetMember, type RefundState } from './types.js';

export function hasControlCharacters(value: string): boolean { return [...value].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127); }

export const MAX_PAYMENT_MINOR = 2_147_483_647;
export function requireMinor(value: number, positive = false): void {
  if (!Number.isSafeInteger(value) || value < (positive ? 1 : 0) || value > MAX_PAYMENT_MINOR) throw new PaymentDomainError('invalid_minor');
}
export function requireUuid(value: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) throw new PaymentDomainError('invalid_uuid');
}
export function requireIdempotencyKey(value: string): void {
  if (typeof value !== 'string' || Buffer.byteLength(value, 'utf8') < 1 || Buffer.byteLength(value, 'utf8') > 128 || hasControlCharacters(value)) throw new PaymentDomainError('invalid_idempotency_key');
}
export function requireIdentity(identity: PaymentIdentity): void {
  if (identity.provider === 'fake' && identity.environment === 'fake' && identity.merchantId === null) return;
  if (identity.provider === 'yookassa' && (identity.environment === 'test' || identity.environment === 'live') && typeof identity.merchantId === 'string' && /^[0-9]{1,64}$/.test(identity.merchantId)) return;
  throw new PaymentDomainError('invalid_payment_identity');
}
export function samePaymentIdentity(a: PaymentIdentity, b: PaymentIdentity): boolean {
  return a.provider === b.provider && a.environment === b.environment && a.merchantId === b.merchantId;
}
export function normalizeBillingEmail(value: unknown): string {
  if (typeof value !== 'string' || /[\r\n]/.test(value)) throw new PaymentDomainError('invalid_receipt_email');
  const email = value.trim();
  if (Buffer.byteLength(email, 'utf8') > 254 || !/^[\x21-\x7e]+$/.test(email)) throw new PaymentDomainError('invalid_receipt_email');
  const parts = email.split('@');
  const local = parts[0], domain = parts[1];
  if (parts.length !== 2 || local === undefined || domain === undefined || local.length < 1 || local.length > 64
    || !/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+$/.test(local) || local.startsWith('.') || local.endsWith('.') || local.includes('..')) throw new PaymentDomainError('invalid_receipt_email');
  const labels = domain.split('.');
  if (labels.length < 2 || labels.some(label => label.length > 63 || !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label))) throw new PaymentDomainError('invalid_receipt_email');
  return `${local}@${domain.toLowerCase()}`;
}
export function checkoutRequestFingerprint(receiptEmail: string): string {
  return createHash('sha256').update(JSON.stringify(['billing-contact-v1', normalizeBillingEmail(receiptEmail)])).digest('hex');
}
/** Validates the frozen envelope, not P2's provider-specific serialization. */
export function validateFrozenPurchase(purchase: FrozenPurchase): void {
  if (!Number.isSafeInteger(purchase.periodDays) || purchase.periodDays <= 0 || purchase.periodDays > 3660
    || typeof purchase.description !== 'string' || [...purchase.description].length < 1 || [...purchase.description].length > 128
    || hasControlCharacters(purchase.description)) throw new PaymentDomainError('invalid_purchase');
  const receipt = purchase.receipt;
  if (receipt.version !== 1 || receipt.solution !== 'yoo_receipt' || receipt.vatCode !== 1 || receipt.paymentSubject !== 'service'
    || receipt.paymentMode !== 'full_payment' || receipt.internet !== true || normalizeBillingEmail(receipt.email) !== receipt.email
    || Object.keys(receipt).sort().join(',') !== 'email,internet,paymentMode,paymentSubject,solution,vatCode,version') throw new PaymentDomainError('invalid_receipt_snapshot');
  let url: URL;
  try { url = new URL(purchase.returnUrl); } catch { throw new PaymentDomainError('invalid_return_url'); }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.hash !== '' || Buffer.byteLength(purchase.returnUrl) > 2048) throw new PaymentDomainError('invalid_return_url');
  if (purchase.providerRequestVersion !== 1 || !(purchase.providerRequestBytes instanceof Uint8Array)
    || purchase.providerRequestBytes.byteLength < 1 || purchase.providerRequestBytes.byteLength > 65536) throw new PaymentDomainError('invalid_provider_request');
  try {
    const body: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(purchase.providerRequestBytes));
    if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new Error('not object');
  } catch { throw new PaymentDomainError('invalid_provider_request'); }
}
export function refundSetVersion(refunds: readonly RefundSetMember[]): string {
  const entries = refunds.map(refund => {
    requireIdentity(refund.identity); requireMinor(refund.amountMinor, true);
    if (!refund.providerRefundId || Buffer.byteLength(refund.providerRefundId) > 128) throw new PaymentDomainError('invalid_refund_id');
    return [refund.identity.provider, refund.identity.environment, refund.identity.merchantId, refund.providerRefundId, refund.amountMinor] as const;
  });
  entries.sort((a, b) => { const left = JSON.stringify(a), right = JSON.stringify(b); return left < right ? -1 : left > right ? 1 : 0; });
  if (new Set(entries.map(entry => JSON.stringify(entry.slice(0, 4)))).size !== entries.length) throw new PaymentDomainError('duplicate_refund_identity');
  return createHash('sha256').update(JSON.stringify(['refund-set-v1', entries])).digest('hex');
}
export function classifyRefundTotal(grossMinor: number, amounts: readonly number[]): { totalMinor: number; state: RefundState } {
  requireMinor(grossMinor, true);
  let totalMinor = 0;
  for (const amount of amounts) { requireMinor(amount, true); totalMinor += amount; if (totalMinor > grossMinor) throw new PaymentDomainError('refund_over_total'); }
  return { totalMinor, state: totalMinor === 0 ? 'none' : totalMinor === grossMinor ? 'full' : 'partial' };
}
function timestampMicros(value: string | null): bigint {
  if (value === null || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/.test(value)) throw new PaymentDomainError('invalid_timestamp');
  const seconds = value.slice(0, 19), date = new Date(`${seconds}Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,19) !== seconds) throw new PaymentDomainError('invalid_timestamp');
  const fraction = value.includes('.') ? value.slice(20,-1).padEnd(6,'0') : '000000';
  return BigInt(date.getTime())*1000n + BigInt(fraction);
}
function validTimestamp(value: string | null): boolean {
  try { timestampMicros(value); return true; } catch { return false; }
}
export function resolutionRequestHash(request: RefundResolutionRequest): string {
  requireIdempotencyKey(request.idempotencyKey); requireMinor(request.targetClawbackMinor);
  if (!/^[0-9a-f]{64}$/.test(request.expectedRefundVersion) || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(request.evidenceRef) || /[\r\n]/.test(request.evidenceRef)
    || (request.expectedEnd !== null && !validTimestamp(request.expectedEnd))
    || (request.entitlementAction !== 'preserve' && request.entitlementAction !== 'set_end')
    || (request.entitlementAction === 'preserve' && request.newEnd !== null)
    || (request.entitlementAction === 'set_end' && (!validTimestamp(request.expectedEnd) || !validTimestamp(request.newEnd)))) throw new PaymentDomainError('invalid_resolution');
  return createHash('sha256').update(JSON.stringify(['refund-resolution-v1', request.expectedRefundVersion, request.entitlementAction,
    request.expectedEnd, request.newEnd, request.targetClawbackMinor, request.evidenceRef])).digest('hex');
}
export function clawbackDelta(originalMinor: number, alreadyMinor: number, targetMinor: number): number {
  requireMinor(originalMinor); requireMinor(alreadyMinor); requireMinor(targetMinor);
  if (alreadyMinor > targetMinor || targetMinor > originalMinor) throw new PaymentDomainError('invalid_clawback_target');
  return -(targetMinor - alreadyMinor);
}
export function requireSafeEntitlementEnd(input: { readonly fulfillmentState: string | null; readonly fundedPaymentCount: number;
  readonly linkedSubscription: boolean; readonly periodStart: string; readonly currentEnd: string; readonly expectedEnd: string; readonly newEnd: string }): void {
  if (input.fulfillmentState !== 'granted' || input.fundedPaymentCount !== 1 || !input.linkedSubscription
    || ![input.periodStart, input.currentEnd, input.expectedEnd, input.newEnd].every(validTimestamp)
    || timestampMicros(input.currentEnd) !== timestampMicros(input.expectedEnd) || timestampMicros(input.newEnd) <= timestampMicros(input.periodStart)
    || timestampMicros(input.newEnd) > timestampMicros(input.currentEnd)) throw new PaymentDomainError('unsafe_entitlement_change');
}
/** Never subtract the whole accrual and count its prior negative clawback twice. */
export function heldAccrualMinor(input: { readonly originalMinor: number; readonly clawbackMinor: number;
  readonly unresolved: boolean; readonly availableAt: Date; readonly cutoff: Date }): number {
  requireMinor(input.originalMinor); requireMinor(input.clawbackMinor);
  if (input.clawbackMinor > input.originalMinor || !Number.isFinite(input.availableAt.getTime()) || !Number.isFinite(input.cutoff.getTime())) throw new PaymentDomainError('invalid_accrual_hold');
  return input.unresolved && input.availableAt <= input.cutoff ? input.originalMinor - input.clawbackMinor : 0;
}
