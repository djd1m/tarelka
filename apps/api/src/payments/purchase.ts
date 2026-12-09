import { hasControlCharacters, normalizeBillingEmail, requireMinor, requireUuid, validateFrozenPurchase, type FrozenPurchase } from '@n4/db';
import { PaymentVerificationError } from './provider.js';
import type { ReceiptProfile } from './receipt-config.js';

function verify(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new PaymentVerificationError(reason);
}
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function keys(value: Record<string, unknown>, expected: string[]): boolean {
  return Object.keys(value).sort().join(',') === expected.sort().join(',');
}
export function formatPaymentMinor(amount: number): string {
  requireMinor(amount, true);
  return `${Math.floor(amount / 100)}.${String(amount % 100).padStart(2, '0')}`;
}
function minor(value: unknown): number {
  verify(record(value) && keys(value, ['value', 'currency']) && value.currency === 'RUB'
    && typeof value.value === 'string' && /^(?:0|[1-9]\d*)\.\d{2}$/.test(value.value), 'frozen_amount_invalid');
  const [whole, fraction] = value.value.split('.');
  const amount = Number(whole) * 100 + Number(fraction);
  requireMinor(amount, true); return amount;
}

/** Run once for a NEW intent. A retry sends its stored bytes unchanged. */
export function serializePaymentPurchase(input: {
  readonly orderId: string; readonly amountMinor: number; readonly periodDays: number;
  readonly description: string; readonly appOrigin: string; readonly receiptEmail: unknown;
  readonly profile: ReceiptProfile;
}): FrozenPurchase {
  requireUuid(input.orderId); requireMinor(input.amountMinor, true);
  let origin: URL;
  try { origin = new URL(input.appOrigin); } catch { throw new PaymentVerificationError('app_origin_invalid'); }
  verify(origin.protocol === 'https:' && origin.username === '' && origin.password === ''
    && origin.pathname === '/' && origin.search === '' && origin.hash === '', 'app_origin_invalid');
  const receipt = Object.freeze({ ...input.profile, email: normalizeBillingEmail(input.receiptEmail) });
  const returnUrl = `${origin.origin}/pro/return?intent=${input.orderId}`;
  const amount = { value: formatPaymentMinor(input.amountMinor), currency: 'RUB' };
  const body = {
    amount, capture: true, confirmation: { type: 'redirect', return_url: returnUrl },
    description: input.description, metadata: { order_id: input.orderId },
    receipt: { customer: { email: receipt.email }, internet: true, items: [{
      description: input.description, quantity: '1.00', amount,
      vat_code: receipt.vatCode, payment_subject: receipt.paymentSubject, payment_mode: receipt.paymentMode,
    }] },
  };
  const purchase: FrozenPurchase = Object.freeze({ periodDays: input.periodDays, description: input.description,
    receipt, returnUrl, providerRequestVersion: 1,
    providerRequestBytes: new TextEncoder().encode(JSON.stringify(body)) });
  validateFrozenPurchase(purchase);
  validateFrozenPaymentRequest(purchase.providerRequestBytes, input.orderId);
  return purchase;
}

/** Validate, never rebuild, persisted provider bytes before the actual POST. */
export function validateFrozenPaymentRequest(bytes: Uint8Array, expectedOrder: string): {
  readonly orderId: string; readonly amountMinor: number;
} {
  verify(bytes.byteLength > 0 && bytes.byteLength <= 65536, 'frozen_request_invalid');
  let value: unknown;
  try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new PaymentVerificationError('frozen_request_invalid'); }
  verify(record(value) && keys(value, ['amount', 'capture', 'confirmation', 'description', 'metadata', 'receipt'])
    && value.capture === true, 'frozen_request_invalid');
  const amountMinor = minor(value.amount);
  verify(typeof value.description === 'string' && [...value.description].length >= 1
    && [...value.description].length <= 128 && !hasControlCharacters(value.description), 'frozen_description_invalid');
  verify(record(value.metadata) && keys(value.metadata, ['order_id']) && value.metadata.order_id === expectedOrder,
    'frozen_order_invalid');
  requireUuid(expectedOrder);
  verify(record(value.confirmation) && keys(value.confirmation, ['type', 'return_url'])
    && value.confirmation.type === 'redirect' && typeof value.confirmation.return_url === 'string', 'frozen_return_invalid');
  let url: URL;
  try { url = new URL(value.confirmation.return_url); } catch { throw new PaymentVerificationError('frozen_return_invalid'); }
  verify(url.protocol === 'https:' && url.username === '' && url.password === '' && url.hash === ''
    && url.pathname === '/pro/return' && url.searchParams.size === 1 && url.searchParams.get('intent') === expectedOrder,
  'frozen_return_invalid');
  const receipt = value.receipt;
  verify(record(receipt) && keys(receipt, ['customer', 'internet', 'items']) && receipt.internet === true
    && record(receipt.customer) && keys(receipt.customer, ['email']) && typeof receipt.customer.email === 'string'
    && normalizeBillingEmail(receipt.customer.email) === receipt.customer.email
    && Array.isArray(receipt.items) && receipt.items.length === 1, 'frozen_receipt_invalid');
  const item: unknown = receipt.items[0];
  verify(record(item) && keys(item, ['description', 'quantity', 'amount', 'vat_code', 'payment_subject', 'payment_mode'])
    && item.description === value.description && item.quantity === '1.00' && minor(item.amount) === amountMinor
    && item.vat_code === 1 && item.payment_subject === 'service' && item.payment_mode === 'full_payment', 'frozen_receipt_invalid');
  return { orderId: expectedOrder, amountMinor };
}
