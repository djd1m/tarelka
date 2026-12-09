import type { DbClient } from './pool.js';

export interface IdentitySession {
  readonly id: string;
  readonly cookie_token_hash: string;
  readonly account_id: string | null;
}

/** Caller already holds lockScanBudget, before any account/session row lock.
 * Resolve participants under that gate, then lock existing accounts and sessions
 * in UUID order. NO KEY UPDATE excludes identity/status writes while allowing a
 * monetary transaction's cross-account notification foreign-key KEY SHARE.
 * New-account creation after email proof is a separate caller-owned exception.
 */
export async function lockIdentityParticipants(
  db: DbClient,
  input: {
    readonly accountIds?: readonly string[];
    readonly sessionIds?: readonly string[];
    readonly sessionHashes?: readonly string[];
    /** Trusted server hash of the opaque HttpOnly installation cookie, revocation only. */
    readonly installationHashes?: readonly string[];
    readonly includeAccountSessions?: boolean;
  },
): Promise<{
  readonly accounts: readonly { readonly id: string; readonly status: string }[];
  readonly sessions: readonly IdentitySession[];
}> {
  const accountIds = [...new Set(input.accountIds ?? [])].sort();
  const hints = (await db.query<IdentitySession>(`SELECT id,cookie_token_hash,account_id
    FROM device_session WHERE id=ANY($1::uuid[]) OR cookie_token_hash=ANY($2::text[])
      OR EXISTS (SELECT 1 FROM pwa_installation proof WHERE proof.device_session_id=device_session.id
        AND proof.install_token_hash=ANY($5::text[]))
      OR ($4::boolean AND (account_id=ANY($3::uuid[]) OR EXISTS (
        SELECT 1 FROM pwa_installation pi WHERE pi.device_session_id=device_session.id
          AND pi.account_id=ANY($3::uuid[])))) ORDER BY id`,
  [[...new Set(input.sessionIds ?? [])], [...new Set(input.sessionHashes ?? [])], accountIds,
    input.includeAccountSessions === true, [...new Set(input.installationHashes ?? [])]])).rows;
  // Revoked bindings retain an account snapshot until rebind/erasure. Resolve it
  // before row locks too; the current session may already belong to another actor.
  const snapshots = (await db.query<{ account_id: string }>(`SELECT DISTINCT account_id
    FROM pwa_installation WHERE device_session_id=ANY($1::uuid[]) AND account_id IS NOT NULL`,
  [hints.map(row => row.id)])).rows;
  const resolvedAccounts = [...new Set([...accountIds, ...hints.flatMap(row => row.account_id ? [row.account_id] : []), ...snapshots.map(row => row.account_id)])].sort();
  const accounts = (await db.query<{ id: string; status: string }>(`SELECT id,status FROM account
    WHERE id=ANY($1::uuid[]) ORDER BY id FOR NO KEY UPDATE`, [resolvedAccounts])).rows;
  const sessions = (await db.query<IdentitySession>(`SELECT id,cookie_token_hash,account_id
    FROM device_session WHERE id=ANY($1::uuid[]) ORDER BY id FOR NO KEY UPDATE`, [hints.map(row => row.id)])).rows;
  return { accounts, sessions };
}
