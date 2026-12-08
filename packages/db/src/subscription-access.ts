import type { QuotaLimits } from '@n4/shared';
import type { DbClient, DbPool } from './pool.js';

/** Cancellation stops renewal; access lasts until the paid period ends. Refunds expire it. */
export async function hasActiveSubscription(executor: DbPool | DbClient, accountId: string | null): Promise<boolean> {
  if (accountId === null) return false;
  const result = await executor.query(
    `SELECT 1 FROM subscription
     WHERE account_id = $1 AND status IN ('active', 'canceled') AND current_period_end > now()
     LIMIT 1`,
    [accountId],
  );
  return result.rows.length > 0;
}

/** Resolve the current entitlement for a queued job, including a canceled paid period. */
export async function quotaLimitsForSession(pool: DbPool, sessionId: string, base: QuotaLimits, scanLimitPro: number): Promise<QuotaLimits> {
  const session = await pool.query<{ account_id: string | null }>('SELECT account_id FROM device_session WHERE id = $1', [sessionId]);
  const paid = await hasActiveSubscription(pool, session.rows[0]?.account_id ?? null);
  return paid ? { ...base, scanLimitUser: scanLimitPro } : base;
}
