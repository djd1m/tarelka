import type { DbPool } from '@n4/db';
import type { PaymentProvider } from '../payments/provider.js';
import { requireReadyPayments } from './ready.js';
import { applyVerifiedPayment } from './application.js';

// An in-memory scan position bounds work without starving later known IDs.
// Restart only repeats authenticated GETs and idempotent application.
const scans = new WeakMap<DbPool, { identity: string; at: string; id: string }>();

/** One bounded maintenance pass. This port cannot create a provider payment.
 * Root owns the >=15minute timer/nonoverlap/drain lifecycle.
 */
export async function reconcileKnownPaymentIntents(
  deps: { readonly pool: DbPool; readonly payments: PaymentProvider; readonly holdDays: number },
  options: { readonly limit?: number; readonly concurrency?: number } = {},
): Promise<{ checked: number; applied: number; unavailable: number }> {
  const limit = options.limit ?? 20, concurrency = options.concurrency ?? 4;
  if (!Number.isInteger(limit) || limit < 1 || limit > 20 || !Number.isInteger(concurrency) || concurrency < 1 || concurrency > 4) throw new Error('invalid_reconcile_bounds');
  const payments = requireReadyPayments(deps.payments), identity = payments.identity;
  const identityKey = JSON.stringify(identity), previous = scans.get(deps.pool);
  const cursor = previous?.identity === identityKey ? previous : undefined;
  const candidates = (await deps.pool.query<{ id: string; provider_payment_id: string; cursor_at: string }>(`SELECT i.id,i.provider_payment_id,
    to_char(i.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at
    FROM payment_intent i LEFT JOIN payment p ON p.intent_id=i.id
    WHERE i.provider=$1 AND i.environment=$2 AND i.merchant_id IS NOT DISTINCT FROM $3
      AND i.provider_payment_id IS NOT NULL AND i.snapshot_version=1
      AND (i.status='created' OR p.receipt_registration IN ('unknown','pending'))
      AND ($4::timestamptz IS NULL OR (i.created_at,i.id)>($4::timestamptz,$5::uuid))
    ORDER BY i.created_at,i.id LIMIT $6`, [identity.provider, identity.environment, identity.merchantId, cursor?.at ?? null,cursor?.id ?? null,limit])).rows;
  const last = candidates.at(-1);
  if (last && candidates.length === limit) scans.set(deps.pool,{identity:identityKey,at:last.cursor_at,id:last.id});
  else scans.delete(deps.pool);
  const result = { checked: 0, applied: 0, unavailable: 0 };
  for (let offset = 0; offset < candidates.length; offset += concurrency) {
    await Promise.all(candidates.slice(offset, offset + concurrency).map(async candidate => {
      try {
        const remote = await payments.getPayment(candidate.provider_payment_id);
        if (remote.orderId !== candidate.id) throw new Error('payment_identity_conflict');
        const outcome = await applyVerifiedPayment({ pool: deps.pool, identity, holdDays: deps.holdDays }, remote);
        result.checked += 1; if (outcome.applied) result.applied += 1;
      } catch { result.unavailable += 1; }
    }));
  }
  return result;
}
