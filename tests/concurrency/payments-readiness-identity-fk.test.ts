import { createHash, createECDH, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createOrReusePaymentIntent, createPwaRepository, lockIdentityParticipants, lockScanBudget, withTransaction, type DbPool } from '@n4/db';
import { createLogger, type PwaOptInInput } from '@n4/shared';
import type { FastifyInstance } from 'fastify';
import { applyVerifiedPayment } from '../../apps/api/src/billing/application.js';
import { linkSessionToAccount } from '../../apps/api/src/auth/link-session-to-account.js';
import { buildServer } from '../../apps/api/src/server.js';
import { createFakePaymentProvider } from '../../apps/api/src/payments/fake.js';
import { serializePaymentPurchase } from '../../apps/api/src/payments/purchase.js';
import { sealPushSecret } from '../../apps/api/src/pwa/crypto.js';
import { syntheticPushConfig } from '../helpers/pwa-state.js';
import { migratedPool, truncateAll } from '../helpers/db.js';
import { testApiConfig } from '../helpers/config.js';

const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002';
const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
const deferred=()=>{let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r;});return {promise,resolve};};
const logger=createLogger({service:'p3-identity-fk',sink:()=>undefined});
let pool:DbPool;const apps:FastifyInstance[]=[];
beforeAll(async()=>{pool=await migratedPool('n4-p3-identity-fk');});
beforeEach(async()=>{await truncateAll(pool);});afterEach(async()=>{while(apps.length)await apps.pop()!.close();});afterAll(async()=>{await pool.end();});
async function session(account:string){const token=randomBytes(32).toString('base64url');const id=(await pool.query<{id:string}>(`INSERT INTO device_session(account_id,cookie_token_hash,ip_prefix,anonymous_diary_expires_at)
 VALUES($1,$2,'198.18.39.0/24',clock_timestamp()+interval '7 days') RETURNING id`,[account,hash(token)])).rows[0]!.id;return {id,token};}
async function binding(s:{id:string;token:string}){const cfg=syntheticPushConfig(),repo=createPwaRepository(pool,{sealSecret:(sub,id,gen)=>sealPushSecret(cfg,sub,id,gen)});
 const boot=await repo.bootstrap({sessionHash:hash(s.token),key:randomUUID(),requestHash:hash('{}')}),key=createECDH('prime256v1');key.generateKeys();
 const input:PwaOptInInput={expected_generation:1,confirm_rebind:false,subscription:{endpoint:`https://updates.push.services.mozilla.com/wpush/v1/${randomUUID()}`,expirationTime:null,keys:{p256dh:key.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}},
 preferences:{timezone:'Europe/Moscow',lunch:{enabled:true,time:'12:30'},dinner:{enabled:false,time:'19:00'},quiet:{start:'22:00',end:'09:00'},paused_until:null,show_remaining:true}};
 await repo.optIn({sessionHash:hash(s.token),installHash:hash(boot.issuedToken!),key:randomUUID(),requestHash:hash(JSON.stringify(input))},input);
 return (await pool.query<{id:string}>('SELECT id FROM pwa_installation WHERE install_token_hash=$1',[hash(boot.issuedToken!)])).rows[0]!.id;}
function observedPool(match:(text:string)=>boolean,held:ReturnType<typeof deferred>,release:ReturnType<typeof deferred>):DbPool{
 let used=false;return new Proxy(pool,{get(target,key){if(key==='connect')return async()=>{const client=await target.connect();return new Proxy(client,{get(t,k){const v=Reflect.get(t,k);if(k==='query')return async(...args:unknown[])=>{const result=await Reflect.apply(v,t,args);if(!used&&typeof args[0]==='string'&&match(args[0])){used=true;held.resolve();await release.promise;}return result;};return typeof v==='function'?v.bind(t):v;}});};const v=Reflect.get(target,key);return typeof v==='function'?v.bind(target):v;}});
}
async function waitLock(){for(let n=0;n<200;n++){if((await pool.query("SELECT 1 FROM pg_stat_activity WHERE application_name='n4-p3-identity-fk' AND wait_event_type='Lock'")).rowCount)return;await new Promise(r=>setTimeout(r,5));}throw new Error('actual_wait_missing');}
describe('Actual funded payment B notification A against PWA identity account locks',()=>{
 for(const change of ['link','erase']as const)for(const first of ['money','identity']as const){
  it(`${change}, ${first} first: both transactions progress with one funded grant and private binding outcome`,async()=>{
   await pool.query("INSERT INTO account(id,telegram_user_id) VALUES($1,'667700001'),($2,'667700002')",[A,B]);
   const sa=await session(A),sb=await session(B),payments=createFakePaymentProvider();
   const partner=(await pool.query<{id:string}>("INSERT INTO partner(display_name,contact,account_id) VALUES('Synthetic partner A','fixture@example.test',$1) RETURNING id",[A])).rows[0]!.id;
   const code=(await pool.query<{id:string}>("INSERT INTO partner_code(partner_id,code) VALUES($1,'P3CROSS') RETURNING id",[partner])).rows[0]!.id;
   await pool.query("INSERT INTO attribution(device_session_id,partner_code_id,status,source) VALUES($1,$2,'activated','explicit')",[sb.id,code]);
   let oldInstall:string,currentB:string|undefined;
   if(change==='link')oldInstall=await binding(sa);
   else{const former=await session(A);oldInstall=await binding(former);await withTransaction(pool,async db=>{await lockScanBudget(db);await lockIdentityParticipants(db,{accountIds:[B],sessionIds:[former.id]});await linkSessionToAccount(db,{sessionId:former.id,accountId:B,sessionWasUnlinked:false});});currentB=await binding(former);}
   const id=randomUUID(),purchase=serializePaymentPurchase({orderId:id,amountMinor:1000,periodDays:30,description:'Synthetic',appOrigin:'https://tarelka.test',receiptEmail:'Buyer@example.test',profile:payments.receiptProfile});
   await createOrReusePaymentIntent(pool,{id,accountId:B,idempotencyKey:randomUUID(),priceMinor:1000,identity:payments.identity,purchase});
   const remote=await payments.createPayment({orderId:id,amountMinor:1000,returnUrl:purchase.returnUrl,description:purchase.description});
   const held=deferred(),release=deferred();let money:Promise<unknown>|undefined,identity:Promise<unknown>|undefined;
   const moneyPool=first==='money'?observedPool(text=>text.includes('payment_dispatch_epoch')&&text.includes('FOR NO KEY UPDATE'),held,release):pool;
   const identityPool=first==='identity'?observedPool(text=>text.includes('SELECT id,status FROM account')&&text.includes('FOR NO KEY UPDATE'),held,release):pool;
   let server:FastifyInstance|undefined;if(change==='erase'){server=buildServer({pool:identityPool,payments,logger,config:testApiConfig()});await server.ready();apps.push(server);}
   const apply=()=>applyVerifiedPayment({pool:moneyPool,identity:payments.identity,holdDays:14},remote);
   const switchIdentity=()=>change==='link'?withTransaction(identityPool,async db=>{await lockScanBudget(db);await lockIdentityParticipants(db,{accountIds:[B],sessionIds:[sa.id]});return linkSessionToAccount(db,{sessionId:sa.id,accountId:B,sessionWasUnlinked:false});}):server!.inject({method:'DELETE',url:'/api/v1/account',cookies:{n4_session:sa.token},payload:{confirm:true,scope:'erase_all'}}).then(response=>{expect(response.statusCode,response.body).toBe(200);});
   try{if(first==='money'){money=apply();await held.promise;identity=switchIdentity();await waitLock();}else{identity=switchIdentity();await held.promise;money=apply();await waitLock();}
    release.resolve();await Promise.all([money,identity]);
    expect((await pool.query("SELECT fulfillment_state FROM payment WHERE account_id=$1",[B])).rows).toEqual([{fulfillment_state:'granted'}]);
    expect((await pool.query("SELECT amount_minor FROM commission_entry WHERE kind='accrual'")).rows).toEqual([{amount_minor:485}]);
    expect((await pool.query('SELECT account_id FROM notification')).rows).toEqual([{account_id:A}]);
    expect((await pool.query('SELECT state,secret_ciphertext FROM pwa_installation WHERE id=$1',[oldInstall])).rows[0]).toMatchObject({state:'revoked',secret_ciphertext:null});
    if(currentB)expect((await pool.query('SELECT state,account_id FROM pwa_installation WHERE id=$1',[currentB])).rows[0]).toEqual({state:'active',account_id:B});
    if(change==='link')expect((await pool.query('SELECT account_id FROM device_session WHERE id=$1',[sa.id])).rows[0]?.account_id).toBe(B);
    else expect((await pool.query('SELECT status FROM account WHERE id=$1',[A])).rows[0]?.status).toBe('erasing');
   }finally{release.resolve();await Promise.allSettled([money,identity]);}
  });
 }
});
