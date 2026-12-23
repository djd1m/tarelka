import { eligibleForPush, type PwaEligibility } from './audience.js';
import type { PwaDispatchClaim, PwaDispatchOutcome, PwaDispatchRepository, PwaPushPayload, PwaSendAdmission } from '@n4/shared';
import { lockScanBudget, trialView } from '../free-trial.js';
import { withTransaction, type DbClient, type DbPool } from '../pool.js';
import { revokePwaInstallations } from './repository.js';
import { isPwaWeekday, nextPwaOccurrence, pwaWallTime } from './time.js';
import type { PwaSealedSecret } from './types.js';
export { pwaWallTime };

type Category = 'lunch' | 'dinner';
type Reason = 'disabled' | 'revoked' | 'stale_preferences' | 'expired' | 'quiet' | 'paused' | 'cooldown' | 'daily_cap' | 'subscription_expired' | 'retry_exhausted' | 'already_logged';
interface Installation {
  id: string; device_session_id: string; account_id: string | null; generation: string; state: string;
  last_client_seen_at: Date; subscription_expires_at: Date | null; endpoint_digest: string | null;
  secret_ciphertext: Buffer | null; secret_key_id: string | null; secret_nonce: Buffer | null; secret_tag: Buffer | null; vapid_key_id: string | null;
}
interface Preference { version: string; enabled: boolean; timezone: string; quiet_start: string; quiet_end: string; paused_until: Date | null; selected_at: Date | null; show_remaining: boolean }
interface Schedule {
  id: string; category: Category; enabled: boolean; local_time: string; next_due_at: Date | null; last_admitted_at: Date | null;
  mode: 'once' | 'weekdays' | 'daily'; requested_at: Date | null; once_at: Date | null;
}
interface Job { id: string; installation_id: string; category: Category; local_date: string; binding_generation: string; preference_version: string; scheduled_at: Date; expires_at: Date; status: string; attempts: number; lease_owner: string | null; lease_fence: string; leased_until: Date | null; not_before: Date; admitted_at: Date | null }
interface Context { installation: Installation; preference: Preference | undefined; schedules: Schedule[]; sessionAccount: string | null; actorActive: boolean }

const batchSize = (value: number): number => { if (!Number.isInteger(value) || value < 1 || value > 50) throw new Error('pwa_invalid_batch'); return value; };
async function clock(db: DbClient): Promise<Date> { return (await db.query<{ at: Date }>('SELECT clock_timestamp() AS at')).rows[0]!.at; }
/** Global first; snapshot/current accounts sorted, session, installation, preferences/schedules. */
async function context(db: DbClient, id: string): Promise<Context | null> {
  await lockScanBudget(db);
  const hint = (await db.query<Installation>('SELECT * FROM pwa_installation WHERE id=$1', [id])).rows[0];
  if (!hint) return null;
  const sessionHint = (await db.query<{ account_id: string | null }>('SELECT account_id FROM device_session WHERE id=$1', [hint.device_session_id])).rows[0];
  const ids = [...new Set([hint.account_id, sessionHint?.account_id].filter((v): v is string => !!v))].sort();
  const accounts = (await db.query<{ id: string; status: string }>('SELECT id,status FROM account WHERE id=ANY($1::uuid[]) ORDER BY id FOR NO KEY UPDATE', [ids])).rows;
  const session = (await db.query<{ account_id: string | null }>('SELECT account_id FROM device_session WHERE id=$1 FOR NO KEY UPDATE', [hint.device_session_id])).rows[0];
  const installation = (await db.query<Installation>('SELECT * FROM pwa_installation WHERE id=$1 FOR UPDATE', [id])).rows[0];
  if (!installation || !session) return null;
  const preference = (await db.query<Preference>('SELECT * FROM pwa_preference WHERE installation_id=$1 FOR UPDATE', [id])).rows[0];
  const schedules = (await db.query<Schedule>('SELECT * FROM pwa_schedule WHERE installation_id=$1 ORDER BY category FOR UPDATE', [id])).rows;
  return { installation, preference, schedules, sessionAccount: session.account_id,
    actorActive: installation.account_id === session.account_id && (session.account_id === null || accounts.some(a => a.id === session.account_id && a.status === 'active')) };
}
export function inPwaQuiet(time: string, start: string, end: string): boolean {
  if (start === end) return false;
  return start < end ? time >= start && time < end : time >= start || time < end;
}
function reason(c: Context, s: Schedule | undefined, now: Date, enabled: boolean, scheduled: Date): Reason | null {
  const i = c.installation, p = c.preference;
  if (!enabled) return 'disabled';
  if (!c.actorActive || i.state !== 'active') return 'revoked';
  if ((i.subscription_expires_at !== null && i.subscription_expires_at <= now) || i.last_client_seen_at.getTime() <= now.getTime() - 90 * 86400000) return 'subscription_expired';
  if (!p?.enabled || !p.selected_at || p.selected_at > now || !s?.enabled) return 'stale_preferences';
  if (p.paused_until && p.paused_until > now) return 'paused';
  try {
    const current = pwaWallTime(now, p.timezone);
    if (inPwaQuiet(current.time, p.quiet_start, p.quiet_end)) return 'quiet';
    if (s.mode !== 'daily') {
      // A late worker must not catch up on quiet hours, pauses or weekends.
      if (!s.requested_at || scheduled < s.requested_at) return 'stale_preferences';
      if (s.mode === 'once' && scheduled.getTime() !== s.once_at?.getTime()) return 'stale_preferences';
      if (p.paused_until && p.paused_until > scheduled) return 'paused';
      const due = pwaWallTime(scheduled, p.timezone);
      if (due.time !== s.local_time) return 'stale_preferences';
      if (inPwaQuiet(due.time, p.quiet_start, p.quiet_end)) return 'quiet';
      if (s.mode === 'weekdays' && (!isPwaWeekday(current.date) || !isPwaWeekday(due.date))) return 'expired';
    }
  }
  catch { return 'stale_preferences'; }
  return null;
}
async function skip(db: DbClient, id: string, why: Reason, now: Date): Promise<void> {
  await db.query(`UPDATE pwa_dispatch SET status='skipped',terminal_reason=$2,completed_at=$3,lease_owner=NULL,leased_until=NULL WHERE id=$1 AND status IN ('queued','leased')`, [id, why, now]);
}
/** Read under the same identity locks as admission. Never copy food data into
 * the dispatch or notification. A photo still being processed also counts. */
async function alreadyLogged(db: DbClient, c: Context, s: Schedule, job: Job): Promise<boolean> {
  const owner = c.sessionAccount === null ? 'account_id IS NULL AND device_session_id=$1' : 'account_id=$1';
  const match = await db.query(`SELECT 1 FROM recognition
    WHERE ${owner} AND photo_id IS NOT NULL AND (status='done' OR status='queued')
    AND created_at>=GREATEST($2::timestamptz-interval '90 minutes',$3::timestamptz)
    AND created_at<=statement_timestamp() LIMIT 1`,
  [c.sessionAccount ?? c.installation.device_session_id, job.scheduled_at, s.requested_at]);
  return match.rowCount === 1;
}
async function admissionCap(db: DbClient, c: Context, s: Schedule, job: Job, now: Date): Promise<Reason | null> {
  if (job.admitted_at) return null; // Retry retains its original admission/day/cooldown.
  if (s.last_admitted_at && now.getTime() - s.last_admitted_at.getTime() < 20 * 3600000) return 'cooldown';
  const duplicate = await db.query(`SELECT 1 FROM pwa_dispatch d JOIN pwa_installation i ON i.id=d.installation_id
    WHERE i.device_session_id=$1 AND d.installation_id<>$2 AND d.category=$3 AND d.local_date=$4 LIMIT 1`,
    [c.installation.device_session_id, job.installation_id, job.category, job.local_date]);
  if (duplicate.rowCount) return 'cooldown';
  // Replacement cookie rows share the browser/session admission history. An
  // active-row index alone cannot prevent an already-admitted→replacement bypass.
  const previous = (await db.query<{ at: Date | null }>(`SELECT max(d.admitted_at) AS at FROM pwa_dispatch d
    JOIN pwa_installation i ON i.id=d.installation_id WHERE i.device_session_id=$1 AND i.id<>$2 AND d.category=$3`, [c.installation.device_session_id, c.installation.id, job.category])).rows[0]?.at;
  if (previous && now.getTime() - previous.getTime() < 20 * 3600000) return 'cooldown';
  const count = (await db.query<{ count: string }>(`SELECT count(*) FROM pwa_dispatch d JOIN pwa_installation i ON i.id=d.installation_id
    WHERE i.device_session_id=$1 AND d.admitted_at IS NOT NULL
    AND d.admitted_at>=date_trunc('day',$2::timestamptz AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
    AND d.admitted_at<(date_trunc('day',$2::timestamptz AT TIME ZONE 'UTC')+interval '1 day') AT TIME ZONE 'UTC'`, [c.installation.device_session_id, now])).rows[0]!;
  return Number(count.count) >= 2 ? 'daily_cap' : null;
}
/** A known zero means no Pro access and no free scans. Unknown or paid returns null.
 * Read-only and separate from permission to display the number on a lock screen. */
async function remainingSnapshot(db: DbClient, c: Context, now: Date): Promise<number | null> {
  const row = (await db.query<{ session_budget: string | null; account_budget: string | null; id: string | null; used: number | null; historical_coverage_complete: boolean | null; paid: boolean }>(`SELECT ds.free_trial_budget_id AS session_budget,a.free_trial_budget_id AS account_budget,
    b.id,b.used,b.historical_coverage_complete,
    EXISTS(SELECT 1 FROM subscription sub WHERE sub.account_id=ds.account_id AND sub.status IN ('active','canceled') AND sub.current_period_end>$2) AS paid
    FROM device_session ds LEFT JOIN account a ON a.id=ds.account_id
    LEFT JOIN free_trial_budget b ON b.id=CASE WHEN ds.account_id IS NULL THEN ds.free_trial_budget_id ELSE a.free_trial_budget_id END
    WHERE ds.id=$1`, [c.installation.device_session_id, now])).rows[0];
  if (!row || row.paid || !row.id || !row.session_budget || (c.sessionAccount !== null && row.account_budget !== row.session_budget)
    || !Number.isSafeInteger(row.used) || row.used === null || row.used < 0 || typeof row.historical_coverage_complete !== 'boolean') return null;
  const value = trialView({ id: row.id, used: row.used, historical_coverage_complete: row.historical_coverage_complete }).remaining;
  return Number.isInteger(value) && value !== null && value >= 0 && value <= 10 ? value : null;
}
function matching(job: Job, claim: PwaDispatchClaim): boolean {
  return job.id === claim.dispatchId && job.installation_id === claim.installationId && job.lease_owner === claim.leaseOwner && job.lease_fence === claim.leaseFence;
}

export function createPwaDispatchRepository(pool: DbPool, eligible?: PwaEligibility): PwaDispatchRepository<PwaSealedSecret> {
  return {
    async enqueueDue(enabled, batch = 50) {
      batchSize(batch); if (!enabled) return 0;
      const hints = (await pool.query<{ id: string; installation_id: string; category: Category }>('SELECT id,installation_id,category FROM pwa_schedule WHERE enabled AND next_due_at<=clock_timestamp() ORDER BY next_due_at,id LIMIT $1', [batch])).rows;
      let scheduled = 0;
      for (const hint of hints) {
        const inserted = await withTransaction(pool, async db => {
          const c = await context(db, hint.installation_id); if (!c) return false;
          const s = c.schedules.find(row => row.id === hint.id), now = await clock(db);
          if (!s?.enabled || !s.next_due_at || s.next_due_at > now || !c.preference) return false;
          let why = reason(c, s, now, enabled, s.next_due_at), date: string;
          try { date = pwaWallTime(s.next_due_at, c.preference.timezone).date; }
          catch { await db.query('UPDATE pwa_schedule SET enabled=false,next_due_at=NULL WHERE id=$1', [s.id]); return false; }
          if (s.next_due_at.getTime() + 900000 <= now.getTime()) why = 'expired';
          const out = await db.query(`INSERT INTO pwa_dispatch(installation_id,category,local_date,binding_generation,preference_version,scheduled_at,expires_at,not_before,status,terminal_reason,completed_at)
            VALUES($1,$2,$3,$4,$5,$6,$7,$6,$8,$9,$10) ON CONFLICT(installation_id,category,local_date) DO NOTHING RETURNING id`,
          [c.installation.id, s.category, date, c.installation.generation, c.preference.version, s.next_due_at, new Date(s.next_due_at.getTime() + 900000), why ? 'skipped' : 'queued', why, why ? now : null]);
          // A one-shot is consumed atomically with enqueue, including quiet skips.
          // Leave its authority in place only for the existing dispatch and retries.
          const next = s.mode === 'once' ? null : nextPwaOccurrence(now, c.preference.timezone, s.local_time, s.mode);
          await db.query('UPDATE pwa_schedule SET next_due_at=$2 WHERE id=$1', [s.id, next]);
          return (out.rowCount ?? 0) > 0;
        });
        if (inserted) scheduled += 1;
      }
      return scheduled;
    },
    async claim(enabled, owner, batch = 50) {
      batchSize(batch);
      const hints = (await pool.query<{ id: string; installation_id: string }>(`SELECT id,installation_id FROM pwa_dispatch WHERE status IN ('queued','leased')
        AND not_before<=clock_timestamp() AND (status='queued' OR leased_until<=clock_timestamp()) ORDER BY not_before,id LIMIT $1`, [batch])).rows;
      const claims: PwaDispatchClaim[] = [];
      for (const hint of hints) {
        const claim = await withTransaction(pool, async db => {
          const c = await context(db, hint.installation_id); if (!c) return null;
          const job = (await db.query<Job>('SELECT * FROM pwa_dispatch WHERE id=$1 FOR UPDATE', [hint.id])).rows[0], now = await clock(db);
          if (!job || !['queued','leased'].includes(job.status) || job.not_before > now || (job.status === 'leased' && job.leased_until && job.leased_until > now)) return null;
          const s = c.schedules.find(row => row.category === job.category);
          let why = reason(c, s, now, enabled, job.scheduled_at);
          if (job.expires_at <= now) why = 'expired';
          if (job.binding_generation !== c.installation.generation || job.preference_version !== c.preference?.version) why = 'stale_preferences';
          if (job.attempts >= 3) why = 'retry_exhausted';
          if (!why && s) why = await admissionCap(db, c, s, job, now);
          if (why) { await skip(db, job.id, why, now); return null; }
          const row = (await db.query<{ lease_fence: string }>(`UPDATE pwa_dispatch SET status='leased',lease_owner=$2,lease_fence=lease_fence+1,leased_until=$3
            WHERE id=$1 RETURNING lease_fence`, [job.id, owner, new Date(now.getTime() + 30000)])).rows[0]!;
          return { dispatchId: job.id, installationId: c.installation.id, leaseOwner: owner, leaseFence: row.lease_fence };
        });
        if (claim) claims.push(claim);
      }
      return claims;
    },
    async admit(claim, enabled, vapidKeyId): Promise<PwaSendAdmission<PwaSealedSecret> | null> {
      return withTransaction(pool, async db => {
        const c = await context(db, claim.installationId); if (!c) return null;
        const job = (await db.query<Job>('SELECT * FROM pwa_dispatch WHERE id=$1 FOR UPDATE', [claim.dispatchId])).rows[0], now = await clock(db);
        if (!job || !matching(job, claim) || job.status !== 'leased') return null;
        const s = c.schedules.find(row => row.category === job.category), i = c.installation;
        let why = reason(c, s, now, enabled, job.scheduled_at);
        if (job.binding_generation !== i.generation || job.preference_version !== c.preference?.version || i.vapid_key_id !== vapidKeyId) why = 'stale_preferences';
        if (!job.leased_until || job.leased_until <= now || job.expires_at <= now) why = 'expired';
        if (job.attempts >= 3) why = 'retry_exhausted';
        if (!why && !await eligibleForPush(db, c.sessionAccount, eligible)) why = 'disabled';
        if (!why && s) why = await admissionCap(db, c, s, job, now);
        // Check at the last authorization point, including provider retries.
        if (!why && s && s.mode !== 'daily' && await alreadyLogged(db, c, s, job)) why = 'already_logged';
        if (why) { await skip(db, job.id, why, now); return null; }
        if (!i.endpoint_digest || !i.secret_ciphertext || !i.secret_key_id || !i.secret_nonce || !i.secret_tag || !i.vapid_key_id) { await skip(db, job.id, 'revoked', now); return null; }
        const payload: PwaPushPayload = { v: 1, event_id: job.id, expires_at: job.expires_at.toISOString(), category: job.category };
        const smart = s?.mode === 'once' || s?.mode === 'weekdays';
        const disclose = c.preference?.show_remaining === true;
        const remaining = smart || disclose ? await remainingSnapshot(db, c, now) : null;
        if (smart && remaining === 0) { await skip(db, job.id, 'disabled', now); return null; }
        const snapshot: PwaPushPayload = disclose && remaining !== null ? { ...payload, free_remaining: remaining } : payload;
        if (Buffer.byteLength(JSON.stringify(snapshot), 'utf8') > 512) throw new Error('pwa_payload_invalid');
        if (!job.admitted_at) await db.query('UPDATE pwa_schedule SET last_admitted_at=$3 WHERE installation_id=$1 AND category=$2', [i.id, job.category, now]);
        await db.query(`UPDATE pwa_dispatch SET status='sending',attempts=attempts+1,admitted_at=coalesce(admitted_at,$2),payload_snapshot=$3,payload_snapshot_at=$2,
          leased_until=$4 WHERE id=$1`, [job.id, now, JSON.stringify(snapshot), new Date(now.getTime() + 30000)]);
        return { claim: { ...claim }, generation: Number(i.generation), secret: { endpointDigest: i.endpoint_digest, ciphertext: Buffer.from(i.secret_ciphertext), keyId: i.secret_key_id,
          nonce: Buffer.from(i.secret_nonce), tag: Buffer.from(i.secret_tag), vapidKeyId: i.vapid_key_id }, payload: snapshot, payloadSnapshotAt: now.toISOString(), expiresAt: job.expires_at.toISOString() };
      });
    },
    async complete(claim, outcome: PwaDispatchOutcome) {
      return withTransaction(pool, async db => {
        const c = await context(db, claim.installationId); if (!c) return false;
        const job = (await db.query<Job>('SELECT * FROM pwa_dispatch WHERE id=$1 FOR UPDATE', [claim.dispatchId])).rows[0], now = await clock(db);
        if (!job || !matching(job, claim) || job.status !== 'sending' || job.binding_generation !== c.installation.generation) return false;
        if (outcome.kind === 'retry') {
          const requested = outcome.retryAfterMs;
          const delay = requested !== undefined && Number.isFinite(requested) && requested >= 0 ? Math.max(60000, requested) : job.attempts <= 1 ? 60000 : 180000;
          const next = new Date(now.getTime() + delay);
          if (job.attempts >= 3 || next >= job.expires_at) {
            await db.query(`UPDATE pwa_dispatch SET status='failed',terminal_reason='retry_exhausted',completed_at=$2,lease_owner=NULL,leased_until=NULL WHERE id=$1`, [job.id, now]); return true;
          }
          await db.query(`UPDATE pwa_dispatch SET status='queued',not_before=$2,lease_owner=NULL,leased_until=NULL WHERE id=$1`, [job.id, next]); return true;
        }
        const status = outcome.kind === 'accepted' ? 'accepted' : outcome.kind === 'unknown' ? 'delivery_unknown' : 'failed';
        const terminal = outcome.kind === 'accepted' ? null : outcome.kind === 'unknown' ? 'network_unknown' : outcome.kind;
        await db.query('UPDATE pwa_dispatch SET status=$2,terminal_reason=$3,completed_at=$4,lease_owner=NULL,leased_until=NULL WHERE id=$1', [job.id, status, terminal, now]);
        if (outcome.kind === 'provider_gone' || outcome.kind === 'provider_auth') await revokePwaInstallations(db, [c.installation.id], outcome.kind);
        return true;
      });
    },
  };
}
