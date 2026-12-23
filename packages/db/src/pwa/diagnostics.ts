import type { PwaCategory, PwaPushDiagnostics } from '@n4/shared';
import type { DbPool } from '../pool.js';
import type { PwaEligibility } from './audience.js';
import type { PwaProof } from './types.js';

type Last = NonNullable<PwaPushDiagnostics['last']>;
interface Row {
  account_id: string; email: string | null; email_verified: boolean; telegram_user_id: string | null;
  generation: string; version: string;
  next_category: PwaCategory | null; next_due_at: Date | null;
  last_category: PwaCategory | null; scheduled_at: Date | null;
  status: Last['status'] | 'leased' | null; reason: Last['reason'];
}

/** One read snapshot ties both cookies, active owner, subscription and schedule together.
 * Unlike a normal visit to /current this must never extend or revoke the binding. */
export async function readPushDiagnostics(pool: DbPool, proof: PwaProof, eligible?: PwaEligibility): Promise<PwaPushDiagnostics | null> {
  if (!eligible || !proof.installHash) return null;
  const row = (await pool.query<Row>(`
    SELECT a.id AS account_id, a.email, a.email_verified_at IS NOT NULL AS email_verified, a.telegram_user_id,
           i.generation, p.version, n.category AS next_category, n.next_due_at,
           d.category AS last_category, d.scheduled_at, d.status,
           CASE WHEN d.status='skipped' AND d.terminal_reason IN ('quiet','paused','cooldown','daily_cap','expired')
                THEN d.terminal_reason END AS reason
    FROM device_session s
    JOIN account a ON a.id=s.account_id AND a.status='active'
    JOIN pwa_installation i ON i.device_session_id=s.id AND i.account_id=a.id AND i.state='active'
    JOIN pwa_preference p ON p.installation_id=i.id
    LEFT JOIN LATERAL (
      SELECT category, next_due_at FROM pwa_schedule
      WHERE installation_id=i.id AND p.enabled AND enabled AND next_due_at IS NOT NULL
      ORDER BY next_due_at, category LIMIT 1
    ) n ON true
    LEFT JOIN LATERAL (
      SELECT category, scheduled_at, status, terminal_reason FROM pwa_dispatch
      WHERE installation_id=i.id AND binding_generation=i.generation AND preference_version=p.version
      ORDER BY scheduled_at DESC, id DESC LIMIT 1
    ) d ON true
    WHERE s.cookie_token_hash=$1 AND i.install_token_hash=$2
      AND (i.subscription_expires_at IS NULL OR i.subscription_expires_at>statement_timestamp())
      AND i.last_client_seen_at>statement_timestamp()-interval '90 days'
  `, [proof.sessionHash, proof.installHash])).rows[0];
  if (!row || eligible({
    accountId: row.account_id, emailVerified: row.email_verified, email: row.email, telegramUserId: row.telegram_user_id,
  }) !== true) return null;

  return {
    generation: Number(row.generation), preference_version: Number(row.version),
    next: row.next_category && row.next_due_at ? {
      category: row.next_category, scheduled_at: row.next_due_at.toISOString(),
    } : null,
    last: row.last_category && row.scheduled_at && row.status ? {
      category: row.last_category, scheduled_at: row.scheduled_at.toISOString(),
      status: row.status === 'leased' ? 'queued' : row.status, reason: row.reason,
    } : null,
  };
}
