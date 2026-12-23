import type { DbClient } from '../pool.js';

export type PwaEligibility = (actor: { accountId: string; emailVerified: boolean; email: string | null; telegramUserId: string | null }) => boolean;

/** Only call after locking the current account and its session. Never rely on a prior HTTP check. */
export async function eligibleForPush(db: DbClient, accountId: string | null, eligible?: PwaEligibility): Promise<boolean> {
  if (eligible === undefined) return true;
  if (!accountId) return false;
  const row = (await db.query<{ email: string | null; telegram_user_id: string | null; email_verified: boolean }>(
    "SELECT email,telegram_user_id,email_verified_at IS NOT NULL AS email_verified FROM account WHERE id=$1 AND status='active'", [accountId],
  )).rows[0];
  return !!row && eligible({
    accountId, emailVerified: row.email_verified,
    email: row.email, telegramUserId: row.telegram_user_id,
  }) === true;
}
