import type { DbClient } from './pool.js';

/** Caller holds lockScanBudget, before changing/detaching this session binding. */
export async function revokeSessionEmailTokens(db: DbClient, sessionId: string): Promise<void> {
  await db.query(`UPDATE email_verification_token SET used_at=COALESCE(used_at,clock_timestamp())
    WHERE issuing_session_hash=(SELECT cookie_token_hash FROM device_session WHERE id=$1) AND used_at IS NULL`, [sessionId]);
}
