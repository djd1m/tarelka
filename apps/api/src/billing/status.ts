import { PaymentDomainError, requireUuid, type DbClient, type DbPool, type OwnedPaymentIntentStatus } from '@n4/db';

export async function ownedPaymentStatus(db: DbPool | DbClient, accountId: string, intentId: string, mode: 'fake' | 'test' | 'live'): Promise<OwnedPaymentIntentStatus> {
  try { requireUuid(intentId); } catch { throw new PaymentDomainError('not_found'); }
  const row = (await db.query<{
    id: string; account_status: string; intent_status: string; failure_reason: string | null; environment: 'fake' | 'test' | 'live' | null;
    snapshot_version: number | null; snapshot_scrubbed_at: Date | null; provider_payment_id: string | null;
    fulfillment_state: 'unfulfilled' | 'granted' | 'blocked' | null; refund_state: 'none' | 'partial' | 'full' | null;
    refund_total_minor: number | null; refund_version: string | null; resolved_refund_version: string | null;
    review_reason: string | null; receipt_registration: 'unknown' | 'pending' | 'succeeded' | 'canceled' | null; current_period_end: Date | null;
  }>(`SELECT i.id,a.status AS account_status,i.status AS intent_status,i.failure_reason,i.environment,i.snapshot_version,
      i.snapshot_scrubbed_at,i.provider_payment_id,p.fulfillment_state,p.refund_state,p.refund_total_minor,p.refund_version,
      p.resolved_refund_version,p.review_reason,p.receipt_registration,s.current_period_end
    FROM payment_intent i JOIN account a ON a.id=i.account_id LEFT JOIN payment p ON p.intent_id=i.id
    LEFT JOIN subscription s ON s.id=p.subscription_id WHERE i.id=$1 AND i.account_id=$2`, [intentId, accountId])).rows[0];
  if (!row) throw new PaymentDomainError('not_found');
  if (row.account_status !== 'active' || row.snapshot_scrubbed_at !== null) throw new PaymentDomainError('account_erasing');
  const review = row.snapshot_version !== 1 || row.fulfillment_state === 'blocked' || row.refund_state === 'full'
    || row.refund_version !== null && row.refund_version !== row.resolved_refund_version;
  const state = review ? 'needs_review' : row.fulfillment_state === 'granted' ? 'paid'
    : row.intent_status === 'failed' && row.failure_reason === 'provider_canceled' ? 'canceled'
      : row.provider_payment_id !== null && row.intent_status === 'created' ? 'pending' : 'unconfirmed';
  return { intent_id: row.id, payment_state: state, fulfillment_state: row.fulfillment_state ?? 'unfulfilled',
    refund_state: row.refund_state ?? 'none', refunded_minor: row.refund_total_minor ?? 0,
    receipt_registration: row.receipt_registration ?? 'unknown', current_period_end: row.current_period_end?.toISOString() ?? null,
    mode: row.environment ?? mode };
}
