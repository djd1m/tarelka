import { createHash, randomBytes } from 'node:crypto';
import type { PwaCategory, PwaCurrentState, PwaInstallationMetadata, PwaMealChoice, PwaOptInInput, PwaPreferenceInput, PwaPreferences } from '@n4/shared';
import { lockScanBudget } from '../free-trial.js';
import { lockIdentityParticipants } from '../identity-participants.js';
import { withTransaction, type DbClient, type DbPool } from '../pool.js';
import { readPushDiagnostics } from './diagnostics.js';
import { eligibleForPush } from './audience.js';
import { nextPwaOccurrence, pwaWallTime } from './time.js';
import { PwaStateError, type PwaMutation, type PwaProof, type PwaRepository, type PwaRepositoryOptions } from './types.js';

interface Actor { id: string; account_id: string | null }
interface Installation {
  id: string; device_session_id: string; account_id: string | null; generation: string;
  state: 'unbound' | 'active' | 'revoked'; last_client_seen_at: Date; subscription_expires_at: Date | null;
}
function number(value: string): number {
  const parsed = Number(value); if (!Number.isSafeInteger(parsed) || parsed < 1) throw new PwaStateError(503, 'pwa_state_unavailable'); return parsed;
}
/** Global gate FIRST; account mode permits financial notification FK KEY SHARE. */
async function actor(db: DbClient, sessionHash: string, installHash?: string): Promise<Actor> {
  await lockScanBudget(db);
  const participants = await lockIdentityParticipants(db, { sessionHashes: [sessionHash], installationHashes: installHash ? [installHash] : [] });
  const hint = participants.sessions.find(s => s.cookie_token_hash === sessionHash);
  if (!hint) throw new PwaStateError(401, 'unauthorized');
  if (hint.account_id) {
    const account = (await db.query<{ status: string }>('SELECT status FROM account WHERE id=$1 FOR NO KEY UPDATE', [hint.account_id])).rows[0];
    if (!account || account.status !== 'active') throw new PwaStateError(409, 'pwa_identity_conflict');
  }
  const current = (await db.query<Actor>('SELECT id,account_id FROM device_session WHERE id=$1 AND cookie_token_hash=$2 FOR NO KEY UPDATE', [hint.id, sessionHash])).rows[0];
  if (!current || current.account_id !== hint.account_id) throw new PwaStateError(409, 'pwa_identity_conflict');
  return current;
}
async function clock(db: DbClient): Promise<Date> { return (await db.query<{ at: Date }>('SELECT clock_timestamp() AS at')).rows[0]!.at; }
async function installation(db: DbClient, proof: PwaProof, owner: Actor): Promise<Installation> {
  if (!proof.installHash) throw new PwaStateError(404, 'pwa_not_found');
  await db.query('SELECT id FROM pwa_installation WHERE device_session_id=$1 OR install_token_hash=$2 ORDER BY id FOR UPDATE', [owner.id, proof.installHash]);
  const row = (await db.query<Installation>('SELECT * FROM pwa_installation WHERE install_token_hash=$1 AND device_session_id=$2 FOR UPDATE', [proof.installHash, owner.id])).rows[0];
  if (!row) throw new PwaStateError(404, 'pwa_not_found');
  if (row.state === 'active' && row.account_id !== owner.account_id) throw new PwaStateError(409, 'pwa_identity_conflict');
  const now = await clock(db);
  if (row.state === 'active' && ((row.subscription_expires_at !== null && row.subscription_expires_at.getTime() <= now.getTime()) || row.last_client_seen_at.getTime() <= now.getTime() - 90 * 86400000)) {
    await revokePwaInstallations(db, [row.id], 'subscription_expired');
    row.state = 'revoked'; row.generation = String(number(row.generation) + 1);
  }
  await db.query('UPDATE pwa_installation SET last_client_seen_at=$2 WHERE id=$1', [row.id, now]);
  return row;
}
async function metadata(db: DbClient, i: Installation): Promise<PwaInstallationMetadata> {
  const pref = (await db.query<{ version: string }>('SELECT version FROM pwa_preference WHERE installation_id=$1', [i.id])).rows[0];
  return { generation: number(i.generation), state: i.state, preference_version: pref ? number(pref.version) : 0 };
}
interface MealRow {
  category: PwaCategory;
  mode: 'daily' | 'weekdays' | 'once';
  enabled: boolean;
  local_time: string;
  once_at: Date | null;
}
function readMeal(row: MealRow): PwaMealChoice {
  const base = { enabled: row.enabled, time: row.local_time };
  if (row.mode === 'weekdays') return { ...base, mode: 'weekdays' };
  if (row.mode === 'once' && row.enabled && row.once_at) return { ...base, mode: 'once', once_at: row.once_at.toISOString() };
  return base;
}
async function state(db: DbClient, i: Installation): Promise<PwaCurrentState> {
  const meta = await metadata(db, i);
  if (i.state !== 'active') return { ...meta, preferences: null, subscription_active: false, prompt_category: null };
  const pref = (await db.query<{ timezone: string; quiet_start: string; quiet_end: string; paused_until: Date | null; show_remaining: boolean }>('SELECT * FROM pwa_preference WHERE installation_id=$1', [i.id])).rows[0];
  if (!pref) throw new PwaStateError(503, 'pwa_state_unavailable');
  // Keep the worker's once row intact until admission, but never offer an elapsed
  // deadline as a live recurring choice when the user edits another preference.
  const schedules = (await db.query<MealRow>(`SELECT category,mode,local_time,once_at,
    enabled AND (mode<>'once' OR (next_due_at IS NOT NULL AND once_at>statement_timestamp())) AS enabled
    FROM pwa_schedule WHERE installation_id=$1 ORDER BY category`, [i.id])).rows;
  const lunch = schedules.find(s => s.category === 'lunch'), dinner = schedules.find(s => s.category === 'dinner');
  if (!lunch || !dinner) throw new PwaStateError(503, 'pwa_state_unavailable');
  // Only a recent long-horizon one-shot may invite the user to opt into weekdays.
  // An immediate cooking timer and a previous generation/version are ineligible.
  const prompt = (await db.query<{ category: PwaCategory; repeat: boolean }>(`SELECT d.category,
    (s.mode='once' AND d.scheduled_at=s.once_at AND s.once_at>=s.requested_at+interval '20 hours') AS repeat
    FROM pwa_dispatch d JOIN pwa_schedule s USING (installation_id,category)
    WHERE d.installation_id=$1 AND d.binding_generation=$2 AND d.preference_version=$3
    AND d.admitted_at>=statement_timestamp()-interval '15 minutes'
    AND d.expires_at>statement_timestamp() AND d.status IN ('sending','accepted','delivery_unknown')
    ORDER BY d.admitted_at DESC,d.id DESC LIMIT 1`, [i.id, i.generation, meta.preference_version])).rows[0];
  return {
    ...meta, subscription_active: true, prompt_category: prompt?.category ?? null,
    ...(prompt?.repeat ? { repeat_eligible: true as const } : {}),
    preferences: {
      timezone: pref.timezone, lunch: readMeal(lunch), dinner: readMeal(dinner),
      quiet: { start: pref.quiet_start, end: pref.quiet_end },
      paused_until: pref.paused_until?.toISOString() ?? null, show_remaining: pref.show_remaining,
    },
  };
}
type Route = 'bootstrap' | 'opt-in' | 'preferences' | 'subscription';
async function replay<T>(db: DbClient, i: Installation, owner: Actor, proof: PwaMutation, method: string, route: Route): Promise<{ status: 200 | 201; data: T } | null> {
  const now = await clock(db);
  await db.query('DELETE FROM pwa_mutation_receipt WHERE installation_id=$1 AND expires_at<=$2', [i.id, now]);
  const receipt = (await db.query<{ request_hash: string; binding_generation: string; status_code: 200 | 201; response_snapshot: T }>(`SELECT * FROM pwa_mutation_receipt WHERE installation_id=$1 AND device_session_id=$2 AND method=$3 AND route=$4 AND idempotency_key=$5`, [i.id, owner.id, method, route, proof.key])).rows[0];
  if (receipt) {
    if (receipt.request_hash !== proof.requestHash || receipt.binding_generation !== i.generation) throw new PwaStateError(409, 'pwa_idempotency_conflict');
    return { status: receipt.status_code, data: receipt.response_snapshot };
  }
  const count = (await db.query<{ count: string }>('SELECT count(*) FROM pwa_mutation_receipt WHERE installation_id=$1 AND created_at>$2::timestamptz-interval \'24 hours\'', [i.id, now])).rows[0]!;
  if (Number(count.count) >= 100) throw new PwaStateError(429, 'pwa_receipt_limit');
  return null;
}
async function save(db: DbClient, i: Installation, owner: Actor, proof: PwaMutation, method: string, route: Route, status: 200 | 201, data: unknown): Promise<void> {
  await db.query(`INSERT INTO pwa_mutation_receipt (installation_id,device_session_id,binding_generation,method,route,idempotency_key,request_hash,status_code,response_snapshot,expires_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,clock_timestamp()+interval '24 hours')`, [i.id, owner.id, i.generation, method, route, proof.key, proof.requestHash, status, JSON.stringify(data)]);
}
function generation(i: Installation, expected: number): void { if (number(i.generation) !== expected) throw new PwaStateError(409, 'pwa_generation_conflict'); }
async function oneTimeDeadline(db: DbClient, i: Installation, now: Date, zone: string, category: PwaCategory, choice: PwaMealChoice): Promise<Date> {
  const at = new Date(choice.once_at ?? '');
  if (!choice.enabled || !Number.isFinite(at.getTime()) || at <= now || at.getTime() > now.getTime() + 36 * 3600000) {
    throw new PwaStateError(422, 'pwa_invalid_body');
  }
  const wall = pwaWallTime(at, zone);
  if (wall.time !== choice.time) throw new PwaStateError(422, 'pwa_invalid_body');
  // Reject a timer that the per-session date or cooldown guard would silently
  // discard. This includes earlier bindings on the same browser session.
  const conflict = await db.query(`SELECT 1 FROM pwa_dispatch d JOIN pwa_installation i ON i.id=d.installation_id
    WHERE i.device_session_id=$1 AND d.category=$2
    AND (d.local_date=$3::date OR d.admitted_at>$4::timestamptz-interval '20 hours') LIMIT 1`,
  [i.device_session_id, category, wall.date, at]);
  if (conflict.rowCount) throw new PwaStateError(409, 'pwa_reminder_limit');
  return at;
}
async function writePreferences(db: DbClient, i: Installation, p: PwaPreferences): Promise<void> {
  const now = await clock(db);
  if (p.paused_until && (Date.parse(p.paused_until) <= now.getTime() || Date.parse(p.paused_until) > now.getTime() + 90 * 86400000)) throw new PwaStateError(422, 'pwa_invalid_body');
  await db.query(`INSERT INTO pwa_preference (installation_id,enabled,timezone,quiet_start,quiet_end,paused_until,show_remaining,selected_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(installation_id) DO UPDATE SET version=pwa_preference.version+1,
    enabled=excluded.enabled,timezone=excluded.timezone,quiet_start=excluded.quiet_start,quiet_end=excluded.quiet_end,paused_until=excluded.paused_until,show_remaining=excluded.show_remaining,selected_at=excluded.selected_at`,
  [i.id, p.lunch.enabled || p.dinner.enabled, p.timezone, p.quiet.start, p.quiet.end, p.paused_until, p.show_remaining, now]);
  for (const category of ['dinner', 'lunch'] as const) {
    const choice = p[category], mode = choice.mode ?? 'daily';
    const due = mode === 'once' ? await oneTimeDeadline(db, i, now, p.timezone, category, choice)
      : choice.enabled ? nextPwaOccurrence(now, p.timezone, choice.time, mode) : null;
    await db.query(`INSERT INTO pwa_schedule AS s
      (installation_id,category,enabled,local_time,next_due_at,mode,once_at,requested_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT(installation_id,category) DO UPDATE SET enabled=excluded.enabled,local_time=excluded.local_time,
        next_due_at=excluded.next_due_at,mode=excluded.mode,once_at=excluded.once_at,
        requested_at=CASE WHEN s.enabled AND excluded.enabled AND s.mode=excluded.mode AND s.local_time=excluded.local_time
          AND s.once_at IS NOT DISTINCT FROM excluded.once_at THEN COALESCE(s.requested_at,excluded.requested_at)
          ELSE excluded.requested_at END`,
    [i.id, category, choice.enabled, choice.time, due, mode, mode === 'once' ? due : null, choice.enabled && mode !== 'daily' ? now : null]);
  }
  await db.query(`UPDATE pwa_dispatch SET status='skipped',terminal_reason='stale_preferences',completed_at=$2,lease_owner=NULL,leased_until=NULL WHERE installation_id=$1 AND status IN ('queued','leased')`, [i.id, now]);
}
/** Constructor does not read env, open a second pool, allocate a trial budget or send. */
export function createPwaRepository(pool: DbPool, options: PwaRepositoryOptions): PwaRepository {
  return {
    async bootstrap(proof) {
      return withTransaction(pool, async db => {
        const owner = await actor(db, proof.sessionHash, proof.installHash);
        if (proof.installHash) {
          const known = (await db.query<{ id: string; device_session_id: string; state: string }>('SELECT id,device_session_id,state FROM pwa_installation WHERE install_token_hash=$1', [proof.installHash])).rows[0];
          if (known?.device_session_id === owner.id) {
            const i = await installation(db, proof, owner), old = await replay<PwaInstallationMetadata>(db, i, owner, proof, 'POST', 'bootstrap');
            if (old) return old;
            const data = await metadata(db, i); await save(db, i, owner, proof, 'POST', 'bootstrap', 200, data); return { status: 200, data };
          }
          // A surviving opaque cookie can retire exactly its old binding and
          // bootstrap a fresh unbound proof. It never adopts old identity/state.
          if (known && known.state !== 'revoked') await revokePwaInstallations(db, [known.id], 'revoked');
        }
        const count = (await db.query<{ count: string }>(`SELECT count(*) FROM pwa_installation WHERE device_session_id=$1 AND state='unbound' AND created_at>clock_timestamp()-interval '24 hours'`, [owner.id])).rows[0]!;
        if (Number(count.count) >= 4) throw new PwaStateError(429, 'pwa_bootstrap_limit');
        const issuedToken = randomBytes(32).toString('base64url'), hash = createHash('sha256').update(issuedToken).digest('hex');
        const i = (await db.query<Installation>(`INSERT INTO pwa_installation (install_token_hash,device_session_id,account_id,purge_after)
          VALUES ($1,$2,$3,clock_timestamp()+interval '24 hours') RETURNING *`, [hash, owner.id, owner.account_id])).rows[0]!;
        return { status: 201, data: { generation: number(i.generation), state: i.state, preference_version: 0 }, issuedToken };
      });
    },
    diagnostics(proof) { return readPushDiagnostics(pool, proof, options.diagnosticsEligible); },
    async current(proof) { return withTransaction(pool, async db => { const owner = await actor(db, proof.sessionHash, proof.installHash); return state(db, await installation(db, proof, owner)); }); },
    async optIn(proof, input: PwaOptInInput) {
      try {
        return await withTransaction(pool, async db => {
          const owner = await actor(db, proof.sessionHash, proof.installHash), i = await installation(db, proof, owner);
          if (!await eligibleForPush(db, owner.account_id, options.eligible)) throw new PwaStateError(503, 'pwa_push_unavailable');
          const old = await replay<PwaCurrentState>(db, i, owner, proof, 'PUT', 'opt-in'); if (old) return old.data;
          generation(i, input.expected_generation);
          const replaced = (await db.query<{ id: string }>(`SELECT id FROM pwa_installation WHERE device_session_id=$1 AND id<>$2 AND state='active' ORDER BY id`, [owner.id, i.id])).rows.map(row => row.id);
          await revokePwaInstallations(db, replaced, 'revoked');
          if (i.state !== 'unbound') {
            if (i.state === 'revoked' && !input.confirm_rebind) throw new PwaStateError(409, 'pwa_rebind_required');
            await revokePwaInstallations(db, [i.id], 'revoked'); i.generation = String(number(i.generation) + 1);
          }
          const now = await clock(db), expiry = input.subscription.expirationTime;
          if (expiry !== null && (expiry <= now.getTime() || expiry > now.getTime() + 90 * 86400000)) throw new PwaStateError(422, 'pwa_invalid_body');
          const sealed = options.sealSecret(input.subscription, i.id, number(i.generation));
          await db.query(`UPDATE pwa_installation SET account_id=$2,state='active',endpoint_digest=$3,secret_ciphertext=$4,secret_key_id=$5,secret_nonce=$6,secret_tag=$7,vapid_key_id=$8,
            subscription_expires_at=$9,revoked_at=NULL,purge_after=NULL,last_client_seen_at=$10 WHERE id=$1`,
          [i.id, owner.account_id, sealed.endpointDigest, sealed.ciphertext, sealed.keyId, sealed.nonce, sealed.tag, sealed.vapidKeyId, expiry === null ? null : new Date(expiry), now]);
          i.state = 'active'; i.account_id = owner.account_id; await writePreferences(db, i, input.preferences);
          const data = await state(db, i); await save(db, i, owner, proof, 'PUT', 'opt-in', 200, data); return data;
        });
      } catch (error) {
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') throw new PwaStateError(409, 'pwa_subscription_conflict');
        throw error;
      }
    },
    async preferences(proof, input: PwaPreferenceInput) {
      return withTransaction(pool, async db => {
        const owner = await actor(db, proof.sessionHash, proof.installHash), i = await installation(db, proof, owner);
        if (!await eligibleForPush(db, owner.account_id, options.eligible)) throw new PwaStateError(503, 'pwa_push_unavailable');
        const old = await replay<PwaCurrentState>(db, i, owner, proof, 'PUT', 'preferences'); if (old) return old.data;
        generation(i, input.expected_generation);
        if (i.state !== 'active') throw new PwaStateError(409, 'pwa_no_active_subscription');
        const meta = await metadata(db, i); if (meta.preference_version !== input.expected_version) throw new PwaStateError(409, 'pwa_version_conflict');
        await writePreferences(db, i, input.preferences);
        const data = await state(db, i); await save(db, i, owner, proof, 'PUT', 'preferences', 200, data); return data;
      });
    },
    async disable(proof, expectedGeneration) {
      return withTransaction(pool, async db => {
        const owner = await actor(db, proof.sessionHash, proof.installHash), i = await installation(db, proof, owner);
        const old = await replay<{ enabled: false; generation: number }>(db, i, owner, proof, 'DELETE', 'subscription'); if (old) return old.data;
        generation(i, expectedGeneration); await revokePwaInstallations(db, [i.id], 'revoked'); i.generation = String(number(i.generation) + 1);
        const data = { enabled: false as const, generation: number(i.generation) }; await save(db, i, owner, proof, 'DELETE', 'subscription', 200, data); return data;
      });
    },
  };
}

/** Caller holds global→resolved accounts→sessions. Sorted installation rows are acquired here. */
export async function revokePwaInstallations(db: DbClient, ids: readonly string[], reason: 'revoked' | 'subscription_expired' | 'provider_gone' | 'provider_auth' | 'erased' = 'revoked'): Promise<number> {
  if (ids.length === 0) return 0;
  const locked = await db.query<{ id: string }>('SELECT id FROM pwa_installation WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE', [ids]);
  const selected = locked.rows.map(r => r.id); if (!selected.length) return 0;
  await db.query(`UPDATE pwa_installation SET generation=generation+1,state='revoked',endpoint_digest=NULL,secret_ciphertext=NULL,secret_key_id=NULL,secret_nonce=NULL,secret_tag=NULL,
    subscription_expires_at=NULL,vapid_key_id=NULL,revoked_at=clock_timestamp(),purge_after=clock_timestamp()+interval '30 days' WHERE id=ANY($1::uuid[])`, [selected]);
  await db.query(`UPDATE pwa_preference SET enabled=false,show_remaining=false WHERE installation_id=ANY($1::uuid[])`, [selected]);
  await db.query(`UPDATE pwa_schedule SET enabled=false,next_due_at=NULL WHERE installation_id=ANY($1::uuid[])`, [selected]);
  await db.query(`UPDATE pwa_dispatch SET status='skipped',terminal_reason=$2,completed_at=clock_timestamp(),lease_owner=NULL,leased_until=NULL
    WHERE installation_id=ANY($1::uuid[]) AND status IN ('queued','leased')`, [selected, reason]);
  await db.query('DELETE FROM pwa_mutation_receipt WHERE installation_id=ANY($1::uuid[])', [selected]);
  return selected.length;
}
export async function revokePwaForIdentity(db: DbClient, scope: { readonly sessionIds?: readonly string[]; readonly accountIds?: readonly string[]; readonly reason?: 'revoked' | 'erased' }): Promise<number> {
  const ids = (await db.query<{ id: string }>(`SELECT id FROM pwa_installation
    WHERE device_session_id=ANY($1::uuid[]) OR account_id=ANY($2::uuid[])
      OR device_session_id IN (SELECT id FROM device_session WHERE account_id=ANY($2::uuid[]))
    ORDER BY id`, [scope.sessionIds ?? [], scope.accountIds ?? []])).rows.map(r => r.id);
  return revokePwaInstallations(db, ids, scope.reason);
}
/** Erasure caller invokes repeatedly inside its finalization transaction until zero. */
export async function erasePwaForAccount(db: DbClient, accountId: string, batch = 100): Promise<number> {
  if (!Number.isInteger(batch) || batch < 1 || batch > 100) throw new Error('pwa_invalid_batch');
  const result = await db.query(`DELETE FROM pwa_installation WHERE id IN (SELECT id FROM pwa_installation WHERE account_id=$1
    OR device_session_id IN (SELECT id FROM device_session WHERE account_id=$1) ORDER BY id LIMIT $2) RETURNING id`, [accountId, batch]);
  return result.rowCount ?? 0;
}

/** A bounded maintenance pass; each installation follows the same global/account/session order. */
export async function cleanupPwaState(pool: DbPool, batch = 100): Promise<{ revoked: number; purged: number; receipts: number; dispatch: number }> {
  if (!Number.isInteger(batch) || batch < 1 || batch > 100) throw new Error('pwa_invalid_batch');
  const hints = (await pool.query<{ id: string }>(`SELECT id FROM pwa_installation WHERE
    (state='active' AND (subscription_expires_at<=clock_timestamp() OR last_client_seen_at<=clock_timestamp()-interval '90 days'))
    OR (state IN ('unbound','revoked') AND purge_after<=clock_timestamp()) ORDER BY id LIMIT $1`, [batch])).rows;
  let revoked = 0, purged = 0;
  for (const hint of hints) {
    const outcome = await withTransaction(pool, async db => {
      await lockScanBudget(db);
      const owner = (await db.query<Actor & { device_session_id: string }>('SELECT device_session_id,account_id FROM pwa_installation WHERE id=$1', [hint.id])).rows[0];
      if (!owner) return null;
      // Snapshot and live account may differ after a legitimate revoke; lock both in sorted order.
      const live = (await db.query<Actor>('SELECT id,account_id FROM device_session WHERE id=$1', [owner.device_session_id])).rows[0];
      const accounts = [owner.account_id, live?.account_id].filter((v): v is string => !!v);
      await db.query('SELECT id FROM account WHERE id=ANY($1::uuid[]) ORDER BY id FOR NO KEY UPDATE', [[...new Set(accounts)]]);
      await db.query('SELECT id FROM device_session WHERE id=$1 FOR NO KEY UPDATE', [owner.device_session_id]);
      const i = (await db.query<Installation & { purge_after: Date | null }>('SELECT * FROM pwa_installation WHERE id=$1 FOR UPDATE', [hint.id])).rows[0];
      if (!i) return null;
      const now = await clock(db);
      if (i.state === 'active' && ((i.subscription_expires_at !== null && i.subscription_expires_at <= now) || i.last_client_seen_at.getTime() <= now.getTime() - 90 * 86400000)) {
        await revokePwaInstallations(db, [i.id], 'subscription_expired'); return 'revoked';
      }
      if (i.state !== 'active' && i.purge_after !== null && i.purge_after <= now) { await db.query('DELETE FROM pwa_installation WHERE id=$1', [i.id]); return 'purged'; }
      return null;
    });
    if (outcome === 'revoked') revoked += 1; if (outcome === 'purged') purged += 1;
  }
  const counts = await withTransaction(pool, async db => {
    await lockScanBudget(db);
    const receipts = await db.query('DELETE FROM pwa_mutation_receipt WHERE id IN (SELECT id FROM pwa_mutation_receipt WHERE expires_at<=clock_timestamp() ORDER BY id LIMIT $1)', [batch]);
    await db.query(`UPDATE pwa_dispatch SET status='delivery_unknown',terminal_reason='network_unknown',completed_at=clock_timestamp()
      WHERE id IN (SELECT id FROM pwa_dispatch WHERE status='sending' AND leased_until<=clock_timestamp() ORDER BY id LIMIT $1)`, [batch]);
    await db.query(`UPDATE pwa_dispatch SET status='skipped',terminal_reason='expired',completed_at=clock_timestamp(),lease_owner=NULL,leased_until=NULL
      WHERE id IN (SELECT id FROM pwa_dispatch WHERE status IN ('queued','leased') AND expires_at<=clock_timestamp() ORDER BY id LIMIT $1)`, [batch]);
    const dispatch = await db.query(`DELETE FROM pwa_dispatch WHERE id IN (SELECT id FROM pwa_dispatch WHERE status IN ('accepted','skipped','failed','delivery_unknown')
      AND completed_at<=clock_timestamp()-interval '30 days' ORDER BY id LIMIT $1)`, [batch]);
    return { receipts: receipts.rowCount ?? 0, dispatch: dispatch.rowCount ?? 0 };
  });
  return { revoked, purged, ...counts };
}
