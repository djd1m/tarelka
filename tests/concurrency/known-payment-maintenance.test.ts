import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type DbPool } from '@n4/db';
import { createLogger } from '@n4/shared';
import { startKnownPaymentMaintenance, MIN_PAYMENT_MAINTENANCE_INTERVAL_MS as INTERVAL,
  type KnownPaymentMaintenance } from '../../apps/api/src/billing/maintenance.js';
import { createFakePaymentProvider } from '../../apps/api/src/payments/fake.js';
import { createYooKassaProvider } from '../../apps/api/src/payments/yookassa.js';
import { serializePaymentPurchase } from '../../apps/api/src/payments/purchase.js';
import { FAKE_RECEIPT_PROFILE } from '../../apps/api/src/payments/receipt-config.js';
import { seedKnownPaymentPurchase } from '../helpers/payment-purchase.js';
import { migratedPool, truncateAll } from '../helpers/db.js';

let pool:DbPool;const loops:KnownPaymentMaintenance[]=[],closers:(()=>Promise<void>)[]=[];
const logger=createLogger({service:'known-payment-maintenance-test',sink:()=>undefined});
const deferred=()=>{let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r;});return {promise,resolve};};
beforeAll(async()=>{pool=await migratedPool('n4-known-payment-maintenance');});
beforeEach(async()=>{await truncateAll(pool);vi.useFakeTimers({toFake:['setInterval','clearInterval']});});
afterEach(async()=>{while(loops.length)await loops.pop()!.stop();while(closers.length)await closers.pop()!();vi.useRealTimers();});
afterAll(async()=>{await pool.end();});
async function actor(){return (await pool.query<{id:string}>("INSERT INTO account(telegram_user_id) VALUES($1) RETURNING id",[String(Math.floor(Math.random()*1e9))])).rows[0]!.id;}
function start(payments:ReturnType<typeof createFakePaymentProvider>,options:{limit?:number;concurrency?:number}={}){const loop=startKnownPaymentMaintenance({pool,payments,holdDays:14,logger},options);loops.push(loop);return loop;}
async function pass(payments:ReturnType<typeof createFakePaymentProvider>,options:{limit?:number;concurrency?:number}={}){const loop=start(payments,options);await vi.advanceTimersByTimeAsync(INTERVAL);await loop.stop();}
async function financialState(){return (await pool.query("SELECT id,status,current_period_start,current_period_end,failed_renewals,lease_fence,leased_until,lease_owner FROM subscription ORDER BY id")).rows;}

describe('Actual PostgreSQL known-ID maintenance replaces automatic renewal',()=>{
  it('expired active/past_due subscriptions create zero intents/payments/POSTs and retain their original financial history',async()=>{
    const payments=createFakePaymentProvider(),creates=vi.spyOn(payments,'createPayment'),admitted=vi.spyOn(payments,'createAdmittedPayment'),gets=vi.spyOn(payments,'getPayment');
    for(const status of ['active','past_due'])await pool.query(`INSERT INTO subscription(account_id,status,price_minor,current_period_start,current_period_end,provider)
      VALUES($1,$2,100000,clock_timestamp()-interval '31 days',clock_timestamp()-interval '1 minute','fake')`,[await actor(),status]);
    const before=await financialState();await pass(payments);
    expect(await financialState()).toEqual(before);expect(creates).not.toHaveBeenCalled();expect(admitted).not.toHaveBeenCalled();expect(gets).not.toHaveBeenCalled();
    expect((await pool.query('SELECT id FROM payment_intent')).rowCount).toBe(0);expect((await pool.query('SELECT id FROM payment')).rowCount).toBe(0);
  });
  it('one known payment grants once; unbound and legacy unknown intents never become a fresh provider purchase',async()=>{
    const payments=createFakePaymentProvider(),known=await seedKnownPaymentPurchase(pool,payments,await actor(),1000),unbound=await seedKnownPaymentPurchase(pool,payments,await actor(),1000);
    await pool.query('UPDATE payment_intent SET provider_payment_id=$2 WHERE id=$1',[known.id,known.remote.id]);
    await pool.query('INSERT INTO payment_intent(account_id,idempotency_key,price_minor) VALUES($1,$2,1000)',[await actor(),randomUUID()]);
    const creates=vi.spyOn(payments,'createPayment'),admitted=vi.spyOn(payments,'createAdmittedPayment'),gets=vi.spyOn(payments,'getPayment');
    await pass(payments);const before=await financialState();await pass(payments);
    expect(gets.mock.calls).toEqual([[known.remote.id]]);expect(creates).not.toHaveBeenCalled();expect(admitted).not.toHaveBeenCalled();expect(await financialState()).toEqual(before);
    expect((await pool.query('SELECT fulfillment_state FROM payment')).rows).toEqual([{fulfillment_state:'granted'}]);
    expect((await pool.query('SELECT status,provider_payment_id FROM payment_intent WHERE id=$1',[unbound.id])).rows[0]).toEqual({status:'created',provider_payment_id:null});
  });
  it('a blocked real GET keeps shutdown draining and does not overlap after multiple timer intervals',async()=>{
    const payments=createFakePaymentProvider(),known=await seedKnownPaymentPurchase(pool,payments,await actor(),1000),reached=deferred(),release=deferred();
    await pool.query('UPDATE payment_intent SET provider_payment_id=$2 WHERE id=$1',[known.id,known.remote.id]);
    const get=payments.getPayment.bind(payments);let gets=0;payments.getPayment=async id=>{gets++;reached.resolve();await release.promise;return get(id);};
    const loop=start(payments);await vi.advanceTimersByTimeAsync(INTERVAL);await reached.promise;
    try{await vi.advanceTimersByTimeAsync(INTERVAL*3);expect(gets).toBe(1);let drained=false;const stopped=loop.stop().then(()=>{drained=true;});
      await Promise.resolve();expect(drained).toBe(false);release.resolve();await stopped;expect(drained).toBe(true);
      expect((await pool.query('SELECT fulfillment_state FROM payment')).rows).toEqual([{fulfillment_state:'granted'}]);
      await vi.advanceTimersByTimeAsync(INTERVAL*3);expect(gets).toBe(1);
    }finally{release.resolve();await loop.stop();}
  });
  it('batch20/concurrency4 is enforced by actual in-flight GETs and the next pass reaches later known IDs',async()=>{
    const payments=createFakePaymentProvider();for(let i=0;i<25;i++){const known=await seedKnownPaymentPurchase(pool,payments,await actor(),1000);await pool.query('UPDATE payment_intent SET provider_payment_id=$2 WHERE id=$1',[known.id,known.remote.id]);}
    const get=payments.getPayment.bind(payments),release=deferred(),firstWave=deferred();let gets=0,active=0,maxActive=0;
    payments.getPayment=async id=>{gets++;active++;maxActive=Math.max(maxActive,active);if(active===4)firstWave.resolve();await release.promise;try{return await get(id);}finally{active--;}};
    const loop=start(payments);await vi.advanceTimersByTimeAsync(INTERVAL);await firstWave.promise;
    try{expect(gets).toBe(4);release.resolve();await loop.stop();expect(gets).toBe(20);expect(maxActive).toBe(4);
      await pass(payments);expect(gets).toBe(25);expect((await pool.query('SELECT id FROM payment')).rowCount).toBe(25);
      expect((await pool.query('SELECT count(*)::int AS n FROM payment_intent')).rows[0]!.n).toBe(25);
    }finally{release.resolve();await loop.stop();}
  });
  it('native maintenance sends only bounded GETs for a25hour known ID, registers receipt independently and never creates another charge',async()=>{
    const order=randomUUID(),providerId=randomUUID(),accountId=await actor(),requests:string[]=[];let receipt='pending';
    const server=createServer((req,res)=>{requests.push(req.method??'');res.setHeader('content-type','application/json');res.end(JSON.stringify({id:providerId,status:'succeeded',paid:true,test:true,
      recipient:{account_id:'123456'},amount:{value:'10.00',currency:'RUB'},income_amount:{value:'9.70',currency:'RUB'},metadata:{order_id:order},captured_at:new Date().toISOString(),receipt_registration:receipt}));});
    await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const address=server.address();if(!address||typeof address==='string')throw new Error('fixture_listener');
    closers.push(async()=>{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));});
    const payments=createYooKassaProvider({shopId:'123456',secretKey:'synthetic-local-only',testMode:true,receiptProfile:FAKE_RECEIPT_PROFILE,fetchImpl:async(url,init)=>{
      expect(new URL(String(url)).origin).toBe('https://api.yookassa.ru');expect(new URL(String(url)).pathname).toBe(`/v3/payments/${providerId}`);
      return fetch(`http://127.0.0.1:${address.port}${new URL(String(url)).pathname}`,init);}});
    const purchase=serializePaymentPurchase({orderId:order,amountMinor:1000,periodDays:30,description:'Synthetic old known purchase',appOrigin:'https://tarelka.test',receiptEmail:'fixture@example.test',profile:payments.receiptProfile});
    await pool.query(`INSERT INTO payment_intent(id,created_at,account_id,idempotency_key,price_minor,snapshot_version,provider,environment,merchant_id,provider_payment_id,period_days,description,receipt_snapshot,return_url,provider_request_version,provider_request_bytes,request_fingerprint)
      VALUES($1,clock_timestamp()-interval '25 hours',$2,$3,1000,1,'yookassa','test','123456',$4,30,$5,$6,$7,1,$8,$9)`,[order,accountId,randomUUID(),providerId,purchase.description,JSON.stringify(purchase.receipt),purchase.returnUrl,Buffer.from(purchase.providerRequestBytes),createHash('sha256').update(JSON.stringify(['billing-contact-v1','fixture@example.test'])).digest('hex')]);
    const run=async()=>{const loop=startKnownPaymentMaintenance({pool,payments,holdDays:14,logger});loops.push(loop);await vi.advanceTimersByTimeAsync(INTERVAL);await loop.stop();};
    await run();const before=await financialState();receipt='succeeded';await run();await run();
    expect(requests).toEqual(['GET','GET']);expect(await financialState()).toEqual(before);
    expect((await pool.query('SELECT receipt_registration,fulfillment_state FROM payment')).rows).toEqual([{receipt_registration:'succeeded',fulfillment_state:'granted'}]);
    expect((await pool.query('SELECT id FROM payment_intent')).rowCount).toBe(1);expect((await pool.query('SELECT id FROM payment_event')).rowCount).toBe(1);
  });
});
