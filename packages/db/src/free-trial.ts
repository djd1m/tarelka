import type { DbClient } from './pool.js';
export const FREE_TRIAL_LIMIT = 10;
/** FIRST lock in every transaction that can charge, merge or detach a budget. */
export async function lockScanBudget(db: DbClient): Promise<void> { await db.query('SELECT pg_advisory_xact_lock(740017,1)'); }
export interface TrialBudget { id: string; used: number; historical_coverage_complete: boolean }
async function createBudget(db: DbClient): Promise<string> {
  return (await db.query<{ id: string }>('INSERT INTO free_trial_budget DEFAULT VALUES RETURNING id')).rows[0]!.id;
}
/** Caller holds the global budget lock, before any existing account/session locks. */
export async function mergeTrialBudgets(db: DbClient, target: string, source: string): Promise<void> {
  if (target === source) return;
  await db.query(`UPDATE free_trial_budget t SET used=t.used+s.used,
    historical_coverage_complete=t.historical_coverage_complete AND s.historical_coverage_complete
    FROM free_trial_budget s WHERE t.id=$1 AND s.id=$2`, [target,source]);
  await db.query('UPDATE account SET free_trial_budget_id=$1 WHERE free_trial_budget_id=$2', [target,source]);
  await db.query('UPDATE device_session SET free_trial_budget_id=$1 WHERE free_trial_budget_id=$2', [target,source]);
  await db.query('UPDATE free_trial_charge SET budget_id=$1 WHERE budget_id=$2', [target,source]);
  await db.query('DELETE FROM free_trial_budget WHERE id=$1', [source]);
}
export async function ensureTrialBudget(db: DbClient, sessionId: string): Promise<TrialBudget> {
  const session = (await db.query<{ account_id: string | null; free_trial_budget_id: string | null }>('SELECT account_id,free_trial_budget_id FROM device_session WHERE id=$1',[sessionId])).rows[0];
  if (!session) throw new Error('Trial session unavailable');
  let id = session.free_trial_budget_id;
  if (session.account_id !== null) {
    const account = (await db.query<{ free_trial_budget_id: string | null }>('SELECT free_trial_budget_id FROM account WHERE id=$1',[session.account_id])).rows[0];
    if (!account) throw new Error('Trial account unavailable');
    const canonical = account.free_trial_budget_id ?? id ?? await createBudget(db);
    if (id && id !== canonical) await mergeTrialBudgets(db,canonical,id);
    await db.query('UPDATE account SET free_trial_budget_id=$1 WHERE id=$2 AND free_trial_budget_id IS DISTINCT FROM $1',[canonical,session.account_id]);
    id = canonical;
  } else id ??= await createBudget(db);
  await db.query('UPDATE device_session SET free_trial_budget_id=$1 WHERE id=$2 AND free_trial_budget_id IS DISTINCT FROM $1',[id,sessionId]);
  return (await db.query<TrialBudget>('SELECT id,used,historical_coverage_complete FROM free_trial_budget WHERE id=$1',[id])).rows[0]!;
}
export function trialView(b: TrialBudget) {
  return { limit:FREE_TRIAL_LIMIT, used:b.historical_coverage_complete?b.used:null,
    remaining:b.historical_coverage_complete?Math.max(0,FREE_TRIAL_LIMIT-b.used):b.used>=FREE_TRIAL_LIMIT?0:null,
    historical_coverage:b.historical_coverage_complete?'complete' as const:'partial' as const };
}
