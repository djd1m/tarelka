import type { QuotaLimits, ScanQuotaDetails } from '@n4/shared';
import { withTransaction, type DbClient, type DbPool } from './pool.js';
import { ensureTrialBudget, FREE_TRIAL_LIMIT, lockScanBudget } from './free-trial.js';
import { hasActiveSubscription } from './subscription-access.js';
import { moscowDay, type QuotaReason } from './quota.js';
export interface ScanQuotaInput {
  readonly sessionId: string; readonly ipPrefix: string; readonly reason: QuotaReason;
  readonly limits: QuotaLimits; readonly at?: Date; readonly attemptId: string;
  readonly recognitionId?: string; readonly scanLimitPro?: number; readonly freeIpLimit?: number;
}
export type ScanQuotaDecision = { readonly outcome:'granted'; readonly details:ScanQuotaDetails } | { readonly outcome:'refused'; readonly scope:'user'|'global'|'escalation'; readonly details:ScanQuotaDetails };
class ScanQuotaRefused extends Error { constructor(readonly decision: Extract<ScanQuotaDecision,{outcome:'refused'}>) { super('scan quota exhausted'); } }
const CONSUME = `INSERT INTO scan_quota_counter(scope,scope_key,day,used,"limit") VALUES($1,$2,$3,1,$4)
 ON CONFLICT(scope,scope_key,day) DO UPDATE SET used=scan_quota_counter.used+1 WHERE scan_quota_counter.used<$4 RETURNING used`;
function resetAt(at: Date): string { const [y,m,d]=moscowDay(at).split('-').map(Number); return new Date(Date.UTC(y!,m!-1,d!+1)-3*3600000).toISOString(); }
/** Caller must roll back a refused decision, including reservations in this transaction. */
export async function consumeScanQuotaInTransaction(db: DbClient, input: ScanQuotaInput): Promise<ScanQuotaDecision> {
  await lockScanBudget(db);
  const prior = await db.query<{details:ScanQuotaDetails;device_session_id:string|null}>('SELECT details,device_session_id FROM scan_quota_receipt WHERE attempt_id=$1',[input.attemptId]);
  const receipt=prior.rows[0];
  if(receipt && receipt.device_session_id!==input.sessionId) throw new Error('Scan quota receipt identity unavailable');
  const at=input.at??new Date(),day=moscowDay(at),reset=resetAt(at);
  if(receipt && (await db.query('SELECT 1 FROM scan_quota_daily_charge WHERE attempt_id=$1 AND day=$2',[input.attemptId,day])).rowCount) return {outcome:'granted',details:receipt.details};
  const identity = (await db.query<{account_id:string|null;status:string|null}>(`SELECT ds.account_id,a.status FROM device_session ds LEFT JOIN account a ON a.id=ds.account_id WHERE ds.id=$1`,[input.sessionId])).rows[0];
  if (!identity || (!receipt && identity.account_id!==null && identity.status!=='active')) throw new Error('Scan quota identity unavailable');
  const paid=receipt ? receipt.details.quota_kind==='pro_daily' : await hasActiveSubscription(db,identity.account_id);
  let details:ScanQuotaDetails;
  if(receipt) details=receipt.details;
  else if (!paid) {
    const budget=await ensureTrialBudget(db,input.sessionId);
    const charged=await db.query<{used:number}>('UPDATE free_trial_budget SET used=used+1 WHERE id=$1 AND used<$2 RETURNING used',[budget.id,FREE_TRIAL_LIMIT]);
    const used=charged.rows[0]?.used??budget.used;
    details={quota_kind:'free_trial',scope:'user',limit:FREE_TRIAL_LIMIT,remaining:Math.max(0,FREE_TRIAL_LIMIT-used),...(budget.historical_coverage_complete?{used}:{}),historical_coverage:budget.historical_coverage_complete?'complete':'partial'};
    if (!charged.rows[0]) return {outcome:'refused',scope:'user',details};
    await db.query('INSERT INTO free_trial_charge(attempt_id,budget_id) VALUES($1,$2)',[input.attemptId,budget.id]);
  } else details={quota_kind:'pro_daily',scope:'user',limit:input.scanLimitPro??100,reset_at:reset};
  const keys: {scope:'user'|'global'|'escalation';key:string;limit:number;personal?:boolean}[]=paid
    ?[{scope:'user',key:input.sessionId,limit:input.scanLimitPro??100,personal:true},{scope:'user',key:input.ipPrefix,limit:input.scanLimitPro??100}]
    :[{scope:'user',key:'free-ip:'+input.ipPrefix,limit:input.freeIpLimit??FREE_TRIAL_LIMIT}];
  keys.push({scope:'global',key:'all',limit:input.limits.scanLimitDay});
  if(input.reason==='escalation') keys.push({scope:'escalation',key:'all',limit:input.limits.escalationLimitDay});
  for(const key of keys) {
    const row=(await db.query<{used:number}>(CONSUME,[key.scope,key.key,day,key.limit])).rows[0];
    if(!row) {
      const used=(await db.query<{used:number}>('SELECT used FROM scan_quota_counter WHERE scope=$1 AND scope_key=$2 AND day=$3',[key.scope,key.key,day])).rows[0]?.used;
      return {outcome:'refused',scope:key.scope,details:{quota_kind:key.personal?'pro_daily':'global_daily',scope:key.scope,limit:key.limit,...(used===undefined?{}:{used}),remaining:0,reset_at:reset}};
    }
    if(key.personal) details={...details,used:row.used,remaining:Math.max(0,key.limit-row.used)};
  }
  if(!receipt) await db.query('INSERT INTO scan_quota_receipt(attempt_id,recognition_id,device_session_id,details) VALUES($1,$2,$3,$4::jsonb)',[input.attemptId,input.recognitionId??null,input.sessionId,JSON.stringify(details)]);
  await db.query('INSERT INTO scan_quota_daily_charge(attempt_id,day) VALUES($1,$2)',[input.attemptId,day]);
  return {outcome:'granted',details};
}
export async function checkAndConsumeScanQuota(pool:DbPool,input:ScanQuotaInput):Promise<ScanQuotaDecision> {
  try {return await withTransaction(pool,async db=>{await lockScanBudget(db);const decision=await consumeScanQuotaInTransaction(db,input);if(decision.outcome==='refused')throw new ScanQuotaRefused(decision);return decision;});}
  catch(error){if(error instanceof ScanQuotaRefused)return error.decision;throw error;}
}
