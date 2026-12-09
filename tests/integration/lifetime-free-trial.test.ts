import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { afterAll,afterEach,beforeAll,beforeEach,describe,expect,it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { checkAndConsumeScanQuota, createPool, ensureTrialBudget, lockScanBudget, moscowDay, withTransaction, type DbPool } from '@n4/db';
import { createLogger } from '@n4/shared';
import { buildServer } from '../../apps/api/src/server.js';
import type { PhotoStorage } from '../../apps/api/src/photo/store-original.js';
import { recognizeScan } from '../../apps/recognizer/src/recognize/recognize-scan.js';
import { recordResult } from '../../apps/recognizer/src/lease.js';
import { createFakeModelProvider } from '../../apps/recognizer/src/provider/fake.js';
import { createNullMatchIngredientPort } from '../../apps/recognizer/src/match/null-port.js';
import { runErasureJob } from '../../apps/recognizer/src/consent/erasure-job.js';
import { appDatabaseUrl,migratedPool,truncateAll } from '../helpers/db.js';
import { testApiConfig } from '../helpers/config.js';
import { confirmedRegistration, TEST_MAIL_CONFIG } from '../helpers/email-registration.js';
import type { VerificationMessage } from '../../apps/api/src/email/mailer.js';
const captures: VerificationMessage[] = [];
import { deviceSession, RICE_SNAPSHOT } from '../helpers/diary.js';
import { buildInitData } from '../helpers/telegram.js';
import { makeJpegFixture } from '../helpers/image-fixtures.js';
import { buildMultipartBody } from '../helpers/multipart.js';
let pool:DbPool,app:FastifyInstance,jpeg:Buffer;
let objects:Map<string,Uint8Array>,removed:string[],failPut:boolean;
const limits={scanLimitUser:10,scanLimitDay:3000,escalationLimitDay:600};
const logger=createLogger({service:'trial-test',sink:()=>undefined});
beforeAll(async()=>{pool=await migratedPool('n4-tests-lifetime-trial');jpeg=await makeJpegFixture();});
beforeEach(async()=>{await truncateAll(pool);objects=new Map();removed=[];failPut=false;
 const storage:PhotoStorage={async ensureBucket(){},async putOriginal(k,b){if(failPut)throw new Error('test PUT failure');objects.set(k,b);},async removeObject(k){removed.push(k);objects.delete(k);},async exists(k){return objects.has(k);},async presignedGetUrl(){return 'data:image/jpeg;base64,'+jpeg.toString('base64');}};
 app=buildServer({pool,logger,storage,mailCapture:async message=>{captures.push(message);},config:{...testApiConfig({rateLimits:{mutatePerMinute:1000,readPerMinute:1000}}),mail:TEST_MAIL_CONFIG}});await app.ready();});
afterEach(async()=>{await app.close();});afterAll(async()=>{await pool.end();});
const cookie=(token:string)=>({cookie:`n4_session=${token}`});
const device=(ip='203.0.113.51')=>deviceSession(app,pool,ip);
const charge=(id:string,options:{attemptId?:string;at?:Date;reason?:'primary'|'escalation';ip?:string}={})=>checkAndConsumeScanQuota(pool,{sessionId:id,ipPrefix:options.ip??'203.0.113.0/24',reason:options.reason??'primary',limits,at:options.at,attemptId:options.attemptId??randomUUID()});
async function budget(id:string){return withTransaction(pool,async db=>{await lockScanBudget(db);return ensureTrialBudget(db,id);});}
async function login(token:string,id='950010'){
 const r=await app.inject({method:'POST',url:'/api/v1/auth/telegram',headers:cookie(token),payload:{init_data:buildInitData(id,{queryId:randomUUID()})}});expect(r.statusCode,r.body).toBe(200);return r.json().data.account_id as string;}
async function upload(token:string){const m=buildMultipartBody([{fieldName:'photo',filename:'meal.jpg',contentType:'image/jpeg',data:jpeg}]);return app.inject({method:'POST',url:'/api/v1/scans',headers:{...cookie(token),'content-type':m.contentType,'idempotency-key':randomUUID()},payload:m.body});}

describe('ten lifetime Free attempts',()=>{
 it('admits only ten of eleven concurrent attempts and never refills tomorrow',async()=>{
  const d=await device();const today=new Date('2026-12-10T12:00:00Z');
  const results=await Promise.all(Array.from({length:11},()=>charge(d.sessionId,{at:today})));
  expect(results.filter(x=>x.outcome==='granted')).toHaveLength(10);
  const denied=results.find(x=>x.outcome==='refused')!;expect(denied.details.quota_kind).toBe('free_trial');expect(denied.details).not.toHaveProperty('reset_at');
  expect((await charge(d.sessionId,{at:new Date('2026-12-11T12:00:00Z')})).outcome).toBe('refused');expect((await budget(d.sessionId)).used).toBe(10);
 });
 it('works under the restricted application role with the new table grants',async()=>{
  const d=await device();const restricted=createPool({databaseUrl:appDatabaseUrl(),applicationName:'n4-trial-app-role'});
  try{const decision=await checkAndConsumeScanQuota(restricted,{sessionId:d.sessionId,ipPrefix:'role-test',reason:'primary',limits,attemptId:randomUUID()});expect(decision.outcome).toBe('granted');expect((await budget(d.sessionId)).used).toBe(1);}finally{await restricted.end();}
 });
 it('sums distinct anonymous budgets once on login, reuses account budget on another device, and logout never renews it',async()=>{
  const a=await device('203.0.113.51'),b=await device('198.51.100.51');
  for(let i=0;i<2;i++)expect((await charge(a.sessionId,{ip:'a'})).outcome).toBe('granted');
  for(let i=0;i<3;i++)expect((await charge(b.sessionId,{ip:'b'})).outcome).toBe('granted');
  const account=await login(a.token);expect(await login(b.token)).toBe(account);
  expect((await budget(a.sessionId)).used).toBe(5);expect((await budget(b.sessionId)).id).toBe((await budget(a.sessionId)).id);
  await login(b.token);expect((await budget(a.sessionId)).used).toBe(5);
  expect((await app.inject({method:'POST',url:'/api/v1/auth/logout',headers:cookie(b.token)})).statusCode).toBe(200);
  expect((await budget(b.sessionId)).used).toBe(5);
  const c=await device('192.0.2.51');await login(c.token);expect((await budget(c.sessionId)).used).toBe(5);
  const me=await app.inject({url:'/api/v1/auth/me',headers:cookie(b.token)});expect(me.json().data).toMatchObject({authenticated:false,free_trial:{limit:10,used:5,remaining:5}});
 });
 it('Pro does not debit Free or its IP guard; same-day expiry exposes exactly the unspent Free allowance',async()=>{
  const d=await device();const id=await login(d.token);
  for(let i=0;i<3;i++)expect((await charge(d.sessionId)).outcome).toBe('granted');
  await pool.query(`INSERT INTO subscription(account_id,status,price_minor,current_period_start,current_period_end,provider) VALUES($1,'active',100000,now()-interval '1 day',now()+interval '29 days','fake')`,[id]);
  for(let i=0;i<5;i++){const c=await charge(d.sessionId);expect(c.outcome).toBe('granted');expect(c.details.quota_kind).toBe('pro_daily');}
  expect((await budget(d.sessionId)).used).toBe(3);
  await pool.query(`UPDATE subscription SET current_period_end=now()-interval '1 second'`);
  for(let i=0;i<7;i++)expect((await charge(d.sessionId)).outcome).toBe('granted');
  expect((await charge(d.sessionId)).details.quota_kind).toBe('free_trial');expect((await budget(d.sessionId)).used).toBe(10);
 });
 it('uses stable primary/retry/escalation receipts across midnight and repeated delivery',async()=>{
  const d=await device();const id=randomUUID();const before=new Date('2026-12-10T20:59:59Z'),after=new Date('2026-12-10T21:00:01Z');
  expect((await charge(d.sessionId,{attemptId:id+':1:1',at:before})).outcome).toBe('granted');
  expect((await charge(d.sessionId,{attemptId:id+':1:1',at:after})).outcome).toBe('granted');expect((await budget(d.sessionId)).used).toBe(1);
  expect(Number((await pool.query(`SELECT used FROM scan_quota_counter WHERE scope='global' AND scope_key='all' AND day=$1`,[moscowDay(after)])).rows[0]!.used)).toBe(1);
  for(const [suffix,reason] of [[':2:1','primary'],[':2:2','escalation']] as const){expect((await charge(d.sessionId,{attemptId:id+suffix,reason,at:after})).outcome).toBe('granted');await charge(d.sessionId,{attemptId:id+suffix,reason,at:after});}
  expect((await budget(d.sessionId)).used).toBe(3);expect(Number((await pool.query('SELECT count(*) FROM free_trial_charge')).rows[0]!.count)).toBe(3);
 });
 it('checks a new Moscow day safety reservation once without a second lifetime debit',async()=>{
  const d=await device(),id=randomUUID();const before=new Date('2026-12-10T20:59:59Z'),after=new Date('2026-12-10T21:00:01Z');
  expect((await charge(d.sessionId,{attemptId:id,at:before})).outcome).toBe('granted');
  await pool.query(`INSERT INTO scan_quota_counter(scope,scope_key,day,used,"limit") VALUES('global','all',$1,3000,3000)`,[moscowDay(after)]);
  const blocked=await charge(d.sessionId,{attemptId:id,at:after});expect(blocked.outcome).toBe('refused');expect(blocked.details.quota_kind).toBe('global_daily');expect((await budget(d.sessionId)).used).toBe(1);
  expect(Number((await pool.query('SELECT count(*) FROM scan_quota_daily_charge')).rows[0]!.count)).toBe(1);
  await pool.query(`DELETE FROM scan_quota_counter WHERE scope='global' AND day=$1`,[moscowDay(after)]);
  await charge(d.sessionId,{attemptId:id,at:after});await charge(d.sessionId,{attemptId:id,at:after});
  expect(Number((await pool.query('SELECT count(*) FROM scan_quota_daily_charge')).rows[0]!.count)).toBe(2);expect((await budget(d.sessionId)).used).toBe(1);
 });
 it('keeps Free IP guards daily and separate from another identity lifetime allowance',async()=>{
  const a=await device(),b=await device('203.0.113.52');const today=new Date('2026-12-10T12:00:00Z'),tomorrow=new Date('2026-12-11T12:00:00Z');
  for(let i=0;i<10;i++)await charge(a.sessionId,{at:today});
  const denied=await charge(b.sessionId,{at:today});expect(denied.outcome).toBe('refused');expect(denied.details).toMatchObject({quota_kind:'global_daily',scope:'user',limit:10});expect((await budget(b.sessionId)).used).toBe(0);
  expect((await charge(b.sessionId,{at:tomorrow})).outcome).toBe('granted');expect((await charge(a.sessionId,{at:tomorrow})).details.quota_kind).toBe('free_trial');
 });
 it('preserves the paid daily ceiling of100 without spending Free',async()=>{
  const d=await device(),id=await login(d.token);await pool.query(`INSERT INTO subscription(account_id,status,price_minor,current_period_start,current_period_end,provider) VALUES($1,'active',100000,now()-interval '1 day',now()+interval '29 days','fake')`,[id]);
  await pool.query(`INSERT INTO scan_quota_counter(scope,scope_key,day,used,"limit") VALUES('user',$1,$2,99,100)`,[d.sessionId,moscowDay(new Date())]);
  expect((await charge(d.sessionId)).outcome).toBe('granted');const denied=await charge(d.sessionId);expect(denied.outcome).toBe('refused');expect(denied.details).toMatchObject({quota_kind:'pro_daily',limit:100,scope:'user'});expect((await budget(d.sessionId)).used).toBe(0);
 });
 it('persists explicit Free refusal from a worker retry and returns it without guessing from a user scope',async()=>{
  const d=await device();for(let i=0;i<9;i++)await charge(d.sessionId);
  const posted=await upload(d.token);expect(posted.statusCode,posted.body).toBe(202);const id=posted.json().data.scan_id as string;
  await pool.query('UPDATE recognition SET lease_fence=2 WHERE id=$1',[id]);
  let calls=0;const provider=createFakeModelProvider({confidenceOverride:()=>{calls++;return 1;}});
  const out=await recognizeScan({id,fence:2,photoId:null,deviceSessionId:d.sessionId,createdAt:new Date()},{pool,logger,provider,quotaLimits:limits,matchPort:createNullMatchIngredientPort(),normalize:async()=>({ok:true,normalizedKey:'synthetic.jpg'}),recordResult:(job,record)=>recordResult(pool,job,record)});
  expect(out.status).toBe('refused');expect(calls).toBe(0);
  const response=await app.inject({url:`/api/v1/scans/${id}`,headers:cookie(d.token)});
  expect(response.json().data).toMatchObject({quota_kind:'free_trial',quota_details:{quota_kind:'free_trial',limit:10,scope:'user'}});expect(response.json().data.quota_details).not.toHaveProperty('reset_at');
 });
 it('uses the accepted API primary receipt once even when the provider fails, without refunding the attempt',async()=>{
  const d=await device(),posted=await upload(d.token);expect(posted.statusCode).toBe(202);const id=posted.json().data.scan_id as string;
  await pool.query('UPDATE recognition SET lease_fence=1 WHERE id=$1',[id]);let calls=0;
  const out=await recognizeScan({id,fence:1,photoId:null,deviceSessionId:d.sessionId,createdAt:new Date()},{pool,logger,provider:{kind:'fake',async recognize(){calls++;throw new Error('test provider failure');}},quotaLimits:limits,matchPort:createNullMatchIngredientPort(),normalize:async()=>({ok:true,normalizedKey:'synthetic.jpg'}),recordResult:(job,record)=>recordResult(pool,job,record)});
  expect(out.failureReason).toBe('provider_unavailable');expect(calls).toBe(1);expect((await budget(d.sessionId)).used).toBe(1);expect(Number((await pool.query(`SELECT used FROM scan_quota_counter WHERE scope='global' AND day=$1`,[moscowDay(new Date())])).rows[0]!.used)).toBe(1);
 });
 it('keeps a useful primary result when the last Free attempt cannot fund automatic clarification',async()=>{
  const d=await device();for(let i=0;i<9;i++)await charge(d.sessionId);const posted=await upload(d.token);expect(posted.statusCode).toBe(202);const id=posted.json().data.scan_id as string;
  await pool.query('UPDATE recognition SET lease_fence=1 WHERE id=$1',[id]);let calls=0;
  const provider=createFakeModelProvider({confidenceOverride:()=>{calls++;return 0.3;}});
  const out=await recognizeScan({id,fence:1,photoId:null,deviceSessionId:d.sessionId,createdAt:new Date()},{pool,logger,provider,quotaLimits:limits,matchPort:{async match(items){return items.map(item=>({foodItemId:'fixture-rice',portionG:item.massG,sourceSnapshot:RICE_SNAPSHOT}));}},normalize:async()=>({ok:true,normalizedKey:'synthetic.jpg'}),recordResult:(job,record)=>recordResult(pool,job,record)});
  expect(out.status).toBe('done');expect(out.failureReason).toBe('quota_exhausted_escalation');expect(calls).toBe(1);expect((await budget(d.sessionId)).used).toBe(10);
 });
 it('rechecks email account activity after waiting for the budget lock and never merges into an erasing account',async()=>{
  const owner=await device();const created=await confirmedRegistration(app,captures,'trial-lock@example.invalid','only-a-test-password',owner.token);expect(created.statusCode).toBe(201);
  const account=(await pool.query(`SELECT account_id FROM device_session WHERE id=$1`,[owner.sessionId])).rows[0]!.account_id;
  const newcomer=await device('192.0.2.61');const blocker=await pool.connect();await blocker.query('BEGIN');await lockScanBudget(blocker);
  const pending=app.inject({method:'POST',url:'/api/v1/auth/login',headers:cookie(newcomer.token),payload:{email:'trial-lock@example.invalid',password:'only-a-test-password'}}).then(response=>response);
  try{let waiting=false;for(let i=0;i<300;i++){const rows=await pool.query(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name='n4-tests-lifetime-trial' AND wait_event_type='Lock'`);if(rows.rows[0]!.n>0){waiting=true;break;}await new Promise(r=>setTimeout(r,10));}expect(waiting).toBe(true);await blocker.query(`UPDATE account SET status='erasing',deletion_requested_at=now() WHERE id=$1`,[account]);}
  finally{await blocker.query('COMMIT');blocker.release();}
  expect((await pending).statusCode).toBe(409);expect((await pool.query('SELECT account_id FROM device_session WHERE id=$1',[newcomer.sessionId])).rows[0]!.account_id).toBeNull();
 });
 it('rolls back trial, receipts, daily guards and DB/photo rows when global guard refuses or S3 fails',async()=>{
  const d=await device();await budget(d.sessionId);
  await pool.query(`INSERT INTO scan_quota_counter(scope,scope_key,day,used,"limit") VALUES('global','all',$1,3000,3000)`,[moscowDay(new Date())]);
  const response=await upload(d.token);expect(response.statusCode).toBe(429);expect(response.json().error).toMatchObject({code:'quota_exhausted',details:{quota_kind:'global_daily',scope:'global',limit:3000}});
  expect((await budget(d.sessionId)).used).toBe(0);expect(removed).toHaveLength(1);expect(objects.size).toBe(0);
  for(const table of ['photo','recognition','free_trial_charge','scan_quota_receipt'])expect(Number((await pool.query(`SELECT count(*) FROM ${table}`)).rows[0]!.count)).toBe(0);
  expect(Number((await pool.query(`SELECT count(*) FROM scan_quota_counter WHERE scope='user'`)).rows[0]!.count)).toBe(0);
  failPut=true;expect((await upload(d.token)).statusCode).toBe(503);expect((await budget(d.sessionId)).used).toBe(0);
 });
 it('retains the opaque trial count through erasure while clearing account and receipt personal links',async()=>{
  const d=await device();const id=await login(d.token);await charge(d.sessionId);
  const budgetId=(await budget(d.sessionId)).id;
  expect((await app.inject({method:'DELETE',url:'/api/v1/account',headers:cookie(d.token),payload:{confirm:true,scope:'erase_all'}})).statusCode).toBe(200);
  expect((await runErasureJob({pool,logger,photoStore:{async purgeObject(){}}})).erased).toBe(1);
  const account=(await pool.query('SELECT free_trial_budget_id FROM account WHERE id=$1',[id])).rows[0];expect(account.free_trial_budget_id).toBeNull();
  expect((await budget(d.sessionId))).toMatchObject({id:budgetId,used:1});
  const receipt=(await pool.query('SELECT device_session_id,recognition_id FROM scan_quota_receipt')).rows[0];expect(receipt).toEqual({device_session_id:null,recognition_id:null});
 });
 it('imports only identifiable certain Free UUID counters, excludes IP/paid/ambiguous days and marks unknown coverage',async()=>{
  const db=await pool.connect();try{await db.query('BEGIN');
   await db.query('ALTER TABLE account DROP COLUMN free_trial_budget_id; ALTER TABLE device_session DROP COLUMN free_trial_budget_id; ALTER TABLE recognition DROP COLUMN quota_details; DROP TABLE scan_quota_daily_charge,free_trial_charge,scan_quota_receipt,free_trial_budget');
   const free=(await db.query(`INSERT INTO device_session(cookie_token_hash,ip_prefix,anonymous_diary_expires_at) VALUES('free-import','203.0.113.0/24',now()+interval '7 days') RETURNING id`)).rows[0]!.id;
   const owner=(await db.query(`INSERT INTO account(telegram_user_id) VALUES('950998') RETURNING id`)).rows[0]!.id;
   const oldDS=(await db.query(`INSERT INTO device_session(cookie_token_hash,ip_prefix,anonymous_diary_expires_at) VALUES('logged-out-import','192.0.2.0/24',now()+interval '7 days') RETURNING id`)).rows[0]!.id;
   const currentDS=(await db.query(`INSERT INTO device_session(cookie_token_hash,ip_prefix,anonymous_diary_expires_at,account_id) VALUES('current-import','192.0.3.0/24',now()+interval '7 days',$1) RETURNING id`,[owner])).rows[0]!.id;
   await db.query(`INSERT INTO recognition(device_session_id,account_id,status) VALUES($1,$2,'done'),($1,$2,'done')`,[oldDS,owner]);
   await db.query(`INSERT INTO scan_quota_counter(scope,scope_key,day,used,"limit") VALUES('user',$1,'2026-12-01',7,10)`,[oldDS]);
   const ambiguous=(await db.query(`INSERT INTO device_session(cookie_token_hash,ip_prefix,anonymous_diary_expires_at) VALUES('ambiguous-import','198.51.100.0/24',now()+interval '7 days') RETURNING id`)).rows[0]!.id;
   await db.query(`INSERT INTO scan_quota_counter(scope,scope_key,day,used,"limit") VALUES('user',$1,'2026-12-01',5,100)`,[ambiguous]);
   const paid=(await db.query(`INSERT INTO account(telegram_user_id) VALUES('950999') RETURNING id`)).rows[0]!.id;
   const paidDS=(await db.query(`INSERT INTO device_session(cookie_token_hash,ip_prefix,anonymous_diary_expires_at,account_id) VALUES('paid-import','198.51.100.0/24',now()+interval '7 days',$1) RETURNING id`,[paid])).rows[0]!.id;
   await db.query(`INSERT INTO subscription(account_id,status,price_minor,current_period_start,current_period_end,provider) VALUES($1,'active',100000,now()-interval '1 hour',now()+interval '30 days','fake')`,[paid]);
   await db.query(`INSERT INTO scan_quota_counter(scope,scope_key,day,used,"limit") VALUES('user',$1,'2026-12-01',3,10),('user',$1,'2026-12-02',2,10),('user','203.0.113.0/24','2026-12-01',10,10),('user',$2,'2026-12-01',4,10)`,[free,paidDS]);
   await db.query(await readFile(new URL('../../packages/db/migrations/017_lifetime_free_trial.sql',import.meta.url),'utf8'));
   const rows=await db.query(`SELECT ds.id,ds.free_trial_budget_id,b.used,b.historical_coverage_complete FROM device_session ds JOIN free_trial_budget b ON b.id=ds.free_trial_budget_id`);
   expect(rows.rows.find(r=>r.id===ambiguous)).toMatchObject({used:0,historical_coverage_complete:false});
   expect(rows.rows.find(r=>r.id===oldDS)).toMatchObject({used:7,historical_coverage_complete:true});
   expect(rows.rows.find(r=>r.id===currentDS)).toMatchObject({used:7,historical_coverage_complete:true,free_trial_budget_id:rows.rows.find(r=>r.id===oldDS).free_trial_budget_id});
   expect(rows.rows.find(r=>r.id===free)).toMatchObject({used:5,historical_coverage_complete:true});expect(rows.rows.find(r=>r.id===paidDS)).toMatchObject({used:0,historical_coverage_complete:false});
  }finally{await db.query('ROLLBACK');db.release();}
 });
});
