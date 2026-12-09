import { createECDH, createHash, randomBytes, randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, afterAll, describe, expect, it } from 'vitest';
import { createPool, createPwaRepository, lockScanBudget, lockIdentityParticipants, revokePwaForIdentity, cleanupPwaState, type DbPool } from '@n4/db';
import type { PwaOptInInput, PwaPreferences, PwaDispatchClaim } from '@n4/shared';
import { createPwaDispatchRepository } from '../../packages/db/src/pwa/dispatch.js';
import { sealPushSecret } from '../../apps/api/src/pwa/crypto.js';
import { syntheticPushConfig } from '../helpers/pwa-state.js';
import { migratedPool, truncateAll, requireDatabaseUrl } from '../helpers/db.js';

const config = syntheticPushConfig(), hash = (value: string) => createHash('sha256').update(value).digest('hex');
const preferences: PwaPreferences = { timezone: 'UTC', lunch:{enabled:true,time:'12:30'},dinner:{enabled:true,time:'19:00'},quiet:{start:'00:00',end:'00:00'},paused_until:null,show_remaining:true };
let pool: DbPool;
beforeAll(async()=>{pool=await migratedPool('n4-pwa-r4');});
beforeEach(async()=>{await truncateAll(pool);});afterAll(async()=>{await pool.end();});
interface Binding { session: string; account: string|null; token: string; install: string; id: string; body: PwaOptInInput }
function stateRepository(p=pool){return createPwaRepository(p,{sealSecret:(s,id,g)=>sealPushSecret(config,s,id,g)});}
function proof(b: Binding, body: unknown={}){return {sessionHash:hash(b.token),installHash:hash(b.install),key:randomUUID(),requestHash:hash(JSON.stringify(body))};}
async function bound(withAccount=false, p: PwaPreferences=preferences): Promise<Binding> {
  const account=withAccount?(await pool.query<{id:string}>(`INSERT INTO account(email,password_hash) VALUES($1,'unused') RETURNING id`,[`${randomUUID()}@fixture.test`])).rows[0]!.id:null;
  const token=randomBytes(32).toString('base64url'), session=(await pool.query<{id:string}>(`INSERT INTO device_session(cookie_token_hash,ip_prefix,anonymous_diary_expires_at,account_id) VALUES($1,'198.18.1.0/24',clock_timestamp()+interval '7 days',$2) RETURNING id`,[hash(token),account])).rows[0]!.id;
  const browser=createECDH('prime256v1');browser.generateKeys();
  const body:PwaOptInInput={expected_generation:1,confirm_rebind:false,subscription:{endpoint:`https://updates.push.services.mozilla.com/wpush/v1/${randomUUID()}`,expirationTime:null,keys:{p256dh:browser.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}},preferences:p};
  const repo=stateRepository(), boot=await repo.bootstrap({sessionHash:hash(token),key:randomUUID(),requestHash:hash('{}')});
  const b={session,account,token,install:boot.issuedToken!,id:'',body};
  await repo.optIn(proof(b,body),body);b.id=(await pool.query<{id:string}>('SELECT id FROM pwa_installation WHERE install_token_hash=$1',[hash(b.install)])).rows[0]!.id;return b;
}
async function budget(b: Binding, used=3, complete=true){const id=(await pool.query<{id:string}>('INSERT INTO free_trial_budget(used,historical_coverage_complete) VALUES($1,$2) RETURNING id',[used,complete])).rows[0]!.id;await pool.query('UPDATE device_session SET free_trial_budget_id=$2 WHERE id=$1',[b.session,id]);if(b.account)await pool.query('UPDATE account SET free_trial_budget_id=$2 WHERE id=$1',[b.account,id]);return id;}
async function due(b: Binding, category='lunch', ago=1000){await pool.query('UPDATE pwa_schedule SET next_due_at=$3 WHERE installation_id=$1 AND category=$2',[b.id,category,new Date(Date.now()-ago)]);}
async function claim(b: Binding){await due(b);const repo=createPwaDispatchRepository(pool);expect(await repo.enqueueDue(true)).toBe(1);return (await repo.claim(true,randomUUID()))[0]!;}
async function waitForAdvisory(){for(let n=0;n<200;n++){if((await pool.query(`SELECT 1 FROM pg_stat_activity WHERE application_name='n4-pwa-r4' AND wait_event_type='Lock' AND query LIKE '%pg_advisory_xact_lock%'`)).rowCount)return;await new Promise(r=>setTimeout(r,5));}throw new Error('actual advisory wait not observed');}

describe('PWA durable schedule and admission on real PostgreSQL',()=>{
  it('two workers schedule, claim and admit one event exactly once',async()=>{
    const b=await bound();await budget(b);await due(b);const a=createPwaDispatchRepository(pool),other=createPwaDispatchRepository(pool);
    expect((await Promise.all([a.enqueueDue(true),other.enqueueDue(true)])).reduce((x,y)=>x+y,0)).toBe(1);
    const claims=(await Promise.all([a.claim(true,randomUUID()),other.claim(true,randomUUID())])).flat();expect(claims).toHaveLength(1);
    const admissions=await Promise.all([a.admit(claims[0]!,true,config.vapidKeyId),other.admit(claims[0]!,true,config.vapidKeyId)]);expect(admissions.filter(Boolean)).toHaveLength(1);
    expect((await pool.query('SELECT attempts,status FROM pwa_dispatch')).rows).toEqual([{attempts:1,status:'sending'}]);
  });
  it('readonly canonical budget snapshots honor opt-in, exact known zero, partial history and missing refs without allocation',async()=>{
    for(const [used,coverage,show,expected] of [[3,true,true,7],[10,true,true,0],[3,false,true,undefined],[12,false,true,0],[3,true,false,undefined]] as const){
      await truncateAll(pool);const b=await bound(false,{...preferences,show_remaining:show});await budget(b,used,coverage);
      const before=(await pool.query('SELECT row_to_json(b) AS value FROM free_trial_budget b')).rows;
      const c=await claim(b),repo=createPwaDispatchRepository(pool),admission=await repo.admit(c,true,config.vapidKeyId);
      expect(admission?.payload.free_remaining).toBe(expected);expect((await pool.query('SELECT row_to_json(b) AS value FROM free_trial_budget b')).rows).toEqual(before);
      for(const table of ['free_trial_charge','scan_quota_receipt','scan_quota_daily_charge'])expect(Number((await pool.query(`SELECT count(*) FROM ${table}`)).rows[0]!.count)).toBe(0);
    }
    await truncateAll(pool);const b=await bound(),c=await claim(b);expect((await createPwaDispatchRepository(pool).admit(c,true,config.vapidKeyId))?.payload.free_remaining).toBeUndefined();
    expect(Number((await pool.query('SELECT count(*) FROM free_trial_budget')).rows[0]!.count)).toBe(0);
  });
  it('canonical account/session mismatch and paid active or canceled future rights omit quota',async()=>{
    const b=await bound(true),id=await budget(b);const other=(await pool.query<{id:string}>('INSERT INTO free_trial_budget DEFAULT VALUES RETURNING id')).rows[0]!.id;
    await pool.query('UPDATE account SET free_trial_budget_id=$2 WHERE id=$1',[b.account,other]);const repo=createPwaDispatchRepository(pool);let c=await claim(b);
    expect((await repo.admit(c,true,config.vapidKeyId))?.payload.free_remaining).toBeUndefined();
    await pool.query('UPDATE account SET free_trial_budget_id=$2 WHERE id=$1',[b.account,id]);
    for(const status of ['active','canceled']){
      await pool.query(`DELETE FROM pwa_dispatch WHERE installation_id=$1`,[b.id]);await pool.query('UPDATE pwa_schedule SET last_admitted_at=NULL WHERE installation_id=$1',[b.id]);
      await pool.query('DELETE FROM subscription WHERE account_id=$1',[b.account]);await pool.query(`INSERT INTO subscription(account_id,status,price_minor,current_period_start,current_period_end,provider) VALUES($1,$2,97000,clock_timestamp(),clock_timestamp()+interval '1 day','fake')`,[b.account,status]);
      c=await claim(b);expect((await repo.admit(c,true,config.vapidKeyId))?.payload.free_remaining).toBeUndefined();
    }
  });
  it('lunch and dinner have separate cooldowns, while travel cannot add a third same-UTC-day admission',async()=>{
    const b=await bound();await due(b,'lunch');await due(b,'dinner');const repo=createPwaDispatchRepository(pool);expect(await repo.enqueueDue(true)).toBe(2);
    const claims=await repo.claim(true,randomUUID());expect(claims).toHaveLength(2);
    for(const c of claims){expect(await repo.admit(c,true,config.vapidKeyId)).not.toBeNull();await repo.complete(c,{kind:'accepted'});}
    expect(Number((await pool.query('SELECT count(*) FROM pwa_dispatch WHERE admitted_at IS NOT NULL')).rows[0]!.count)).toBe(2);
    const next={expected_generation:1,expected_version:1,preferences:{...preferences,timezone:'Pacific/Kiritimati'}};await stateRepository().preferences(proof(b,next),next);
    await due(b);await repo.enqueueDue(true);await repo.claim(true,randomUUID());
    expect((await pool.query(`SELECT terminal_reason FROM pwa_dispatch WHERE status='skipped'`)).rows[0]?.terminal_reason).toBe('cooldown');
    // Independent hard daily-cap control: loss of schedule metadata cannot reset the persisted event count.
    await pool.query(`DELETE FROM pwa_dispatch WHERE status='skipped'`);await pool.query('UPDATE pwa_schedule SET last_admitted_at=NULL WHERE installation_id=$1',[b.id]);await due(b);
    await repo.enqueueDue(true);expect(await repo.claim(true,randomUUID())).toHaveLength(0);
    expect((await pool.query(`SELECT terminal_reason FROM pwa_dispatch WHERE status='skipped'`)).rows[0]?.terminal_reason).toBe('daily_cap');
  });
  it('expired, quiet, paused and disabled occurrences are suppressed and advance without catch-up',async()=>{
    const repo=createPwaDispatchRepository(pool);
    const old=await bound();await due(old,'lunch',16*60000);await repo.enqueueDue(true);expect((await pool.query('SELECT status,terminal_reason FROM pwa_dispatch')).rows[0]).toEqual({status:'skipped',terminal_reason:'expired'});expect(await repo.enqueueDue(true)).toBe(0);
    await truncateAll(pool);const hour=new Date().getUTCHours(),start=`${String((hour+22)%24).padStart(2,'0')}:00`,end=`${String((hour+3)%24).padStart(2,'0')}:00`;
    const quiet=await bound(false,{...preferences,quiet:{start,end}});await due(quiet);await repo.enqueueDue(true);expect((await pool.query('SELECT terminal_reason FROM pwa_dispatch')).rows[0]?.terminal_reason).toBe('quiet');
    await truncateAll(pool);const paused=await bound(false,{...preferences,paused_until:new Date(Date.now()+3600000).toISOString()});await due(paused);await repo.enqueueDue(true);expect((await pool.query('SELECT terminal_reason FROM pwa_dispatch')).rows[0]?.terminal_reason).toBe('paused');
    await truncateAll(pool);const b=await bound(),c=await claim(b);expect(await repo.admit(c,false,config.vapidKeyId)).toBeNull();expect((await pool.query('SELECT terminal_reason FROM pwa_dispatch')).rows[0]?.terminal_reason).toBe('disabled');
  });
  it('same-client admission works in a one-connection pool without starvation or budget repair',async()=>{
    const b=await bound(),c=await claim(b),single=createPool({databaseUrl:requireDatabaseUrl(),applicationName:'n4-pwa-one',max:1,connectionTimeoutMillis:1000});
    try {const repo=createPwaDispatchRepository(single);expect(await repo.admit(c,true,config.vapidKeyId)).not.toBeNull();expect((await single.query('SELECT count(*)::int AS n FROM free_trial_budget')).rows[0]?.n).toBe(0);}finally{await single.end();}
  });
  it('post-lock clock rejects a lease/job that expires during an observed real advisory wait',async()=>{
    const b=await bound(),c=await claim(b),db=await pool.connect();await db.query('BEGIN');await lockScanBudget(db);
    await db.query(`WITH moment AS MATERIALIZED(SELECT clock_timestamp() AS at) UPDATE pwa_dispatch SET scheduled_at=moment.at-interval '15 minutes'+interval '150 milliseconds',expires_at=moment.at+interval '150 milliseconds' FROM moment WHERE id=$1`,[c.dispatchId]);
    const pending=createPwaDispatchRepository(pool).admit(c,true,config.vapidKeyId);
    try{await waitForAdvisory();await new Promise(r=>setTimeout(r,220));await db.query('COMMIT');expect(await pending).toBeNull();expect((await pool.query('SELECT status,attempts FROM pwa_dispatch')).rows[0]).toEqual({status:'skipped',attempts:0});}finally{await db.query('ROLLBACK');await pending.catch(()=>undefined);db.release();}
  });
  it('revoke first commits before waiting admission, returning no send authority',async()=>{
    const b=await bound(),c=await claim(b),db=await pool.connect();await db.query('BEGIN');await lockScanBudget(db);
    const pending=createPwaDispatchRepository(pool).admit(c,true,config.vapidKeyId);
    try{await waitForAdvisory();await lockIdentityParticipants(db,{sessionIds:[b.session]});await revokePwaForIdentity(db,{sessionIds:[b.session]});await db.query('COMMIT');expect(await pending).toBeNull();expect((await pool.query('SELECT attempts FROM pwa_dispatch')).rows[0]?.attempts).toBe(0);}finally{await db.query('ROLLBACK');await pending.catch(()=>undefined);db.release();}
  });
  it('retry refreshes consent/paid snapshot without rewriting first admission, UTC day, expiry or category cooldown',async()=>{
    const b=await bound(true);await budget(b);const c=await claim(b),repo=createPwaDispatchRepository(pool),first=await repo.admit(c,true,config.vapidKeyId);expect(first?.payload.free_remaining).toBe(7);
    // Simulated prior-UTC-day admission metadata; no claim that15minutes of wall time elapsed.
    await pool.query(`UPDATE pwa_dispatch SET admitted_at=date_trunc('day',clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'-interval '1 second' WHERE id=$1`,[c.dispatchId]);
    const before=(await pool.query('SELECT admitted_at,expires_at FROM pwa_dispatch WHERE id=$1',[c.dispatchId])).rows[0],cooldown=(await pool.query('SELECT last_admitted_at FROM pwa_schedule WHERE installation_id=$1 AND category=\'lunch\'',[b.id])).rows[0];
    await repo.complete(c,{kind:'retry'});const queued=(await pool.query('SELECT not_before FROM pwa_dispatch')).rows[0];expect(queued!.not_before.getTime()).toBeGreaterThan(Date.now()+59000);
    await pool.query(`INSERT INTO subscription(account_id,status,price_minor,current_period_start,current_period_end,provider) VALUES($1,'canceled',97000,clock_timestamp(),clock_timestamp()+interval '1 day','fake')`,[b.account]);
    await pool.query('UPDATE pwa_dispatch SET not_before=clock_timestamp()-interval \'1 second\' WHERE id=$1',[c.dispatchId]);
    const retry=(await repo.claim(true,randomUUID()))[0]!,second=await repo.admit(retry,true,config.vapidKeyId);expect(second?.payload.free_remaining).toBeUndefined();
    expect((await pool.query('SELECT admitted_at,expires_at FROM pwa_dispatch WHERE id=$1',[c.dispatchId])).rows[0]).toEqual(before);expect((await pool.query('SELECT last_admitted_at FROM pwa_schedule WHERE installation_id=$1 AND category=\'lunch\'',[b.id])).rows[0]).toEqual(cooldown);
    expect((await pool.query('SELECT attempts FROM pwa_dispatch')).rows[0]?.attempts).toBe(2);
  });
  it('never reclaims sending or retries unknown; expired sending becomes unknown exactly once',async()=>{
    const b=await bound(),c=await claim(b),repo=createPwaDispatchRepository(pool);await repo.admit(c,true,config.vapidKeyId);
    await pool.query(`UPDATE pwa_dispatch SET leased_until=clock_timestamp()-interval '1 second' WHERE id=$1`,[c.dispatchId]);expect(await repo.claim(true,randomUUID())).toHaveLength(0);
    await cleanupPwaState(pool);expect((await pool.query('SELECT status,attempts FROM pwa_dispatch')).rows[0]).toEqual({status:'delivery_unknown',attempts:1});expect(await repo.claim(true,randomUUID())).toHaveLength(0);
  });
  it('a reclaimed lease with the same worker UUID still refuses the old fence before admission',async()=>{
    const b=await bound(),old=await claim(b),repo=createPwaDispatchRepository(pool);
    await pool.query(`UPDATE pwa_dispatch SET leased_until=clock_timestamp()-interval '1 second' WHERE id=$1`,[old.dispatchId]);
    const fresh=(await repo.claim(true,old.leaseOwner))[0]!;expect(fresh.leaseFence).not.toBe(old.leaseFence);
    expect(await repo.admit(old,true,config.vapidKeyId)).toBeNull();expect(await repo.admit(fresh,true,config.vapidKeyId)).not.toBeNull();
  });
  it('scopes provider403 to one installation and ignores stale-generation revocation',async()=>{
    const a=await bound(),b=await bound(),repo=createPwaDispatchRepository(pool),ca=await claim(a),cb=await claim(b);await repo.admit(ca,true,config.vapidKeyId);await repo.admit(cb,true,config.vapidKeyId);
    expect(await repo.complete(ca,{kind:'provider_auth'})).toBe(true);expect((await pool.query('SELECT state FROM pwa_installation WHERE id=$1',[a.id])).rows[0]?.state).toBe('revoked');expect((await pool.query('SELECT state FROM pwa_installation WHERE id=$1',[b.id])).rows[0]?.state).toBe('active');
    const replacement={...b.body,expected_generation:1,subscription:{...b.body.subscription,endpoint:b.body.subscription.endpoint+'/replacement'}};await stateRepository().optIn(proof(b,replacement),replacement);
    expect(await repo.complete(cb,{kind:'provider_auth'})).toBe(false);expect((await pool.query('SELECT state,generation FROM pwa_installation WHERE id=$1',[b.id])).rows[0]).toEqual({state:'active',generation:'2'});
  });
  it('max three proven retries and immutable expiry remain bounded',async()=>{
    const b=await bound(),repo=createPwaDispatchRepository(pool);let c:PwaDispatchClaim=await claim(b);
    for(let n=0;n<3;n++){expect(await repo.admit(c,true,config.vapidKeyId)).not.toBeNull();await repo.complete(c,{kind:'retry',retryAfterMs:0});if(n<2){await pool.query('UPDATE pwa_dispatch SET not_before=clock_timestamp()-interval \'1 second\' WHERE id=$1',[c.dispatchId]);c=(await repo.claim(true,randomUUID()))[0]!;}}
    expect((await pool.query('SELECT status,terminal_reason,attempts FROM pwa_dispatch')).rows[0]).toEqual({status:'failed',terminal_reason:'retry_exhausted',attempts:3});expect(await repo.claim(true,randomUUID())).toHaveLength(0);
  });
});
