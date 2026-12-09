import { createECDH, createHash, randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { beforeAll, beforeEach, afterAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createPwaRepository, lockScanBudget, lockIdentityParticipants, withTransaction, cleanupPwaState, type DbPool, type PwaSealedSecret } from '@n4/db';
import type { PwaPreferences, PwaOptInInput, PwaDispatchRepository, PwaSendAdmission } from '@n4/shared';
import { createLogger } from '@n4/shared';
import { linkSessionToAccount } from '../../apps/api/src/auth/link-session-to-account.js';
import { buildServer } from '../../apps/api/src/server.js';
import { createPwaDispatchRepository } from '../../packages/db/src/pwa/dispatch.js';
import { createFixturePushTransport } from '../../apps/api/src/pwa/transport.js';
import { createFixturePwaPushRuntime } from '../../apps/api/src/pwa/sender.js';
import { sealPushSecret } from '../../apps/api/src/pwa/crypto.js';
import { migratedPool, truncateAll } from '../helpers/db.js';
import { testApiConfig } from '../helpers/config.js';
import { syntheticPushConfig } from '../helpers/pwa-state.js';
import { localPushFixture, type LocalPushFixture } from '../helpers/pwa-tls-fixture.js';

const config=syntheticPushConfig(),origin='https://tarelka.test',require=createRequire(import.meta.url),hash=(v:string)=>createHash('sha256').update(v).digest('hex');
const prefs:PwaPreferences={timezone:'UTC',lunch:{enabled:true,time:'12:30'},dinner:{enabled:false,time:'19:00'},quiet:{start:'00:00',end:'00:00'},paused_until:null,show_remaining:true};
let pool:DbPool,fixture:LocalPushFixture;const apps:FastifyInstance[]=[];
beforeAll(async()=>{pool=await migratedPool('n4-pwa-r4-lifecycle');fixture=await localPushFixture();});beforeEach(async()=>{await truncateAll(pool);fixture.requests.length=0;fixture.respond((_req,res)=>{res.writeHead(202);res.end();});});afterAll(async()=>{for(const app of apps)await app.close();await fixture.close();await pool.end();});
function deferred(){let release!:()=>void;const promise=new Promise<void>(r=>{release=r;});return {promise,release};}
function stateRepo(){return createPwaRepository(pool,{sealSecret:(s,id,g)=>sealPushSecret(config,s,id,g)});}
async function bound(){const account=(await pool.query<{id:string}>(`INSERT INTO account(email,password_hash) VALUES($1,'unused') RETURNING id`,[`${randomUUID()}@fixture.test`])).rows[0]!.id,token=randomBytes(32).toString('base64url'),session=(await pool.query<{id:string}>(`INSERT INTO device_session(cookie_token_hash,ip_prefix,account_id,anonymous_diary_expires_at) VALUES($1,'198.18.1.0/24',$2,clock_timestamp()+interval '7 days') RETURNING id`,[hash(token),account])).rows[0]!.id;
const key=createECDH('prime256v1');key.generateKeys();const auth=randomBytes(16).toString('base64url'),body:PwaOptInInput={expected_generation:1,confirm_rebind:false,subscription:{endpoint:`https://updates.push.services.mozilla.com/wpush/v1/${randomUUID()}`,expirationTime:null,keys:{p256dh:key.getPublicKey().toString('base64url'),auth}},preferences:prefs};const repo=stateRepo(),boot=await repo.bootstrap({sessionHash:hash(token),key:randomUUID(),requestHash:hash('{}')}),install=boot.issuedToken!,proof={sessionHash:hash(token),installHash:hash(install),key:randomUUID(),requestHash:hash(JSON.stringify(body))};await repo.optIn(proof,body);const id=(await pool.query<{id:string}>('SELECT id FROM pwa_installation WHERE install_token_hash=$1',[hash(install)])).rows[0]!.id,budget=(await pool.query<{id:string}>('INSERT INTO free_trial_budget(used,historical_coverage_complete) VALUES(4,true) RETURNING id')).rows[0]!.id;await pool.query('UPDATE account SET free_trial_budget_id=$2 WHERE id=$1',[account,budget]);await pool.query('UPDATE device_session SET free_trial_budget_id=$2 WHERE id=$1',[session,budget]);return {account,session,token,id,key,auth,proof,body,budget};}
async function due(id:string,ago=1000){await pool.query('UPDATE pwa_schedule SET next_due_at=$2 WHERE installation_id=$1 AND category=\'lunch\'',[id,new Date(Date.now()-ago)]);}
function runtime(repository:PwaDispatchRepository<PwaSealedSecret>){return createFixturePwaPushRuntime({config,repository,nodeEnv:process.env.NODE_ENV,transport:createFixturePushTransport(config,{nodeEnv:process.env.NODE_ENV,origin:fixture.origin,ca:fixture.ca})});}
async function app(db=pool){const app=buildServer({pool:db,config:{...testApiConfig(),appOrigin:origin},logger:createLogger({service:'pwa-fixture',sink:()=>undefined})});await app.ready();apps.push(app);return app;}
async function waitForAdvisory(){for(let n=0;n<200;n++){if((await pool.query(`SELECT 1 FROM pg_stat_activity WHERE application_name='n4-pwa-r4-lifecycle' AND wait_event_type='Lock' AND query LIKE '%pg_advisory_xact_lock%'`)).rowCount)return;await new Promise(r=>setTimeout(r,5));}throw new Error('admission lock wait not observed');}
function barrierPool(reached:ReturnType<typeof deferred>,gate:ReturnType<typeof deferred>):DbPool {let paused=false;return new Proxy(pool,{get(target,key){if(key==='connect')return async()=>{const db=await target.connect();return new Proxy(db,{get(client,property){const value=Reflect.get(client,property);if(property==='query')return async(...args:unknown[])=>{const result=await Reflect.apply(value,client,args);if(!paused&&typeof args[0]==='string'&&args[0].includes('pg_advisory_xact_lock(740017,1)')){paused=true;reached.release();await gate.promise;}return result;};return typeof value==='function'?value.bind(client):value;}});};const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}});}

describe('Actual TLS sender with integrated identity lifecycle and real PostgreSQL',()=>{
  for(const scope of ['logout','erase'] as const)it(`${scope} first: actual HTTP identity route commits before waiting admission and fixture receives zero requests`,async()=>{
    const b=await bound();await due(b.id);const repo=createPwaDispatchRepository(pool);await repo.enqueueDue(true);const claim=(await repo.claim(true,randomUUID()))[0]!,reached=deferred(),gate=deferred(),server=await app(barrierPool(reached,gate));let returned=false;
    const controlled:PwaDispatchRepository<PwaSealedSecret>={...repo,async enqueueDue(){return 0;},async claim(){if(returned)return [];returned=true;return [claim];}};
    const sender=runtime(controlled),identity=(scope==='logout'?server.inject({method:'POST',url:'/api/v1/auth/logout',headers:{origin},cookies:{n4_session:b.token}}):server.inject({method:'DELETE',url:'/api/v1/account',headers:{origin},cookies:{n4_session:b.token},payload:{scope:'erase_all',confirm:true}})).then(r=>r);
    await reached.promise;const pending=sender.runPass();try{await waitForAdvisory();gate.release();expect((await identity).statusCode).toBe(200);expect((await pending).admitted).toBe(0);expect(fixture.requests).toHaveLength(0);expect((await pool.query('SELECT state,secret_ciphertext FROM pwa_installation WHERE id=$1',[b.id])).rows[0]).toEqual({state:'revoked',secret_ciphertext:null});expect((await pool.query('SELECT used FROM free_trial_budget WHERE id=$1',[b.budget])).rows[0]?.used).toBe(4);}finally{gate.release();await Promise.allSettled([identity,pending]);await sender.stop();}
  });
  it('admission first: actual account switch revokes durable state while one consented snapshot reaches the local fixture',async()=>{
    const b=await bound();await due(b.id);const repo=createPwaDispatchRepository(pool),reached=deferred(),gate=deferred();const snapshot:{current:PwaSendAdmission<PwaSealedSecret>|null}={current:null};
    const sender=runtime({...repo,async admit(...args){snapshot.current=await repo.admit(...args);reached.release();await gate.promise;return snapshot.current;}}),pending=sender.runPass();await reached.promise;
    try{expect(snapshot.current?.payload.free_remaining).toBe(6);expect(fixture.requests).toHaveLength(0);const other=(await pool.query<{id:string}>(`INSERT INTO account(email,password_hash) VALUES($1,'unused') RETURNING id`,[`${randomUUID()}@fixture.test`])).rows[0]!.id;
      await withTransaction(pool,async db=>{await lockScanBudget(db);await lockIdentityParticipants(db,{accountIds:[other],sessionIds:[b.session]});await linkSessionToAccount(db,{sessionId:b.session,accountId:other,sessionWasUnlinked:false});});
      expect((await pool.query('SELECT state FROM pwa_installation WHERE id=$1',[b.id])).rows[0]?.state).toBe('revoked');gate.release();expect((await pending).transportInvocations).toBe(1);expect(fixture.requests).toHaveLength(1);
      const payload=JSON.parse(require('http_ece').decrypt(fixture.requests[0]!.body,{version:'aes128gcm',privateKey:b.key,authSecret:b.auth}).toString());expect(payload).toEqual(snapshot.current!.payload);expect(Object.keys(payload).sort()).toEqual(['category','event_id','expires_at','free_remaining','v']);expect(payload.free_remaining).toBe(6);
      expect((await pool.query('SELECT account_id FROM device_session WHERE id=$1',[b.session])).rows[0]?.account_id).toBe(other);expect((await pool.query('SELECT state,secret_ciphertext FROM pwa_installation WHERE id=$1',[b.id])).rows[0]).toEqual({state:'revoked',secret_ciphertext:null});
    }finally{gate.release();await pending.catch(()=>undefined);await sender.stop();}
  });
  it('a real403 retires its installation but the same running sender sends another installation on the next pass',async()=>{
    const a=await bound(),b=await bound();await due(a.id,2000);await due(b.id,1000);fixture.respond((req,res)=>{res.writeHead(req.path===new URL(a.body.subscription.endpoint).pathname?403:202);res.end();});const sender=runtime(createPwaDispatchRepository(pool));
    try{expect((await sender.runPass(1)).transportInvocations).toBe(1);expect((await sender.runPass(1)).transportInvocations).toBe(1);expect(fixture.requests).toHaveLength(2);expect((await pool.query('SELECT state FROM pwa_installation WHERE id=$1',[a.id])).rows[0]?.state).toBe('revoked');expect((await pool.query('SELECT state FROM pwa_installation WHERE id=$1',[b.id])).rows[0]?.state).toBe('active');}finally{await sender.stop();}
  });
  it('a late403 response cannot revoke a replacement generation',async()=>{
    const b=await bound();await due(b.id);const reached=deferred(),gate=deferred();fixture.respond((_req,res)=>{reached.release();void gate.promise.then(()=>{res.writeHead(403);res.end();});});const sender=runtime(createPwaDispatchRepository(pool)),pending=sender.runPass();await reached.promise;
    try{const replacement={...b.body,subscription:{...b.body.subscription,endpoint:b.body.subscription.endpoint+'/replacement'}};await stateRepo().optIn({...b.proof,key:randomUUID(),requestHash:hash(JSON.stringify(replacement))},replacement);gate.release();await pending;expect((await pool.query('SELECT state,generation FROM pwa_installation WHERE id=$1',[b.id])).rows[0]).toEqual({state:'active',generation:'2'});}finally{gate.release();await pending.catch(()=>undefined);await sender.stop();}
  });
  it('network wait holds no SQL budget lock, actual logout finishes while response is withheld',async()=>{
    const b=await bound();await due(b.id);const reached=deferred(),gate=deferred();fixture.respond((_req,res)=>{reached.release();void gate.promise.then(()=>{res.writeHead(202);res.end();});});const sender=runtime(createPwaDispatchRepository(pool)),pending=sender.runPass();await reached.promise;
    try{const server=await app(),started=Date.now();expect((await server.inject({method:'POST',url:'/api/v1/auth/logout',headers:{origin},cookies:{n4_session:b.token}})).statusCode).toBe(200);expect(Date.now()-started).toBeLessThan(1500);expect(fixture.requests).toHaveLength(1);gate.release();await pending;expect((await pool.query('SELECT account_id FROM device_session WHERE id=$1',[b.session])).rows[0]?.account_id).toBeNull();}finally{gate.release();await pending.catch(()=>undefined);await sender.stop();}
  });
  it('actual429 retries at most three times; reset after receipt stays unknown and is never resent',async()=>{
    const b=await bound();await due(b.id);fixture.respond((_req,res)=>{res.writeHead(429,{'Retry-After':'0'});res.end();});const repo=createPwaDispatchRepository(pool),sender=runtime(repo);
    try{for(let n=0;n<3;n++){expect((await sender.runPass()).transportInvocations).toBe(1);if(n<2)await pool.query(`UPDATE pwa_dispatch SET not_before=clock_timestamp()-interval '1 second' WHERE installation_id=$1`,[b.id]);}expect(fixture.requests).toHaveLength(3);expect((await pool.query('SELECT attempts,status FROM pwa_dispatch')).rows[0]).toEqual({attempts:3,status:'failed'});expect((await sender.runPass()).transportInvocations).toBe(0);}finally{await sender.stop();}
    await truncateAll(pool);fixture.requests.length=0;const another=await bound();await due(another.id);fixture.respond((_req,res)=>res.socket?.destroy());const second=runtime(createPwaDispatchRepository(pool));try{await second.runPass();await cleanupPwaState(pool);await second.runPass();expect(fixture.requests).toHaveLength(1);expect((await pool.query('SELECT attempts,status FROM pwa_dispatch')).rows[0]).toEqual({attempts:1,status:'delivery_unknown'});}finally{await second.stop();}
  });
});
