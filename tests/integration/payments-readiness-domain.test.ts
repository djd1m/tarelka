import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createPool, withTransaction, type DbPool } from '@n4/db';
import { appDatabaseUrl, assertTestDatabase, migratedPool, truncateAll } from '../helpers/db.js';
import { admitPaymentDispatch, bindPaymentProviderId, createOrReusePaymentIntent, finishPaymentDispatch, queuePaymentDispatch,
  readPartnerReviewBalance, recordVerifiedPaymentRefund, scrubPaymentDispatchForErasure,
  type CreatePaymentIntentInput, type DispatchDeadline, type ExactRefund, type PaymentIdentity } from '../../packages/db/src/billing/payments-readiness/index.js';
let pool: DbPool, appPool: DbPool;
const identity: PaymentIdentity = { provider:'yookassa',environment:'test',merchantId:'12345' };
const deadline = (ms=5000): DispatchDeadline => { const now=performance.now(); return { startedAtMonotonicMs:now,deadlineMonotonicMs:now+ms }; };
beforeAll(async () => { pool=await migratedPool('n4-pay-domain'); assertTestDatabase(appDatabaseUrl()); appPool=createPool({ databaseUrl:appDatabaseUrl(),applicationName:'n4-pay-domain-app',max:10 }); });
afterAll(async () => { await appPool?.end(); await pool?.end(); });
beforeEach(async () => { await truncateAll(pool); });
async function account(): Promise<string> { return (await pool.query<{id:string}>('INSERT INTO account(telegram_user_id) VALUES($1) RETURNING id',[randomUUID()])).rows[0]!.id; }
function input(accountId: string, key='checkout-1', email='Buyer@example.com'): CreatePaymentIntentInput {
  const id=randomUUID();
  return { id,accountId,idempotencyKey:key,priceMinor:1000,identity,purchase:{ periodDays:30,description:'Тарелка Pro',
    receipt:{version:1,email,solution:'yoo_receipt',vatCode:1,paymentSubject:'service',paymentMode:'full_payment',internet:true},
    returnUrl:`https://example.com/pro/return?intent=${id}`,providerRequestVersion:1,
    providerRequestBytes:new TextEncoder().encode(JSON.stringify({fixture:'full-provider-body-owned-by-P2',email})) } };
}
async function waitForAccountWaiters(count: number): Promise<void> {
  const end=performance.now()+3000;
  while (performance.now()<end) {
    const result=await pool.query<{n:string}>(`SELECT count(*)::text AS n FROM pg_stat_activity
      WHERE datname=current_database() AND application_name='n4-pay-domain-app' AND wait_event_type='Lock'
        AND query LIKE '%payment_dispatch_epoch%'`);
    if (Number(result.rows[0]!.n)>=count) return;
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  throw new Error('real PostgreSQL account lock contention was not observed');
}
async function seededPayment() {
  const accountId=await account(), purchase=input(accountId);
  await createOrReusePaymentIntent(appPool,purchase);
  const paymentId=(await pool.query<{id:string}>(`INSERT INTO payment(account_id,provider,provider_payment_id,environment,merchant_id,intent_id,
    gross_minor,fee_minor,net_minor,status,paid_at,fulfillment_state,refund_state,refund_total_minor,receipt_registration)
    VALUES($1,'yookassa',$2,'test','12345',$3,1000,0,1000,'succeeded',now(),'granted','none',0,'unknown') RETURNING id`,[accountId,randomUUID(),purchase.id])).rows[0]!.id;
  const providerPaymentId=(await pool.query<{provider_payment_id:string}>('SELECT provider_payment_id FROM payment WHERE id=$1',[paymentId])).rows[0]!.provider_payment_id;
  const refund=(id: string,amount: number): ExactRefund=>({identity,providerRefundId:id,providerPaymentId,amountMinor:amount,refundedAt:'2026-12-09T12:34:56.123456Z',receiptRegistration:'unknown'});
  return {accountId,purchase,paymentId,refund};
}
it('P1 same-key and different-key contenders really wait on account and create one immutable TG/no-email purchase',async()=>{
  const accountId=await account(), original=input(accountId), blocker=await pool.connect();
  await blocker.query('BEGIN'); await blocker.query('SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE',[accountId]);
  const first=createOrReusePaymentIntent(appPool,original), second=createOrReusePaymentIntent(appPool,{...original,id:original.id});
  await waitForAccountWaiters(2); await blocker.query('COMMIT'); blocker.release();
  const outcomes=await Promise.all([first,second]);
  expect(outcomes.map(x=>x.kind).sort()).toEqual(['created','reused']);
  const changedOffer=input(accountId,original.idempotencyKey);
  await expect(createOrReusePaymentIntent(appPool,{...changedOffer,priceMinor:2000,purchase:{...changedOffer.purchase,periodDays:90,description:'Changed offer',receipt:{...changedOffer.purchase.receipt,vatCode:2 as any},providerRequestBytes:new TextEncoder().encode('{"changed":true}')}})).resolves.toMatchObject({kind:'reused',intent:{id:original.id,priceMinor:1000,periodDays:30}});
  const stored=(await pool.query('SELECT provider_request_bytes,return_url,receipt_snapshot FROM payment_intent WHERE id=$1',[original.id])).rows[0];
  expect(stored?.provider_request_bytes).toEqual(Buffer.from(original.purchase.providerRequestBytes)); expect(stored?.return_url).toBe(original.purchase.returnUrl);
  await expect(createOrReusePaymentIntent(appPool,input(accountId,original.idempotencyKey,'Other@example.com'))).rejects.toMatchObject({code:'idempotency_conflict'});
  expect((await pool.query('SELECT email,email_verified_at FROM account WHERE id=$1',[accountId])).rows[0]).toEqual({email:null,email_verified_at:null});
  const anotherAccount=await account(), a=input(anotherAccount,'a'),b=input(anotherAccount,'b'), gate=await pool.connect();
  await gate.query('BEGIN');await gate.query('SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE',[anotherAccount]);
  const races=[createOrReusePaymentIntent(appPool,a),createOrReusePaymentIntent(appPool,b)].map(p=>p.then(value=>({value}),error=>({error})));
  await waitForAccountWaiters(2);await gate.query('COMMIT');gate.release();
  const results=await Promise.all(races);
  expect(results.filter(x=>'value'in x)).toHaveLength(1);expect(results.filter(x=>'error'in x)).toMatchObject([{error:{code:'intent_pending'}}]);
});
it('P1 SQL snapshot immutability and one-open uniqueness reject bypasses, including NULL external shop',async()=>{
  const accountId=await account(), purchase=input(accountId);await createOrReusePaymentIntent(appPool,purchase);
  for(const sql of [`UPDATE payment_intent SET price_minor=price_minor+1 WHERE id=$1`,`UPDATE payment_intent SET return_url='https://evil.example' WHERE id=$1`,`UPDATE payment_intent SET provider_request_bytes=convert_to('{}','UTF8') WHERE id=$1`,`UPDATE payment_intent SET merchant_id='999' WHERE id=$1`]) await expect(appPool.query(sql,[purchase.id])).rejects.toMatchObject({code:'23514'});
  await expect(pool.query(`INSERT INTO payment_intent(account_id,idempotency_key,price_minor,snapshot_version,provider,environment)
    VALUES($1,'incomplete',1000,1,'yookassa','test')`,[await account()])).rejects.toMatchObject({code:'23514'});
  await expect(pool.query(`INSERT INTO payment_intent(account_id,idempotency_key,price_minor,snapshot_version,provider,environment,merchant_id,
    period_days,description,receipt_snapshot,return_url,provider_request_version,provider_request_bytes,request_fingerprint)
    SELECT account_id,'another',price_minor,snapshot_version,provider,environment,merchant_id,period_days,description,receipt_snapshot,return_url,provider_request_version,provider_request_bytes,request_fingerprint FROM payment_intent WHERE id=$1`,[purchase.id])).rejects.toMatchObject({code:'23505'});
  await expect(pool.query(`INSERT INTO payment_intent(account_id,idempotency_key,price_minor,snapshot_version,provider,environment,merchant_id,period_days,description,receipt_snapshot,return_url,provider_request_version,provider_request_bytes,request_fingerprint)
    SELECT $2,'wrong-profile',price_minor,snapshot_version,provider,environment,merchant_id,period_days,description,receipt_snapshot||'{"vatCode":2}'::jsonb,return_url,provider_request_version,provider_request_bytes,request_fingerprint FROM payment_intent WHERE id=$1`,[purchase.id,await account()])).rejects.toMatchObject({code:'23514'});
});
it('P1 erase wins actual account-lock admission wait: no material returned; snapshot/queued claim scrub irreversibly',async()=>{
  const accountId=await account(),purchase=input(accountId);await createOrReusePaymentIntent(appPool,purchase);
  const claim=await queuePaymentDispatch(appPool,{accountId,intentId:purchase.id,identity});
  const eraser=await pool.connect();await eraser.query('BEGIN');await eraser.query('SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE',[accountId]);
  const admission=admitPaymentDispatch(appPool,{claim,identity,deadline:deadline()}).then(value=>({value}),error=>({error}));
  await waitForAccountWaiters(1);
  await scrubPaymentDispatchForErasure(eraser,accountId);await eraser.query(`UPDATE account SET status='erasing' WHERE id=$1`,[accountId]);await eraser.query('COMMIT');eraser.release();
  expect(await admission).toMatchObject({error:{code:'account_erasing'}});
  const row=(await pool.query('SELECT receipt_snapshot,provider_request_bytes,request_fingerprint FROM payment_intent WHERE id=$1',[purchase.id])).rows[0];
  expect(row?.receipt_snapshot).not.toHaveProperty('email');expect(row?.provider_request_bytes).toBeNull();expect(row?.request_fingerprint).toBeNull();
  expect((await pool.query('SELECT state,terminal_outcome FROM payment_dispatch_attempt WHERE id=$1',[claim.attemptId])).rows[0]).toEqual({state:'canceled',terminal_outcome:'erased'});
  await expect(appPool.query(`UPDATE payment_intent SET receipt_snapshot=receipt_snapshot||'{"email":"Buyer@example.com"}'::jsonb WHERE id=$1`,[purchase.id])).rejects.toMatchObject({code:'23514'});
  await expect(queuePaymentDispatch(appPool,{accountId,intentId:purchase.id,identity})).rejects.toMatchObject({code:'account_erasing'});
});
it('P1 admission-first keeps only one causal bounded material return; no durable-token reconstruction or next erase retry',async()=>{
  const accountId=await account(),purchase=input(accountId);await createOrReusePaymentIntent(appPool,purchase);
  const claim=await queuePaymentDispatch(appPool,{accountId,intentId:purchase.id,identity});
  const admissions=await Promise.allSettled([admitPaymentDispatch(appPool,{claim,identity,deadline:deadline()}),admitPaymentDispatch(appPool,{claim,identity,deadline:deadline()})]);
  const fulfilled=admissions.filter((r):r is PromiseFulfilledResult<Awaited<ReturnType<typeof admitPaymentDispatch>>>=>r.status==='fulfilled');expect(fulfilled).toHaveLength(1);
  expect(fulfilled[0]!.value.providerRequestBytes).toEqual(purchase.purchase.providerRequestBytes);
  const timing=(await pool.query<{duration:number}>(`SELECT extract(epoch FROM expires_at-admitted_at)*1000 AS duration FROM payment_dispatch_attempt WHERE id=$1`,[claim.attemptId])).rows[0]!;
  expect(Number(timing.duration)).toBeGreaterThan(0);expect(Number(timing.duration)).toBeLessThanOrEqual(5000);
  await withTransaction(pool,async client=>{await scrubPaymentDispatchForErasure(client,accountId);await client.query(`UPDATE account SET status='erasing' WHERE id=$1`,[accountId]);});
  expect((await pool.query('SELECT state FROM payment_dispatch_attempt WHERE id=$1',[claim.attemptId])).rows[0]?.state).toBe('admitted');
  await expect(admitPaymentDispatch(appPool,{claim,identity,deadline:deadline()})).rejects.toMatchObject({code:'account_erasing'});
  await withTransaction(pool,client=>bindPaymentProviderId(client,{accountId,intentId:purchase.id,identity,providerPaymentId:'late-financial-id'}));
  expect((await pool.query('SELECT provider_payment_id,provider_request_bytes,request_fingerprint FROM payment_intent WHERE id=$1',[purchase.id])).rows[0]).toEqual({provider_payment_id:'late-financial-id',provider_request_bytes:null,request_fingerprint:null});
});
it('P1 stale epoch/generation and spent admission budget refuse without admitted state',async()=>{
  const accountId=await account(),purchase=input(accountId);await createOrReusePaymentIntent(appPool,purchase);
  const first=await queuePaymentDispatch(appPool,{accountId,intentId:purchase.id,identity}),second=await queuePaymentDispatch(appPool,{accountId,intentId:purchase.id,identity});
  await expect(admitPaymentDispatch(appPool,{claim:first,identity,deadline:deadline()})).rejects.toMatchObject({code:'stale_dispatch_claim'});
  const spent=performance.now()-10;await expect(admitPaymentDispatch(appPool,{claim:second,identity,deadline:{startedAtMonotonicMs:spent-10,deadlineMonotonicMs:spent}})).rejects.toMatchObject({code:'dispatch_budget_expired'});
  await pool.query('UPDATE account SET payment_dispatch_epoch=payment_dispatch_epoch+1 WHERE id=$1',[accountId]);
  await expect(admitPaymentDispatch(appPool,{claim:second,identity,deadline:deadline()})).rejects.toMatchObject({code:'stale_dispatch_claim'});
  expect((await pool.query(`SELECT count(*)::int AS n FROM payment_dispatch_attempt WHERE state='admitted'`)).rows[0]?.n).toBe(0);
});
it('P1 original 23h cutoff refuses unknown create, while bound ID remains financial evidence after24h',async()=>{
  const accountId=await account(),purchase=input(accountId);await createOrReusePaymentIntent(appPool,purchase);
  // Synthetic INSERT establishes old immutable creation time; no UPDATE bypass.
  const oldAccount=await account(),oldId=randomUUID();
  await pool.query(`INSERT INTO payment_intent(id,created_at,account_id,idempotency_key,price_minor,snapshot_version,provider,environment,merchant_id,
    period_days,description,receipt_snapshot,return_url,provider_request_version,provider_request_bytes,request_fingerprint)
    SELECT $2,clock_timestamp()-interval '23 hours 1 minute',$3,'old',price_minor,snapshot_version,provider,environment,merchant_id,
    period_days,description,receipt_snapshot,return_url,provider_request_version,provider_request_bytes,request_fingerprint FROM payment_intent WHERE id=$1`,[purchase.id,oldId,oldAccount]);
  await expect(queuePaymentDispatch(appPool,{accountId:oldAccount,intentId:oldId,identity})).rejects.toMatchObject({code:'payment_reconciliation_required'});
  const boundAccount=await account(),boundId=randomUUID();
  await pool.query(`INSERT INTO payment_intent(id,created_at,account_id,idempotency_key,price_minor,snapshot_version,provider,environment,merchant_id,period_days,description,receipt_snapshot,return_url,provider_request_version,provider_request_bytes,request_fingerprint)
    SELECT $2,clock_timestamp()-interval '25 hours',$3,'old-bound',price_minor,snapshot_version,provider,environment,merchant_id,period_days,description,receipt_snapshot,return_url,provider_request_version,provider_request_bytes,request_fingerprint FROM payment_intent WHERE id=$1`,[purchase.id,boundId,boundAccount]);
  await withTransaction(pool,client=>bindPaymentProviderId(client,{accountId:boundAccount,intentId:boundId,identity,providerPaymentId:'known-after-24h'}));
  await expect(queuePaymentDispatch(appPool,{accountId:boundAccount,intentId:boundId,identity})).rejects.toMatchObject({code:'provider_payment_known'});
  const claim=await queuePaymentDispatch(appPool,{accountId,intentId:purchase.id,identity});await admitPaymentDispatch(appPool,{claim,identity,deadline:deadline()});await finishPaymentDispatch(appPool,claim,'unknown');
  const retry=await queuePaymentDispatch(appPool,{accountId,intentId:purchase.id,identity});expect(BigInt(retry.generation)).toBeGreaterThan(BigInt(claim.generation));
});
it('P1 waiting SQL consumes original short budget and cannot leave an admitted claim',async()=>{
  const accountId=await account(),purchase=input(accountId);await createOrReusePaymentIntent(appPool,purchase);const claim=await queuePaymentDispatch(appPool,{accountId,intentId:purchase.id,identity});
  const gate=await pool.connect();await gate.query('BEGIN');await gate.query('SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE',[accountId]);
  try { await expect(admitPaymentDispatch(appPool,{claim,identity,deadline:deadline(80)})).rejects.toBeDefined(); }
  finally {await gate.query('ROLLBACK');gate.release();}
  expect((await pool.query('SELECT state FROM payment_dispatch_attempt WHERE id=$1',[claim.attemptId])).rows[0]?.state).toBe('queued');
});
it('P1 waiting for a pool slot consumes original budget and releases a late connection without admission',async()=>{
  const accountId=await account(),purchase=input(accountId);await createOrReusePaymentIntent(appPool,purchase);const claim=await queuePaymentDispatch(appPool,{accountId,intentId:purchase.id,identity});
  const bounded=createPool({databaseUrl:appDatabaseUrl(),applicationName:'n4-pay-domain-bounded',max:1});const held=await bounded.connect();
  try {const started=performance.now();await expect(admitPaymentDispatch(bounded,{claim,identity,deadline:deadline(80)})).rejects.toMatchObject({code:'dispatch_budget_expired'});expect(performance.now()-started).toBeLessThan(500);}
  finally {held.release();await bounded.end();}
  expect((await pool.query('SELECT state FROM payment_dispatch_attempt WHERE id=$1',[claim.attemptId])).rows[0]?.state).toBe('queued');
});
it('P1 exact concurrent partial/refund duplicates full out-of-order preserve rights and rollback conflicting or over-total facts',async()=>{
  const {accountId,paymentId,refund}=await seededPayment();
  const record=(r:ExactRefund)=>withTransaction(appPool,client=>recordVerifiedPaymentRefund(client,{accountId,paymentId,refund:r}));
  const gate=await pool.connect();await gate.query('BEGIN');await gate.query('SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE',[accountId]);
  const pending=[record(refund('r2',200)),record(refund('r1',100)),record(refund('r1',100))];await waitForAccountWaiters(3);await gate.query('COMMIT');gate.release();
  const settled=await Promise.allSettled(pending);expect(settled.filter(x=>x.status==='rejected')).toEqual([]);const outcomes=settled.filter((x):x is PromiseFulfilledResult<Awaited<ReturnType<typeof record>>>=>x.status==='fulfilled').map(x=>x.value);expect(outcomes.filter(x=>x.kind==='recorded')).toHaveLength(2);expect(outcomes.filter(x=>x.kind==='duplicate')).toHaveLength(1);
  const partial=(await pool.query('SELECT status,fulfillment_state,refund_state,refund_total_minor,needs_review,refund_version FROM payment WHERE id=$1',[paymentId])).rows[0];
  expect(partial).toMatchObject({status:'succeeded',fulfillment_state:'granted',refund_state:'partial',refund_total_minor:300,needs_review:true});
  await expect(record({...refund('r1',101)})).rejects.toMatchObject({code:'refund_verification_conflict'});
  await expect(record(refund('too-much',701))).rejects.toMatchObject({code:'refund_over_total'});
  expect((await pool.query('SELECT count(*)::int AS n FROM payment_refund WHERE payment_id=$1',[paymentId])).rows[0]?.n).toBe(2);
  expect((await record(refund('r3',700))).state).toBe('full');
  expect((await pool.query('SELECT status,refund_total_minor FROM payment WHERE id=$1',[paymentId])).rows[0]).toEqual({status:'refunded',refund_total_minor:1000});
  await expect(appPool.query(`UPDATE payment SET status='succeeded' WHERE id=$1`,[paymentId])).rejects.toMatchObject({code:'23514'});
  await expect(appPool.query('UPDATE payment_refund SET amount_minor=1 WHERE payment_id=$1',[paymentId])).rejects.toMatchObject({code:'23514'});
  expect((await pool.query('SELECT count(*)::int AS n FROM commission_entry')).rows[0]?.n).toBe(0);
  const exact=await seededPayment();const nano={...exact.refund('nanoseconds',1),refundedAt:'2026-12-09T12:34:56.123456789Z'};
  await withTransaction(appPool,client=>recordVerifiedPaymentRefund(client,{accountId:exact.accountId,paymentId:exact.paymentId,refund:nano}));
  expect((await pool.query('SELECT provider_refunded_at FROM payment_refund WHERE provider_refund_id=$1',['nanoseconds'])).rows[0]?.provider_refunded_at).toBe(nano.refundedAt);
});
it('P1 shared payout/CSV balance holds only remaining matured affected accrual and reopens on new refund version',async()=>{
  const {accountId,paymentId,refund}=await seededPayment();
  const partnerId=(await pool.query<{id:string}>(`INSERT INTO partner(account_id,display_name,contact) VALUES($1,'Synthetic partner','fixture') RETURNING id`,[await account()])).rows[0]!.id;
  await pool.query(`INSERT INTO commission_entry(partner_id,payment_id,kind,amount_minor,available_at)
    VALUES($1,$2,'accrual',500,now()-interval '1 day'),($1,$2,'clawback',-100,now())`,[partnerId,paymentId]);
  const recorded=await withTransaction(appPool,client=>recordVerifiedPaymentRefund(client,{accountId,paymentId,refund:refund('r1',100)}));
  await withTransaction(appPool,async client=>{
    await client.query('SELECT id FROM partner WHERE id=$1 FOR UPDATE',[partnerId]);
    expect(await readPartnerReviewBalance(client,partnerId,new Date())).toEqual({historicalBalanceMinor:400,maturedBalanceMinor:400,heldForReviewMinor:400,payableMinor:0});
  });
  await pool.query('UPDATE payment SET resolved_refund_version=$2 WHERE id=$1',[paymentId,recorded.refundVersion]);
  await withTransaction(appPool,async client=>expect(await readPartnerReviewBalance(client,partnerId,new Date())).toMatchObject({heldForReviewMinor:0,payableMinor:400}));
  await withTransaction(appPool,client=>recordVerifiedPaymentRefund(client,{accountId,paymentId,refund:refund('r2',100)}));
  await withTransaction(appPool,async client=>expect(await readPartnerReviewBalance(client,partnerId,new Date())).toMatchObject({heldForReviewMinor:400,payableMinor:0}));
  // Duplicate old refund cannot clear this newer unresolved version.
  await withTransaction(appPool,client=>recordVerifiedPaymentRefund(client,{accountId,paymentId,refund:refund('r1',100)}));
  await withTransaction(appPool,async client=>expect(await readPartnerReviewBalance(client,partnerId,new Date())).toMatchObject({heldForReviewMinor:400}));
});

it('P1 full remote identity scopes uniqueness, nullable fee stays unknown, and legacy rows cannot acquire provenance',async()=>{
  const a=await account(), payId=randomUUID();
  const put=(environment:string|null,merchant:string|null,remoteId:string)=>pool.query(`INSERT INTO payment(id,account_id,provider,provider_payment_id,environment,merchant_id,gross_minor,fee_minor,net_minor,status,paid_at)
    VALUES($1,$2,'yookassa',$3,$4,$5,1000,NULL,NULL,'succeeded',now()) RETURNING id,fee_minor,net_minor`,[randomUUID(),a,remoteId,environment,merchant]);
  expect((await put('test','123','same-id')).rows[0]).toMatchObject({fee_minor:null,net_minor:null});
  await put('live','123','same-id');await put('test','456','same-id');await put(null,null,'same-id');
  await expect(put('test','123','same-id')).rejects.toMatchObject({code:'23505'});
  await expect(put(null,null,'same-id')).rejects.toMatchObject({code:'23505'});
  await expect(put('test',null,payId)).rejects.toMatchObject({code:'23514'});
  await expect(pool.query(`UPDATE payment SET environment='test',merchant_id='123' WHERE environment IS NULL`)).rejects.toMatchObject({code:'23514'});
});
it('P1 audited resolutions allow bounded append-only deltas and reject wrong accrual/payment/amount links',async()=>{
  const {accountId,paymentId,refund}=await seededPayment();
  const partnerId=(await pool.query<{id:string}>(`INSERT INTO partner(display_name,contact) VALUES('Synthetic','fixture') RETURNING id`)).rows[0]!.id;
  const accrualId=(await pool.query<{id:string}>(`INSERT INTO commission_entry(partner_id,payment_id,kind,amount_minor,available_at) VALUES($1,$2,'accrual',500,now()) RETURNING id`,[partnerId,paymentId])).rows[0]!.id;
  const observed=await withTransaction(appPool,client=>recordVerifiedPaymentRefund(client,{accountId,paymentId,refund:refund('reviewed',100)}));
  const resolve=async(previous:number,target:number,key:string)=>{
    const row=(await appPool.query<{id:string}>(`INSERT INTO refund_resolution(payment_id,refund_version,idempotency_key,canonical_request_hash,
      original_accrual_id,original_accrual_minor,previous_target_minor,target_clawback_minor,entitlement_action,actor_account_id,evidence_ref)
      VALUES($1,$2,$3,$4,$5,500,$6,$7,'preserve',$8,'owner:review-1') RETURNING id`,[paymentId,observed.refundVersion,key,'a'.repeat(64),accrualId,previous,target,accountId])).rows[0]!;
    return row.id;
  };
  await expect(resolve(100,99,'decrease')).rejects.toMatchObject({code:'23514'});
  await expect(resolve(100,501,'over')).rejects.toMatchObject({code:'23514'});
  const first=await resolve(0,100,'one');
  const append=(resolutionId:string,amount:number)=>appPool.query(`INSERT INTO commission_entry(partner_id,payment_id,kind,amount_minor,available_at,resolution_id) VALUES($1,$2,'clawback',$3,now(),$4)`,[partnerId,paymentId,amount,resolutionId]);
  await expect(append(first,-99)).rejects.toMatchObject({code:'23514'});await append(first,-100);await expect(append(first,-100)).rejects.toMatchObject({code:'23505'});
  const second=await resolve(100,200,'two');await append(second,-100);
  expect((await pool.query(`SELECT sum(amount_minor)::int AS balance FROM commission_entry WHERE payment_id=$1`,[paymentId])).rows[0]?.balance).toBe(300);
  await expect(appPool.query('UPDATE refund_resolution SET target_clawback_minor=300 WHERE id=$1',[second])).rejects.toMatchObject({code:'23514'});
  await expect(appPool.query('DELETE FROM refund_resolution WHERE id=$1',[second])).rejects.toMatchObject({code:'23514'});
});
it('P1 upgrade synthetic pre022 schema preserves all original row values, first-paid decision, and legacy uniqueness',async()=>{
  const migration010=await readFile(new URL('../../packages/db/migrations/010_subscription_and_commission.sql',import.meta.url),'utf8');
  const migration022=await readFile(new URL('../../packages/db/migrations/022_payments_readiness.sql',import.meta.url),'utf8');
  const client=await pool.connect();
  try {await client.query('BEGIN');await client.query(`CREATE SCHEMA payment_old_fixture;SET LOCAL search_path=payment_old_fixture,public;
    CREATE TABLE account(id uuid PRIMARY KEY);CREATE TABLE partner(id uuid PRIMARY KEY);`);
    await client.query(migration010);
    const a=randomUUID(),p=randomUUID(),s=randomUUID(),pay=randomUUID(),intent=randomUUID();
    await client.query('INSERT INTO account VALUES($1)',[a]);await client.query('INSERT INTO partner(id) VALUES($1)',[p]);
    await client.query(`INSERT INTO subscription(id,account_id,price_minor,current_period_start,current_period_end,provider,commission_partner_id)
      VALUES($1,$2,1000,now(),now()+interval '30 days','legacy',$3)`,[s,a,p]);
    await client.query(`INSERT INTO payment_intent(id,account_id,idempotency_key,price_minor) VALUES($1,$2,'old-key',1000)`,[intent,a]);
    await client.query(`INSERT INTO payment(id,subscription_id,account_id,provider,provider_payment_id,gross_minor,fee_minor,net_minor,status,paid_at)
      VALUES($1,$2,$3,'yookassa','old-id',1000,31,969,'succeeded',now())`,[pay,s,a]);
    await client.query(`INSERT INTO commission_entry(partner_id,payment_id,kind,amount_minor,available_at)
      VALUES($1,$2,'accrual',484,now()),($1,$2,'clawback',-100,now())`,[p,pay]);
    await client.query('CREATE TABLE partner_first_paid_attribution(account_id uuid,partner_id uuid,decision text)');await client.query(`INSERT INTO partner_first_paid_attribution VALUES($1,$2,'fixed')`,[a,p]);
    const tables=['account','subscription','payment_intent','payment','commission_entry','partner_first_paid_attribution'];
    const original=new Map<string,Record<string,unknown>[]>();
    for(const table of tables)original.set(table,(await client.query(`SELECT * FROM ${table} ORDER BY id`.replace('partner_first_paid_attribution ORDER BY id','partner_first_paid_attribution ORDER BY account_id'))).rows);
    await client.query(migration022);
    for(const table of tables){const previous=original.get(table)!;const columns=Object.keys(previous[0]!).join(',');expect((await client.query(`SELECT ${columns} FROM ${table} ORDER BY ${table==='partner_first_paid_attribution'?'account_id':'id'}`)).rows).toEqual(previous);}
    expect((await client.query('SELECT environment,intent_id,fulfillment_state,refund_state FROM payment')).rows[0]).toEqual({environment:null,intent_id:null,fulfillment_state:null,refund_state:null});
    await client.query('SAVEPOINT negative');await expect(client.query(`UPDATE payment SET environment='test',merchant_id='12345' WHERE id=$1`,[pay])).rejects.toMatchObject({code:'23514'});await client.query('ROLLBACK TO negative');
    await expect(client.query(`INSERT INTO commission_entry(partner_id,payment_id,kind,amount_minor,available_at) VALUES($1,$2,'clawback',-1,now())`,[p,pay])).rejects.toMatchObject({code:'23505'});
  }finally{await client.query('ROLLBACK');client.release();}
});
