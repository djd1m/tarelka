import type { DbClient } from '@n4/db';

export interface ScanActor {
  readonly deviceSessionId: string;
  readonly accountId: string | null;
}

type Param = `$${number}`;

// The cookie survives logout. Check the current binding in the same statement as the
// scan, even when requireSession already ran. Only an unclaimed scan uses device identity.
// Arguments are SQL identifiers/placeholders from the query, never values from the request.
export function scanOwnerSql(alias: 'recognition' | 'r', session: Param, account: Param): string {
  return `EXISTS (
    SELECT 1 FROM device_session viewer
    LEFT JOIN account viewer_account ON viewer_account.id = viewer.account_id
    WHERE viewer.id = ${session}::uuid
      AND viewer.account_id IS NOT DISTINCT FROM ${account}::uuid
      AND (viewer.account_id IS NULL OR viewer_account.status = 'active')
      AND (${alias}.account_id = viewer.account_id
        OR (${alias}.account_id IS NULL AND ${alias}.device_session_id = viewer.id))
  )`;
}

// For writes, hold the identity stable until commit. Keep the same account → session
// → recognition lock order as login and erasure. Never hold these locks across I/O to S3.
export async function lockScanActor(client: DbClient, actor: ScanActor): Promise<boolean> {
  if (actor.accountId !== null) {
    const active = await client.query("SELECT 1 FROM account WHERE id = $1 AND status = 'active' FOR SHARE", [actor.accountId]);
    if (active.rowCount !== 1) return false;
  }
  const binding = await client.query(
    'SELECT 1 FROM device_session WHERE id = $1 AND account_id IS NOT DISTINCT FROM $2::uuid FOR SHARE',
    [actor.deviceSessionId, actor.accountId],
  );
  return binding.rowCount === 1;
}

// Called after the consent lock, before inserting a diary entry or a public card.
// Direct repository writes must still match the canonical owner of the finished scan.
export async function lockCompletedScan(
  client: DbClient, scanId: string, ownerKey: string, actor: ScanActor | undefined,
): Promise<boolean> {
  if (actor && (ownerKey !== (actor.accountId ?? actor.deviceSessionId) || !await lockScanActor(client, actor))) {
    return false;
  }
  const owned = await client.query(
    `SELECT 1 FROM recognition r WHERE r.id = $1 AND r.status = 'done'
      AND ${actor ? scanOwnerSql('r', '$2', '$3') : 'COALESCE(r.account_id, r.device_session_id) = $2::uuid'}
      FOR SHARE`,
    actor ? [scanId, actor.deviceSessionId, actor.accountId] : [scanId, ownerKey],
  );
  return owned.rowCount === 1;
}
