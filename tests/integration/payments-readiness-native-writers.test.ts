import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { DbPool } from '@n4/db';
import { createLogger } from '@n4/shared';
import { buildServer } from '../../apps/api/src/server.js';
import { createYooKassaProvider } from '../../apps/api/src/payments/yookassa.js';
import type { ReadyPaymentProvider } from '../../apps/api/src/payments/provider.js';
import { FAKE_RECEIPT_PROFILE } from '../../apps/api/src/payments/receipt-config.js';
import { migratedPool, truncateAll } from '../helpers/db.js';
import { testApiConfig } from '../helpers/config.js';

let pool:DbPool;const apps:FastifyInstance[]=[],closers:(()=>Promise<void>)[]=[];
const origin='https://tarelka.test',logger=createLogger({service:'p3-native-fixture',sink:()=>undefined});
const defer=()=>{let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r;});return {promise,resolve};};
beforeAll(async()=>{pool=await migratedPool('n4-p3-native-writers');});
beforeEach(async()=>{await truncateAll(pool);});
afterEach(async()=>{while(closers.length)await closers.pop()!();while(apps.length)await apps.pop()!.close();});
afterAll(async()=>{await pool.end();});
async function actor(){const id=(await pool.query<{id:string}>("INSERT INTO account(telegram_user_id) VALUES('778880001') RETURNING id")).rows[0]!.id;
 const token=randomBytes(32).toString('base64url');await pool.query(`INSERT INTO device_session(account_id,cookie_token_hash,ip_prefix,anonymous_diary_expires_at)
 VALUES($1,$2,'198.18.35.0/24',clock_timestamp()+interval '7 days')`,[id,createHash('sha256').update(token).digest('hex')]);return {id,token};}
async function fixture(budget=5000){const requests:{method:string;bytes:Buffer;key:string}[]=[];
 const server=createServer(async(req,res)=>{const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));const bytes=Buffer.concat(chunks);
 requests.push({method:req.method??'',bytes,key:String(req.headers['idempotence-key']??'')});const body=JSON.parse(bytes.toString());
 res.setHeader('content-type','application/json');res.end(JSON.stringify({id:'2f3a1b4c-5d6e-4f70-8901-23456789abcd',status:'succeeded',paid:true,test:true,
 recipient:{account_id:'123456'},amount:body.amount,income_amount:{value:'970.00',currency:'RUB'},metadata:body.metadata,captured_at:new Date().toISOString(),receipt_registration:'pending'}));});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const address=server.address();if(!address||typeof address==='string')throw new Error('fixture_listener');
 closers.push(async()=>{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));});
 const provider=createYooKassaProvider({shopId:'123456',secretKey:'synthetic-local-only',testMode:true,receiptProfile:FAKE_RECEIPT_PROFILE,requestBudgetMs:budget,
 fetchImpl:async(url,init)=>{expect(new URL(String(url)).origin).toBe('https://api.yookassa.ru');return fetch(`http://127.0.0.1:${address.port}${new URL(String(url)).pathname}`,init);}});
 return {provider,requests};}
async function app(provider:ReadyPaymentProvider){const server=buildServer({pool,payments:provider,logger,config:testApiConfig({rateLimits:{mutatePerMinute:1000,readPerMinute:1000}})});await server.ready();apps.push(server);return server;}
const checkout=(server:FastifyInstance,token:string,key=randomUUID())=>server.inject({method:'POST',url:'/api/v1/subscription/checkout',cookies:{n4_session:token},headers:{origin},payload:{idempotency_key:key,receipt_email:'Buyer@example.test'}}).then(r=>r);
const erase=(server:FastifyInstance,token:string)=>server.inject({method:'DELETE',url:'/api/v1/account',cookies:{n4_session:token},payload:{scope:'erase_all',confirm:true}});
describe('Actual POST adapter counters across checkout/erase boundaries',()=>{
 it('erase after intent commit and before fresh admission produces zero actual HTTP POSTs',async()=>{
  const buyer=await actor(),f=await fixture(),reached=defer(),release=defer();
  const server=await app({...f.provider,prepareDispatch:async(...args)=>{reached.resolve();await release.promise;return f.provider.prepareDispatch(...args);}});
  const response=checkout(server,buyer.token);try{await reached.promise;expect((await pool.query('SELECT id FROM payment_intent')).rowCount).toBe(1);
   expect((await erase(server,buyer.token)).statusCode).toBe(200);release.resolve();const result=await response;expect(result.statusCode).toBe(409);expect(f.requests).toHaveLength(0);
   const row=(await pool.query('SELECT receipt_snapshot,provider_request_bytes,request_fingerprint FROM payment_intent')).rows[0]!;expect(row.provider_request_bytes).toBeNull();expect(row.request_fingerprint).toBeNull();expect(row.receipt_snapshot.email).toBeUndefined();
  }finally{release.resolve();await response;}
 });
 it('admission first permits its one original-budget POST but late success cannot restore contact, rights or redirect',async()=>{
  const buyer=await actor(),f=await fixture(),reached=defer(),release=defer();
  const server=await app({...f.provider,createAdmittedPayment:async token=>{reached.resolve();await release.promise;return f.provider.createAdmittedPayment(token);}});
  const response=checkout(server,buyer.token);try{await reached.promise;expect((await pool.query("SELECT id FROM payment_dispatch_attempt WHERE state='admitted'")).rowCount).toBe(1);
   expect((await erase(server,buyer.token)).statusCode).toBe(200);release.resolve();const result=await response;expect(result.statusCode,result.body).toBe(409);
   expect(f.requests).toHaveLength(1);expect(f.requests[0]!.method).toBe('POST');expect((await pool.query('SELECT id FROM subscription')).rowCount).toBe(0);
   expect((await pool.query('SELECT fulfillment_state,review_reason FROM payment')).rows).toEqual([{fulfillment_state:'blocked',review_reason:'account_inactive'}]);
   expect((await pool.query('SELECT receipt_snapshot,provider_request_bytes FROM payment_intent')).rows[0]!.receipt_snapshot.email).toBeUndefined();expect(result.body).not.toContain('redirect_url');expect(result.body).not.toContain('Buyer@example.test');
  }finally{release.resolve();await response;}
 });
 it('a delayed pre-invocation token cannot extend its original deadline or reach HTTP',async()=>{
  const buyer=await actor(),f=await fixture(500),reached=defer(),release=defer();
  const server=await app({...f.provider,createAdmittedPayment:async token=>{reached.resolve();await release.promise;return f.provider.createAdmittedPayment(token);}});
  const response=checkout(server,buyer.token);try{await reached.promise;await new Promise(r=>setTimeout(r,600));release.resolve();const result=await response;expect(result.statusCode).toBe(503);expect(f.requests).toHaveLength(0);
  }finally{release.resolve();await response;}
 });
});
