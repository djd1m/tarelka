/** Canonical payment-domain ports. Billing contact is never an auth identity. */
export type PaymentIdentity =
  | { readonly provider: 'fake'; readonly environment: 'fake'; readonly merchantId: null }
  | { readonly provider: 'yookassa'; readonly environment: 'test' | 'live'; readonly merchantId: string };
export type ReceiptRegistration = 'unknown' | 'pending' | 'succeeded' | 'canceled';
export type FulfillmentState = 'unfulfilled' | 'granted' | 'blocked';
export type RefundState = 'none' | 'partial' | 'full';
export type PaymentState = 'created' | 'pending' | 'paid' | 'canceled' | 'unconfirmed' | 'needs_review';
export interface ReceiptSnapshot {
  readonly version: 1;
  readonly email: string;
  readonly solution: 'yoo_receipt';
  readonly vatCode: 1;
  readonly paymentSubject: 'service';
  readonly paymentMode: 'full_payment';
  readonly internet: true;
}
export interface FrozenPurchase {
  readonly periodDays: number;
  readonly description: string;
  readonly receipt: ReceiptSnapshot;
  readonly returnUrl: string;
  readonly providerRequestVersion: 1;
  readonly providerRequestBytes: Uint8Array;
}
export interface CreatePaymentIntentInput {
  readonly id: string;
  readonly accountId: string;
  readonly idempotencyKey: string;
  readonly priceMinor: number;
  readonly identity: PaymentIdentity;
  readonly purchase: FrozenPurchase;
}
/** Reference contains no recipient/body and confers no right to send. */
export interface PaymentIntentReference {
  readonly id: string;
  readonly accountId: string;
  readonly identity: PaymentIdentity | null;
  readonly status: 'created' | 'succeeded' | 'failed';
  readonly providerPaymentId: string | null;
  readonly priceMinor: number;
  readonly periodDays: number | null;
  readonly failureReason: string | null;
  readonly scrubbed: boolean;
}
export interface DispatchClaim {
  readonly attemptId: string;
  readonly intentId: string;
  readonly accountId: string;
  /** bigint values stay decimal strings to avoid JS integer truncation. */
  readonly accountEpoch: string;
  readonly generation: string;
}
/** P2 starts this local clock before DB admission; never persist/reconstruct it. */
export interface DispatchDeadline {
  readonly startedAtMonotonicMs: number;
  readonly deadlineMonotonicMs: number;
}
/** Returned only by a newly committed admission, never by a durable row read.
 * P2 must wrap it immediately in its nonserializable single-use local token.
 */
export interface CommittedDispatchAdmission {
  readonly claim: DispatchClaim;
  readonly identity: PaymentIdentity;
  readonly providerRequestVersion: 1;
  readonly providerRequestBytes: Uint8Array;
  readonly deadline: DispatchDeadline;
}
export interface ExactRefund {
  readonly identity: PaymentIdentity;
  readonly providerRefundId: string;
  readonly providerPaymentId: string;
  readonly amountMinor: number;
  readonly refundedAt: string;
  readonly receiptRegistration: ReceiptRegistration;
}
export interface RefundSetMember {
  readonly identity: PaymentIdentity;
  readonly providerRefundId: string;
  readonly amountMinor: number;
}
export interface RefundResolutionRequest {
  readonly idempotencyKey: string;
  readonly expectedRefundVersion: string;
  readonly entitlementAction: 'preserve' | 'set_end';
  readonly expectedEnd: string | null;
  readonly newEnd: string | null;
  readonly targetClawbackMinor: number;
  readonly evidenceRef: string;
}
export interface PurchaseStatusFields {
  readonly fulfillment_state: FulfillmentState;
  readonly refund_state: RefundState;
  readonly current_period_end: string | null;
  readonly receipt_registration: ReceiptRegistration;
}
export interface OwnedPaymentIntentStatus extends PurchaseStatusFields {
  readonly intent_id: string;
  readonly payment_state: PaymentState;
  readonly refunded_minor: number;
  readonly mode: 'fake' | 'test' | 'live';
}
export type PendingCheckout = PurchaseStatusFields & {
  readonly intent_id: string;
  readonly payment_state: 'pending';
  readonly redirect_url: string;
  readonly mode: 'fake' | 'test' | 'live';
};
export type CompletedCheckout = PurchaseStatusFields & {
  readonly intent_id: string;
  readonly payment_state: 'paid' | 'canceled' | 'needs_review' | 'unconfirmed';
  readonly redirect_url: null;
  readonly mode: 'fake' | 'test' | 'live';
};
export type CheckoutResult = PendingCheckout | CompletedCheckout;
export class PaymentDomainError extends Error {
  constructor(readonly code: string) { super(code); this.name = 'PaymentDomainError'; }
}
