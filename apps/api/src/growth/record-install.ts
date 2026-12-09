import type { DbClient } from '@n4/db';
/** Marker and fact commit with the accepted scan; old markers are seeded without rewriting old events. */
export async function recordFirstInstall(db: DbClient, sessionId: string): Promise<void> {
  const marker = await db.query(`INSERT INTO session_install_event(device_session_id) VALUES($1)
    ON CONFLICT DO NOTHING RETURNING device_session_id`, [sessionId]);
  if (marker.rowCount !== 1) return;
  await db.query(`INSERT INTO growth_event(type,device_session_id,partner_code_id)
    SELECT 'install',ds.id,a.partner_code_id FROM device_session ds
    LEFT JOIN attribution a ON a.device_session_id=ds.id AND a.status IN ('pending','activated')
    WHERE ds.id=$1`, [sessionId]);
}
