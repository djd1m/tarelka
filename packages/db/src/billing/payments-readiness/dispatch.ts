import type { QueryConfig, QueryResultRow } from 'pg';
import { performance } from 'node:perf_hooks';
import { withTransaction, type DbClient, type DbPool } from '../../pool.js';
import { requireIdentity, requireUuid, samePaymentIdentity } from './domain.js';
import { identityFromRow, lockOwnedPaymentIntent, lockPaymentAccount, type IntentRow } from './intents.js';
import { PaymentDomainError, type CommittedDispatchAdmission, type DispatchClaim, type DispatchDeadline, type PaymentIdentity } from './types.js';

function eligible(intent: IntentRow, identity: PaymentIdentity): void {
  const stored = identityFromRow(intent);
  if (stored === null || !samePaymentIdentity(stored, identity)) throw new PaymentDomainError('payment_identity_conflict');
  if (intent.provider_payment_id !== null) throw new PaymentDomainError('provider_payment_known');
  if (intent.status !== 'created' || intent.snapshot_scrubbed_at !== null || intent.provider_request_bytes === null
    || intent.request_fingerprint === null || intent.provider_request_version !== 1) throw new PaymentDomainError('dispatch_unavailable');
}
async function requireCreateWindow(client: DbClient, intent: IntentRow): Promise<void> {
  const allowed = (await client.query<{ allowed: boolean }>(`SELECT $1::timestamptz>clock_timestamp()-interval '23 hours'
    AND ($2::timestamptz IS NULL OR $2::timestamptz>clock_timestamp()-interval '23 hours') AS allowed`, [intent.created_at, intent.first_dispatch_at])).rows[0]?.allowed;
  if (allowed !== true) throw new PaymentDomainError('payment_reconciliation_required');
}
async function expireAdmissions(client: DbClient, intentId: string): Promise<void> {
  await client.query(`UPDATE payment_dispatch_attempt SET state='finished',terminal_outcome='expired'
    WHERE intent_id=$1 AND state='admitted' AND expires_at<=clock_timestamp()`, [intentId]);
  if ((await client.query(`SELECT 1 FROM payment_dispatch_attempt WHERE intent_id=$1 AND state='admitted'`, [intentId])).rowCount !== 0) throw new PaymentDomainError('dispatch_in_progress');
}
/** A queued claim contains no PII, may be superseded, and is never authority to POST. */
export async function queuePaymentDispatch(pool: DbPool, input: { accountId: string; intentId: string; identity: PaymentIdentity }): Promise<DispatchClaim> {
  requireUuid(input.accountId); requireUuid(input.intentId); requireIdentity(input.identity);
  return withTransaction(pool, async client => {
    const account = await lockPaymentAccount(client, input.accountId);
    if (account.status !== 'active') throw new PaymentDomainError('account_erasing');
    const intent = await lockOwnedPaymentIntent(client, input.accountId, input.intentId);
    eligible(intent, input.identity); await requireCreateWindow(client, intent); await expireAdmissions(client, intent.id);
    await client.query(`UPDATE payment_dispatch_attempt SET state='canceled',terminal_outcome='superseded' WHERE intent_id=$1 AND state='queued'`, [intent.id]);
    const generation = (await client.query<{ generation: string }>(`UPDATE payment_intent SET next_attempt_generation=next_attempt_generation+1 WHERE id=$1 RETURNING next_attempt_generation::text AS generation`, [intent.id])).rows[0]?.generation;
    if (generation === undefined) throw new Error('generation missing');
    const attempt = (await client.query<{ id: string }>(`INSERT INTO payment_dispatch_attempt(intent_id,account_epoch,generation,state) VALUES($1,$2,$3,'queued') RETURNING id`, [intent.id, account.epoch, generation])).rows[0];
    if (attempt === undefined) throw new Error('dispatch claim missing');
    return { attemptId: attempt.id, intentId: intent.id, accountId: input.accountId, accountEpoch: account.epoch, generation };
  });
}
function remaining(deadline: DispatchDeadline): number {
  const now = performance.now();
  if (!Number.isFinite(deadline.startedAtMonotonicMs) || !Number.isFinite(deadline.deadlineMonotonicMs)
    || deadline.startedAtMonotonicMs > now || deadline.deadlineMonotonicMs - deadline.startedAtMonotonicMs > 5000
    || deadline.deadlineMonotonicMs <= deadline.startedAtMonotonicMs) throw new PaymentDomainError('invalid_dispatch_budget');
  const ms = Math.floor(deadline.deadlineMonotonicMs - now);
  if (ms < 1) throw new PaymentDomainError('dispatch_budget_expired');
  return ms;
}
/** Pool acquisition also consumes the original budget. A connection arriving
 * after timeout is released without beginning a transaction or returning authority.
 */
async function connectWithinDeadline(pool: DbPool, deadline: DispatchDeadline): Promise<DbClient> {
  let abandoned = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pending = pool.connect().then(client => {
    if (abandoned) { client.release(); throw new PaymentDomainError('dispatch_budget_expired'); }
    return client;
  });
  try {
    return await Promise.race([pending, new Promise<DbClient>((_resolve, reject) => {
      timer = setTimeout(() => { abandoned = true; reject(new PaymentDomainError('dispatch_budget_expired')); }, remaining(deadline));
    })]);
  } catch (error) { abandoned = true; throw error; }
  finally { if (timer !== undefined) clearTimeout(timer); }
}
/** The actual sender calls immediately before P2 token construction. This owns the
 * TX and returns bytes only after a NEW admission commits. Never call provider here.
 */
export async function admitPaymentDispatch(pool: DbPool, input: { claim: DispatchClaim; identity: PaymentIdentity; deadline: DispatchDeadline }): Promise<CommittedDispatchAdmission> {
  const { claim, identity } = input;
  const deadline = Object.freeze({ ...input.deadline });
  requireUuid(claim.accountId); requireUuid(claim.intentId); requireUuid(claim.attemptId); requireIdentity(identity);
  remaining(deadline);
  const client = await connectWithinDeadline(pool, deadline);
  let transaction = false;
  try {
    const query = async <R extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]) => {
      const timeout = remaining(deadline);
      if (transaction) {
        const settings: QueryConfig & { query_timeout: number } = { text: `SELECT set_config('statement_timeout',$1,true),set_config('lock_timeout',$1,true)`, values: [`${timeout}ms`], query_timeout: timeout };
        await client.query(settings);
      }
      const config: QueryConfig & { query_timeout: number } = { text, values, query_timeout: remaining(deadline) };
      return client.query<R>(config);
    };
    await query('BEGIN'); transaction = true;
    const budget = remaining(deadline);
    await query(`SELECT set_config('lock_timeout',$1,true),set_config('statement_timeout',$1,true)`, [`${budget}ms`]);
    // Account first. FK notification KEY SHARE remains compatible (migration019).
    const account = await query<{ status: string; epoch: string }>('SELECT status,payment_dispatch_epoch::text AS epoch FROM account WHERE id=$1 FOR NO KEY UPDATE', [claim.accountId]);
    if (account.rows[0]?.status !== 'active') throw new PaymentDomainError('account_erasing');
    if (account.rows[0]?.epoch !== claim.accountEpoch) throw new PaymentDomainError('stale_dispatch_claim');
    remaining(deadline);
    const intent = (await query<IntentRow>('SELECT * FROM payment_intent WHERE id=$1 AND account_id=$2 FOR UPDATE', [claim.intentId, claim.accountId])).rows[0];
    if (intent === undefined) throw new PaymentDomainError('not_found');
    eligible(intent, identity);
    if (intent.next_attempt_generation !== claim.generation) throw new PaymentDomainError('stale_dispatch_claim');
    const age = (await query<{ allowed: boolean }>(`SELECT $1::timestamptz>clock_timestamp()-interval '23 hours' AND ($2::timestamptz IS NULL OR $2::timestamptz>clock_timestamp()-interval '23 hours') AS allowed`, [intent.created_at, intent.first_dispatch_at])).rows[0];
    if (age?.allowed !== true) throw new PaymentDomainError('payment_reconciliation_required');
    await query(`UPDATE payment_dispatch_attempt SET state='finished',terminal_outcome='expired' WHERE intent_id=$1 AND state='admitted' AND expires_at<=clock_timestamp()`, [intent.id]);
    if ((await query(`SELECT 1 FROM payment_dispatch_attempt WHERE intent_id=$1 AND state='admitted'`, [intent.id])).rowCount !== 0) throw new PaymentDomainError('dispatch_in_progress');
    const attempt = (await query<{ state: string; account_epoch: string; generation: string }>(`SELECT state,account_epoch::text,generation::text FROM payment_dispatch_attempt WHERE id=$1 AND intent_id=$2 FOR UPDATE`, [claim.attemptId, intent.id])).rows[0];
    if (attempt?.state !== 'queued' || attempt.account_epoch !== claim.accountEpoch || attempt.generation !== claim.generation) throw new PaymentDomainError('stale_dispatch_claim');
    // Anchor expiry to an already-observed server clock, then subtract all local
    // elapsed wait. Computing clock_timestamp()+an earlier remainder would extend
    // the durable slot by subsequent SQL/transport time. The local token deadline
    // remains authoritative and cannot be reconstructed from this slot.
    const clock = (await query<{ observed_at: string }>('SELECT clock_timestamp()::text AS observed_at')).rows[0];
    if (clock === undefined) throw new Error('server clock missing');
    const ms = remaining(deadline);
    await query(`UPDATE payment_dispatch_attempt SET state='admitted',admitted_at=clock_timestamp(),expires_at=$2::timestamptz+($3::integer*interval '1 millisecond') WHERE id=$1`, [claim.attemptId, clock.observed_at, ms]);
    await query('UPDATE payment_intent SET first_dispatch_at=coalesce(first_dispatch_at,clock_timestamp()) WHERE id=$1', [intent.id]);
    remaining(deadline);
    await query('COMMIT'); transaction = false;
    remaining(deadline); // A spent/ambiguous commit never creates usable authority.
    return { claim: { ...claim }, identity: { ...identity }, providerRequestVersion: 1,
      providerRequestBytes: Uint8Array.from(intent.provider_request_bytes!), deadline };
  } catch (error) {
    if (transaction) await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}
/** Best-effort terminal evidence. Cannot reopen a claim or return request bytes. */
export async function finishPaymentDispatch(pool: DbPool, claim: DispatchClaim, outcome: 'unknown' | 'succeeded' | 'canceled'): Promise<void> {
  await pool.query(`UPDATE payment_dispatch_attempt SET state='finished',terminal_outcome=$4
    WHERE id=$1 AND intent_id=$2 AND generation=$3 AND account_epoch=$5 AND state='admitted'`, [claim.attemptId, claim.intentId, claim.generation, outcome, claim.accountEpoch]);
}
