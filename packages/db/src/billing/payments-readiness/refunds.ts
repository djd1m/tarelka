import type { DbClient } from '../../pool.js';
import { hasControlCharacters, classifyRefundTotal, refundSetVersion, requireIdentity, requireMinor, samePaymentIdentity } from './domain.js';
import { identityFromRow, lockOwnedPaymentIntent, lockPaymentAccount } from './intents.js';
import { PaymentDomainError, type ExactRefund, type RefundState, type ReceiptRegistration } from './types.js';

export interface LockedMoneyPayment {
  id: string; account_id: string; intent_id: string | null; provider: string; environment: string | null; merchant_id: string | null;
  provider_payment_id: string; gross_minor: number; refund_state: RefundState | null; refund_total_minor: number | null;
  refund_version: string | null; resolved_refund_version: string | null; fulfillment_state: string | null;
}
/** Caller must already be in a TX and must not hold any later-order locks.
 * Account → intent → payment → sorted affected partners. No entitlement mutation.
 */
export async function lockPaymentMoneyRows(client: DbClient, accountId: string, paymentId: string): Promise<LockedMoneyPayment> {
  await lockPaymentAccount(client, accountId);
  const found = (await client.query<{ intent_id: string | null }>('SELECT intent_id FROM payment WHERE id=$1 AND account_id=$2', [paymentId, accountId])).rows[0];
  if (found === undefined) throw new PaymentDomainError('not_found');
  if (found.intent_id !== null) await lockOwnedPaymentIntent(client, accountId, found.intent_id);
  const payment = (await client.query<LockedMoneyPayment>('SELECT * FROM payment WHERE id=$1 AND account_id=$2 FOR UPDATE', [paymentId, accountId])).rows[0];
  if (payment === undefined || payment.intent_id !== found.intent_id) throw new PaymentDomainError('not_found');
  const partners = await client.query<{ partner_id: string }>('SELECT DISTINCT partner_id FROM commission_entry WHERE payment_id=$1 ORDER BY partner_id', [paymentId]);
  for (const partner of partners.rows) await client.query('SELECT id FROM partner WHERE id=$1 FOR UPDATE', [partner.partner_id]);
  return payment;
}
interface RefundRow {
  provider: string; environment: string; merchant_id: string | null; provider_refund_id: string;
  provider_payment_id: string; payment_id: string; amount_minor: number; refunded_at: Date; provider_refunded_at: string; receipt_registration: ReceiptRegistration; timestamp_matches?: boolean;
}
/** Verified inputs only; caller's TX also owns provider-event claim/application.
 * Inserts exact financial facts and review hold. Never grants/revokes/claws back.
 */
export async function recordVerifiedPaymentRefund(client: DbClient, input: { accountId: string; paymentId: string; refund: ExactRefund }): Promise<{
  kind: 'recorded' | 'duplicate'; state: RefundState; totalMinor: number; refundVersion: string;
}> {
  const { refund } = input;
  requireIdentity(refund.identity); requireMinor(refund.amountMinor, true);
  if (!refund.providerRefundId || Buffer.byteLength(refund.providerRefundId) > 128 || hasControlCharacters(refund.providerRefundId)
    || !refund.providerPaymentId || Buffer.byteLength(refund.providerPaymentId) > 128
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(refund.refundedAt) || !Number.isFinite(Date.parse(refund.refundedAt))
    || !['unknown','pending','succeeded','canceled'].includes(refund.receiptRegistration)) throw new PaymentDomainError('invalid_refund');
  const payment = await lockPaymentMoneyRows(client, input.accountId, input.paymentId);
  const identity = identityFromRow(payment);
  if (identity === null || payment.intent_id === null || payment.fulfillment_state === null) throw new PaymentDomainError('payment_reconciliation_required');
  if (!samePaymentIdentity(identity, refund.identity) || payment.provider_payment_id !== refund.providerPaymentId) throw new PaymentDomainError('payment_identity_conflict');
  const inserted = await client.query(`INSERT INTO payment_refund
    (payment_id,provider,environment,merchant_id,provider_refund_id,provider_payment_id,amount_minor,refunded_at,provider_refunded_at,receipt_registration)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8::text::timestamptz,$8::text,$9) ON CONFLICT DO NOTHING RETURNING id`,
  [payment.id, identity.provider, identity.environment, identity.merchantId, refund.providerRefundId, refund.providerPaymentId,
    refund.amountMinor, refund.refundedAt, refund.receiptRegistration]);
  const same = (await client.query<RefundRow>(`SELECT *,provider_refunded_at=$5 AS timestamp_matches FROM payment_refund WHERE provider=$1 AND environment=$2
    AND merchant_id IS NOT DISTINCT FROM $3 AND provider_refund_id=$4`, [identity.provider, identity.environment, identity.merchantId, refund.providerRefundId, refund.refundedAt])).rows[0];
  // Duplicate immutable identity must describe the same original monetary fact.
  const timestampMatches = same?.timestamp_matches;
  if (same === undefined || same.payment_id !== payment.id || same.provider_payment_id !== refund.providerPaymentId
    || same.amount_minor !== refund.amountMinor || timestampMatches !== true) throw new PaymentDomainError('refund_verification_conflict');
  const refunds = (await client.query<RefundRow>('SELECT * FROM payment_refund WHERE payment_id=$1 ORDER BY provider_refund_id', [payment.id])).rows;
  const total = classifyRefundTotal(payment.gross_minor, refunds.map(row => row.amount_minor));
  const version = refundSetVersion(refunds.map(row => {
    const memberIdentity = identityFromRow(row);
    if (memberIdentity === null) throw new PaymentDomainError('payment_identity_conflict');
    return { identity: memberIdentity, providerRefundId: row.provider_refund_id, amountMinor: row.amount_minor };
  }));
  if (inserted.rowCount !== 0) {
    await client.query(`UPDATE payment SET refund_total_minor=$2,refund_state=$3,refund_version=$4,needs_review=true,
      status=CASE WHEN $3='full' THEN 'refunded'::payment_status ELSE status END WHERE id=$1`, [payment.id, total.totalMinor, total.state, version]);
  }
  return { kind: inserted.rowCount === 0 ? 'duplicate' : 'recorded', state: total.state, totalMinor: total.totalMinor, refundVersion: version };
}
/** Shared payout/CSV predicate. Call under partner FOR UPDATE before writing a
 * payout. Reading this function alone never authorizes or reserves a payout.
 */
export async function readPartnerReviewBalance(client: DbClient, partnerId: string, cutoff: Date): Promise<{
  historicalBalanceMinor: number; maturedBalanceMinor: number; heldForReviewMinor: number; payableMinor: number;
}> {
  if (!Number.isFinite(cutoff.getTime())) throw new PaymentDomainError('invalid_cutoff');
  const row = (await client.query<{ historical: string; matured: string; held: string }>(`WITH ledger AS (
    SELECT coalesce(sum(amount_minor::bigint),0) AS historical,
      coalesce(sum(CASE WHEN amount_minor<0 OR available_at<=$2 THEN amount_minor::bigint ELSE 0 END),0) AS matured
    FROM commission_entry WHERE partner_id=$1
  ), holds AS (
    SELECT coalesce(sum(greatest(0,a.amount_minor::bigint-coalesce(c.clawed,0))),0) AS held
    FROM commission_entry a JOIN payment p ON p.id=a.payment_id
    LEFT JOIN LATERAL (SELECT -sum(x.amount_minor::bigint) AS clawed FROM commission_entry x
      WHERE x.payment_id=p.id AND x.partner_id=a.partner_id AND x.kind='clawback') c ON true
    WHERE a.partner_id=$1 AND a.kind='accrual' AND a.available_at<=$2
      AND p.refund_version IS NOT NULL AND p.refund_version IS DISTINCT FROM p.resolved_refund_version
  ) SELECT ledger.historical::text,ledger.matured::text,holds.held::text FROM ledger CROSS JOIN holds`, [partnerId, cutoff])).rows[0];
  if (row === undefined) throw new Error('review balance missing');
  const historicalBalanceMinor = Number(row.historical), maturedBalanceMinor = Number(row.matured), heldForReviewMinor = Number(row.held);
  const payableMinor = maturedBalanceMinor - heldForReviewMinor;
  if (![historicalBalanceMinor,maturedBalanceMinor,heldForReviewMinor,payableMinor].every(Number.isSafeInteger)) throw new PaymentDomainError('balance_out_of_range');
  return { historicalBalanceMinor, maturedBalanceMinor, heldForReviewMinor, payableMinor };
}
