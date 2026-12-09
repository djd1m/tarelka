import { createHash } from 'node:crypto';
import {
  bindPaymentProviderId, hasControlCharacters, identityFromRow, lockOwnedPaymentIntent, lockPaymentAccount,
  PaymentDomainError, recordVerifiedPaymentRefund, requireMinor, samePaymentIdentity,
  withTransaction, type DbClient, type DbPool, type IntentRow, type PaymentIdentity,
  type ReceiptRegistration,
} from '@n4/db';
import { accrueCommission } from '../commission/accrue.js';
import { firstPaidDecision } from '../commission/first-paid.js';
import { notifyPartner } from '../notifications/notify.js';
import { PaymentVerificationError, type RemotePayment, type RemoteRefund } from '../payments/provider.js';

export interface MoneyPayment {
  id: string; account_id: string; intent_id: string | null; subscription_id: string | null;
  provider: string; environment: string | null; merchant_id: string | null; provider_payment_id: string;
  gross_minor: number; fee_minor: number | null; net_minor: number | null; paid_at: Date;
  fulfillment_state: 'unfulfilled' | 'granted' | 'blocked' | null;
  refund_state: 'none' | 'partial' | 'full' | null; refund_total_minor: number | null;
  refund_version: string | null; resolved_refund_version: string | null;
  status: string; needs_review: boolean; review_reason: string | null;
  receipt_registration: ReceiptRegistration | null;
}
export interface PaymentApplicationDeps { readonly pool: DbPool; readonly identity: PaymentIdentity; readonly holdDays: number }
export interface PaymentApplicationOutcome {
  readonly applied: boolean;
  readonly reason: 'applied' | 'duplicate' | 'needs_review' | 'pending' | 'canceled' | 'account_inactive';
  readonly notificationId: string | null;
}
function verified(payment: RemotePayment, identity: PaymentIdentity): void {
  if (!payment.identity || !samePaymentIdentity(payment.identity, identity) || !payment.orderId
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payment.orderId)
    || !payment.id || Buffer.byteLength(payment.id) > 128 || hasControlCharacters(payment.id)
    || payment.currency !== 'RUB' || !['pending','waiting_for_capture','succeeded','canceled'].includes(payment.status)
    || payment.status === 'succeeded' && (!payment.paid || payment.paidAt === null)
    || payment.status !== 'succeeded' && payment.paid) throw new PaymentVerificationError('payment_identity_or_state');
  requireMinor(payment.amountMinor, true);
  if (payment.feeMinor !== null) {
    requireMinor(payment.feeMinor);
    if (payment.feeMinor > payment.amountMinor) throw new PaymentVerificationError('payment_fee');
  }
  if (payment.paidAt !== null && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(payment.paidAt) || !Number.isFinite(Date.parse(payment.paidAt)))) throw new PaymentVerificationError('payment_timestamp');
}
export function remoteReceipt(value: ReceiptRegistration | undefined): ReceiptRegistration {
  return value && ['unknown','pending','succeeded','canceled'].includes(value) ? value : 'unknown';
}
/** Receipt registration is independent evidence; a stale pending cannot undo success. */
export async function mergePaymentReceipt(db: DbClient, id: string, value: ReceiptRegistration | undefined): Promise<void> {
  const receipt = remoteReceipt(value);
  await db.query(`UPDATE payment SET receipt_registration=CASE
    WHEN receipt_registration='succeeded' THEN 'succeeded'
    WHEN $2='succeeded' THEN 'succeeded'
    WHEN receipt_registration='canceled' AND $2 IN ('unknown','pending') THEN 'canceled'
    WHEN $2='unknown' THEN coalesce(receipt_registration,'unknown') ELSE $2 END WHERE id=$1`, [id, receipt]);
}
/** Account/intent/payment already held; acquire all prospective/current partner locks
 * before first-paid FK insertion, accrual or a contested hold can change. */
export async function lockAffectedPartners(db: DbClient, accountId: string, paymentId: string): Promise<void> {
  const ids = (await db.query<{ id: string }>(`WITH fixed AS (
    SELECT partner_id,decision FROM partner_first_paid_attribution WHERE account_id=$1
  ), candidate AS (
    SELECT p.id,p.account_id FROM attribution a JOIN device_session ds ON ds.id=a.device_session_id
    JOIN partner_code pc ON pc.id=a.partner_code_id JOIN partner p ON p.id=pc.partner_id
    WHERE ds.account_id=$1 AND a.status='activated' AND NOT EXISTS(SELECT 1 FROM fixed)
      ORDER BY a.created_at,a.id LIMIT 1
  ) SELECT DISTINCT id FROM (
    SELECT partner_id AS id FROM fixed WHERE decision='fixed'
    UNION SELECT id FROM candidate WHERE account_id IS DISTINCT FROM $1
    UNION SELECT partner_id AS id FROM commission_entry WHERE payment_id=$2
  ) x WHERE id IS NOT NULL ORDER BY id`, [accountId, paymentId])).rows;
  for (const row of ids) await db.query('SELECT id FROM partner WHERE id=$1 FOR UPDATE', [row.id]);
}

/** Caller holds account→intent→payment→partners. No provider/network operation here. */
export async function fulfillPayment(db: DbClient, intent: IntentRow, payment: MoneyPayment, holdDays: number, allowPartial = false): Promise<string | null> {
  if (payment.fulfillment_state === 'granted') return null;
  if (payment.fulfillment_state === 'blocked' || intent.snapshot_version !== 1 || intent.period_days === null
    || payment.intent_id !== intent.id || payment.gross_minor !== intent.price_minor
    || payment.refund_state === 'full' || (!allowPartial && (payment.refund_total_minor ?? 0) > 0)) throw new PaymentDomainError('payment_reconciliation_required');
  const active = (await db.query<{ status: string }>('SELECT status FROM account WHERE id=$1', [intent.account_id])).rows[0];
  if (active?.status !== 'active' || intent.snapshot_scrubbed_at !== null) throw new PaymentDomainError('account_erasing');
  const fixed = await firstPaidDecision(db, intent.account_id, payment.id);
  const subscription = (await db.query<{ id: string }>(`INSERT INTO subscription
    (account_id,status,price_minor,current_period_start,current_period_end,provider,commission_partner_id)
    VALUES($1,'active',$2,clock_timestamp(),clock_timestamp()+make_interval(days=>$3),$4,$5)
    ON CONFLICT(account_id) WHERE status='active' DO UPDATE SET
      current_period_end=greatest(subscription.current_period_end,clock_timestamp())+make_interval(days=>$3),
      failed_renewals=0,status='active'
    RETURNING id`, [intent.account_id, intent.price_minor, intent.period_days, intent.provider,
      fixed.decision === 'fixed' ? fixed.partner_id : null])).rows[0]!;
  await db.query(`UPDATE payment SET subscription_id=$2,fulfillment_state='granted',
    needs_review=($3::boolean OR (refund_version IS NOT NULL AND refund_version IS DISTINCT FROM resolved_refund_version)),
    review_reason=CASE WHEN $3 THEN 'fee_missing' ELSE NULL END WHERE id=$1 AND fulfillment_state='unfulfilled'`,
  [payment.id, subscription.id, payment.net_minor === null]);
  payment.subscription_id = subscription.id; payment.fulfillment_state = 'granted';
  if (payment.net_minor === null) return null;
  const accrual = await accrueCommission(db, { paymentId: payment.id, accountId: intent.account_id,
    subscriptionId: subscription.id, netMinor: payment.net_minor, paidAt: payment.paid_at, holdDays });
  return accrual.kind === 'accrued' ? notifyPartner(db, { partnerId: accrual.partnerId, kind: 'commission_accrued', amountMinor: accrual.amountMinor }) : null;
}

/** Verified facts from GET/adapter only. All network has completed before entering. */
export async function applyVerifiedPayment(deps: PaymentApplicationDeps, remote: RemotePayment, refund?: RemoteRefund): Promise<PaymentApplicationOutcome> {
  verified(remote, deps.identity);
  if (refund && (!refund.identity || !samePaymentIdentity(refund.identity, deps.identity) || refund.paymentId !== remote.id
    || remote.status !== 'succeeded')) throw new PaymentVerificationError('refund_identity_or_original');
  const hint = (await deps.pool.query<{ account_id: string }>('SELECT account_id FROM payment_intent WHERE id=$1', [remote.orderId])).rows[0];
  if (!hint) throw new PaymentVerificationError('payment_order_unknown');
  return withTransaction(deps.pool, async db => {
    const account = await lockPaymentAccount(db, hint.account_id), intent = await lockOwnedPaymentIntent(db, hint.account_id, remote.orderId!);
    const identity = identityFromRow(intent);
    if (identity === null || intent.snapshot_version !== 1 || !samePaymentIdentity(identity, deps.identity)) throw new PaymentVerificationError('payment_purchase_identity');
    if (intent.provider_payment_id !== null && intent.provider_payment_id !== remote.id) throw new PaymentVerificationError('payment_id_conflict');
    const legacy = await db.query('SELECT id FROM payment WHERE provider=$1 AND provider_payment_id=$2 AND environment IS NULL', [identity.provider, remote.id]);
    if (legacy.rowCount) throw new PaymentDomainError('payment_reconciliation_required');
    await bindPaymentProviderId(db, { accountId: intent.account_id, intentId: intent.id, identity, providerPaymentId: remote.id });
    if (remote.status === 'pending' || remote.status === 'waiting_for_capture') return { applied: false, reason: 'pending', notificationId: null };
    const eventKind = refund ? 'refund_succeeded' : remote.status === 'canceled' ? 'payment_canceled' : 'payment_succeeded';
    const eventId = `${eventKind}:${refund?.id ?? remote.id}`;
    const event = await db.query(`INSERT INTO payment_event(provider,environment,merchant_id,provider_event_id,payload_sha256,occurred_at)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`, [identity.provider, identity.environment, identity.merchantId,
      eventId, createHash('sha256').update(JSON.stringify([eventKind,remote.id,refund?.id ?? null])).digest('hex'), refund?.refundedAt ?? remote.paidAt ?? new Date().toISOString()]);
    if (remote.status === 'canceled') {
      const succeeded = await db.query('SELECT id FROM payment WHERE intent_id=$1', [intent.id]);
      if (succeeded.rowCount) throw new PaymentVerificationError('payment_state_regression');
      await db.query("UPDATE payment_intent SET status='failed',failure_reason='provider_canceled' WHERE id=$1 AND status<>'succeeded'", [intent.id]);
      return { applied: Boolean(event.rowCount), reason: 'canceled', notificationId: null };
    }
    if (intent.failure_reason === 'provider_canceled') throw new PaymentVerificationError('payment_state_regression');
    let payment = (await db.query<MoneyPayment>(`SELECT * FROM payment WHERE intent_id=$1 OR
      (provider=$2 AND environment=$3 AND merchant_id IS NOT DISTINCT FROM $4 AND provider_payment_id=$5)
      ORDER BY id FOR UPDATE`, [intent.id, identity.provider, identity.environment, identity.merchantId, remote.id])).rows[0];
    if (payment && (identityFromRow(payment) === null || !samePaymentIdentity(identityFromRow(payment)!, identity)
      || payment.intent_id !== intent.id || payment.account_id !== intent.account_id
      || payment.provider_payment_id !== remote.id || payment.gross_minor !== remote.amountMinor)) throw new PaymentVerificationError('payment_evidence_conflict');
    const fresh = !payment;
    if (!payment && !event.rowCount) throw new PaymentDomainError('payment_reconciliation_required');
    if (!payment) {
      const blocked = remote.amountMinor !== intent.price_minor || account.status !== 'active' || intent.snapshot_scrubbed_at !== null;
      const net = remote.feeMinor === null ? null : remote.amountMinor - remote.feeMinor;
      payment = (await db.query<MoneyPayment>(`INSERT INTO payment(account_id,provider,environment,merchant_id,provider_payment_id,
        intent_id,gross_minor,fee_minor,net_minor,status,needs_review,paid_at,fulfillment_state,refund_state,refund_total_minor,review_reason,receipt_registration)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'succeeded',$10,$11,$12,'none',0,$13,$14) RETURNING *`,
      [intent.account_id, identity.provider, identity.environment, identity.merchantId, remote.id, intent.id, remote.amountMinor,
        remote.feeMinor, net, blocked || net === null || Boolean(refund), remote.paidAt, blocked ? 'blocked' : 'unfulfilled',
        blocked ? (account.status !== 'active' || intent.snapshot_scrubbed_at !== null ? 'account_inactive' : 'amount_mismatch') : net === null ? 'fee_missing' : null,
        remoteReceipt(remote.receiptRegistration)])).rows[0]!;
    }
    await lockAffectedPartners(db, intent.account_id, payment.id);
    // A held amount mismatch or erased purchase is a financial fact, but cannot
    // establish the customer's immutable first eligible paid attribution.
    if (account.status === 'active' && intent.snapshot_scrubbed_at === null
      && payment.fulfillment_state !== 'blocked' && payment.gross_minor === intent.price_minor) {
      await firstPaidDecision(db, intent.account_id, payment.id);
    }
    await mergePaymentReceipt(db, payment.id, remote.receiptRegistration);
    await db.query("UPDATE payment_intent SET status='succeeded' WHERE id=$1", [intent.id]);
    if (refund) {
      const recorded = await recordVerifiedPaymentRefund(db, { accountId: intent.account_id, paymentId: payment.id,
        refund: { identity, providerRefundId: refund.id, providerPaymentId: refund.paymentId, amountMinor: refund.amountMinor,
          refundedAt: refund.refundedAt, receiptRegistration: remoteReceipt(refund.receiptRegistration) } });
      return { applied: recorded.kind === 'recorded', reason: 'needs_review', notificationId: null };
    }
    if (account.status !== 'active' || intent.snapshot_scrubbed_at !== null) return { applied: fresh, reason: 'account_inactive', notificationId: null };
    if (payment.fulfillment_state === 'blocked' || (payment.refund_total_minor ?? 0) > 0) return { applied: false, reason: 'needs_review', notificationId: null };
    const notificationId = payment.fulfillment_state === 'unfulfilled' ? await fulfillPayment(db, intent, payment, deps.holdDays) : null;
    return { applied: fresh || Boolean(notificationId), reason: fresh ? 'applied' : 'duplicate', notificationId };
  });
}
