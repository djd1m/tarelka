import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createPool, ensureTrialBudget, lockScanBudget, withTransaction, type DbPool } from '@n4/db';
import { createLogger } from '@n4/shared';
import { buildServer } from '../../apps/api/src/server.js';
import { EmailVerificationStore, tokenDigest } from '../../apps/api/src/email/store.js';
import type { VerificationMessage } from '../../apps/api/src/email/mailer.js';
import { hashPassword } from '../../apps/api/src/auth/password.js';
import { hashSessionToken } from '../../apps/api/src/session/create-device-session.js';
import { buildInitData } from '../helpers/telegram.js';
import { testApiConfig } from '../helpers/config.js';
import { appDatabaseUrl, migratedPool, truncateAll } from '../helpers/db.js';
import { EMAIL_TEST_ORIGIN as origin, TEST_MAIL_CONFIG, responseCookie } from '../helpers/email-registration.js';
let pool:DbPool,app:FastifyInstance;let captures:VerificationMessage[],logs:unknown[];
const password='proper-test-password';
beforeAll(async()=>{pool=await migratedPool('n4-email-verification');});
beforeEach(async()=>{
  await truncateAll(pool);await pool.query('TRUNCATE email_verification_admission');captures=[];logs=[];
  app=buildServer({pool,config:{...testApiConfig({rateLimits:{mutatePerMinute:1000,readPerMinute:1000}}),mail:TEST_MAIL_CONFIG},
    mailCapture:async message=>{captures.push(message);},logger:createLogger({service:'email-test',sink:line=>{logs.push(line);}})});
  await app.ready();
});
afterEach(async()=>{await app.close();});afterAll(async()=>{await pool.end();});
const cookies=(cookie:string)=>({n4_session:cookie});
const register=(email='a@example.test',cookie?:string)=>app.inject({method:'POST',url:'/api/v1/auth/register',headers:{origin},cookies:cookie?cookies(cookie):{},payload:{email,password}});
const token=(index=captures.length-1)=>new URLSearchParams(new URL(captures[index]!.url).hash.slice(1)).get('token')!;
const complete=(t:string,c:string,p?:string)=>app.inject({method:'POST',url:'/api/v1/auth/register/confirm',headers:{origin},cookies:cookies(c),payload:{token:t,...(p?{password:p}:{})}});
const verify=(t:string,c:string)=>app.inject({method:'POST',url:'/api/v1/auth/email-verification/confirm',headers:{origin},cookies:cookies(c),payload:{token:t}});
const send=(c:string)=>app.inject({method:'POST',url:'/api/v1/auth/email-verification/send',headers:{origin},cookies:cookies(c),payload:{}});
const me=async(c:string)=>(await app.inject({url:'/api/v1/auth/me',cookies:cookies(c)})).json().data;
const device=async()=>responseCookie(await app.inject({method:'POST',url:'/api/v1/auth/device'}))!;
async function legacy(email='legacy@example.test') {
  const id=(await pool.query<{id:string}>("INSERT INTO account(email,password_hash,status,tier) VALUES($1,$2,'active','free') RETURNING id",[email,await hashPassword(password)])).rows[0]!.id;
  const c=await device();await pool.query('UPDATE device_session SET account_id=$1 WHERE cookie_token_hash=$2',[id,hashSessionToken(c)]);return {id,c};
}
async function counts(){return (await pool.query(`SELECT (SELECT count(*) FROM account)::int AS accounts,
  (SELECT count(*) FROM pending_email_registration)::int AS pending,(SELECT count(*) FROM device_session)::int AS sessions,
  (SELECT count(*) FROM free_trial_budget)::int AS budgets`)).rows[0];}
async function cool(){await pool.query("UPDATE email_verification_admission SET created_at=clock_timestamp()-interval '61 seconds'");}
describe('mandatory registration and existing email API',()=>{
  it('exposes inactive binding recovery after reload and checked logout preserves erasure and lifetime usage',async()=>{
    const {c,id}=await legacy();expect(await me(c)).toMatchObject({authenticated:true});
    const before=(await pool.query<{free_trial_budget_id:string}>('SELECT free_trial_budget_id FROM device_session WHERE cookie_token_hash=$1',[hashSessionToken(c)])).rows[0]!;
    await pool.query('UPDATE free_trial_budget SET used=7 WHERE id=$1',[before.free_trial_budget_id]);
    const erased=await app.inject({method:'DELETE',url:'/api/v1/account',cookies:cookies(c),payload:{confirm:true,scope:'erase_all'}});
    expect(erased.statusCode,erased.body).toBe(200);expect(erased.json().data.accepted).toBe(true);
    // A reloaded client has no local erasing flag. The API must distinguish this from anonymous use.
    expect(await me(c)).toEqual({authenticated:false,session_reset_required:true,email_verification_available:true});
    expect((await app.inject({method:'POST',url:'/api/v1/auth/device',cookies:cookies(c)})).statusCode).toBe(200);
    expect((await app.inject({method:'POST',url:'/api/v1/scans',cookies:cookies(c),payload:{}})).statusCode).toBe(409);
    expect((await app.inject({method:'POST',url:'/api/v1/auth/logout',cookies:cookies(c)})).statusCode).toBe(200);
    const current=await me(c);expect(current.authenticated).toBe(false);expect(current.session_reset_required).not.toBe(true);
    const session=(await pool.query('SELECT account_id,free_trial_budget_id FROM device_session WHERE cookie_token_hash=$1',[hashSessionToken(c)])).rows[0]!;
    expect(session).toEqual({account_id:null,free_trial_budget_id:before.free_trial_budget_id});
    expect((await pool.query('SELECT used FROM free_trial_budget WHERE id=$1',[before.free_trial_budget_id])).rows[0]!.used).toBe(7);
    expect((await pool.query('SELECT status FROM account WHERE id=$1',[id])).rows[0]!.status).toBe('erasing');
    const scan=await app.inject({method:'POST',url:'/api/v1/scans',cookies:cookies(c),payload:{}});
    expect(scan.statusCode).toBe(422);expect(scan.json().error.code).toBe('idempotency_key_required');
  });
  it('disabled registration refuses before any state change and preserves legacy login',async()=>{
    const {c}=await legacy();await app.close();app=buildServer({pool,config:testApiConfig(),logger:createLogger({service:'disabled-test',sink:()=>{}})});
    const before=await counts();const r=await register('disabled@example.test');expect(r.statusCode).toBe(503);expect(await counts()).toEqual(before);
    expect((await app.inject({method:'POST',url:'/api/v1/auth/login',payload:{email:'legacy@example.test',password}})).statusCode).toBe(200);
    expect(await me(c)).toMatchObject({email_verified:false,email_verification_available:false});
  });
  it('register202 creates pending only; token is digest-only; explicit same-cookie confirm creates account once',async()=>{
    const r=await register();expect(r.statusCode,r.body).toBe(202);const c=responseCookie(r)!;const t=token();
    expect(r.json().data).toEqual({verification_required:true,email:'a@example.test'});expect(await counts()).toMatchObject({accounts:0,pending:1,budgets:0});
    const row=(await pool.query('SELECT digest,extract(epoch from(expires_at-created_at)) AS ttl FROM email_verification_token')).rows[0]!;
    expect(row.digest).toBe(tokenDigest(t));expect(row.digest).not.toBe(t);expect(Number(row.ttl)).toBeCloseTo(86400,1);
    expect((await app.inject({method:'POST',url:'/api/v1/auth/login',payload:{email:'a@example.test',password}})).statusCode).toBe(401);
    expect((await complete(t,c)).statusCode).toBe(201);expect(await me(c)).toMatchObject({authenticated:true,email_verified:true});
    expect((await pool.query('SELECT count(*)::int AS n FROM pending_email_registration')).rows[0]!.n).toBe(0);
    expect((await complete(t,await device(),password)).statusCode).toBe(410);expect((await counts()).accounts).toBe(1);
    expect(JSON.stringify(logs)).not.toContain(t);expect(JSON.stringify(logs)).not.toContain(password);
  });
  it('foreign anonymous context requires original password and binds only that context with no Free refill',async()=>{
    const issued=await register();const issuing=responseCookie(issued)!;const t=token(),other=await device();
    const ds=(await pool.query<{id:string}>('SELECT id FROM device_session WHERE cookie_token_hash=$1',[hashSessionToken(other)])).rows[0]!.id;
    await withTransaction(pool,async db=>{await lockScanBudget(db);const budget=await ensureTrialBudget(db,ds);await db.query('UPDATE free_trial_budget SET used=4 WHERE id=$1',[budget.id]);});
    expect((await complete(t,other)).statusCode).toBe(428);expect((await counts()).accounts).toBe(0);
    expect((await complete(t,other,'wrong-test-password')).statusCode).toBe(410);
    expect((await complete(t,other,password)).statusCode).toBe(201);
    expect(await me(other)).toMatchObject({authenticated:true,email_verified:true,free_trial:{used:4,remaining:6}});
    expect((await me(issuing)).authenticated).toBe(false);
  });
  it('legacy verification needs sameaccount; resend invalidates; logout then login cannot revive token',async()=>{
    const a=await legacy(),b=await legacy('b@example.test');expect((await send(a.c)).statusCode).toBe(202);const old=token();
    expect((await verify(old,b.c)).statusCode).toBe(410);await cool();expect((await send(a.c)).statusCode).toBe(202);const fresh=token();
    expect((await verify(old,a.c)).statusCode).toBe(410);
    expect((await app.inject({method:'POST',url:'/api/v1/auth/logout',cookies:cookies(a.c)})).statusCode).toBe(200);
    expect((await app.inject({method:'POST',url:'/api/v1/auth/login',cookies:cookies(a.c),payload:{email:'legacy@example.test',password}})).statusCode).toBe(200);
    expect((await verify(fresh,a.c)).statusCode).toBe(410);expect((await me(a.c)).email_verified).toBe(false);
  });
  it('Telegram rebind invalidates pending and erasure immediately removes personal snapshots',async()=>{
    const r=await register();const c=responseCookie(r)!,t=token();
    const tg=await app.inject({method:'POST',url:'/api/v1/auth/telegram',cookies:cookies(c),payload:{init_data:buildInitData('775533',{queryId:randomUUID()})}});expect(tg.statusCode).toBe(200);
    await app.inject({method:'POST',url:'/api/v1/auth/logout',cookies:cookies(c)});expect((await complete(t,c)).statusCode).toBe(410);
    const a=await legacy();await send(a.c);await pool.query('UPDATE account SET email_verified_at=clock_timestamp() WHERE id=$1',[a.id]);
    const erased=await app.inject({method:'DELETE',url:'/api/v1/account',cookies:cookies(a.c),payload:{confirm:true,scope:'erase_all'}});expect(erased.statusCode).toBe(200);
    expect((await pool.query('SELECT count(*)::int AS n FROM email_verification_token WHERE account_id=$1',[a.id])).rows[0]!.n).toBe(0);
    expect((await pool.query('SELECT email_verified_at FROM account WHERE id=$1',[a.id])).rows[0]!.email_verified_at).toBeNull();
  });
  it('Origin, strict JSON, oversized bodies and missing auth fail without writes and retain privacy headers',async()=>{
    for(const headers of [{origin:'https://evil.test'},{}]){
      const r=await app.inject({method:'POST',url:'/api/v1/auth/register',headers,payload:{email:'a@example.test',password}});
      expect(r.statusCode).toBe(403);expect(r.headers['cache-control']).toBe('private, no-store');expect(r.headers['referrer-policy']).toBe('no-referrer');
    }
    const extra=await app.inject({method:'POST',url:'/api/v1/auth/register',headers:{origin},payload:{email:'a@example.test',password,account_id:randomUUID()}});expect(extra.statusCode).toBe(422);
    const big=await app.inject({method:'POST',url:'/api/v1/auth/register',headers:{origin},payload:{email:'a@example.test',password:'x'.repeat(5000)}});expect(big.statusCode).toBe(413);expect(big.headers['cache-control']).toContain('no-store');
    expect((await counts()).accounts).toBe(0);expect((await counts()).pending).toBe(0);
    const noauth=await app.inject({method:'POST',url:'/api/v1/auth/email-verification/confirm',headers:{origin},payload:{token:'x'.repeat(43)}});expect(noauth.statusCode).toBe(401);
  });
  it('failed mail never completes registration; unknown delivery token may still confirm',async()=>{
    await app.close();app=buildServer({pool,config:{...testApiConfig(),mail:TEST_MAIL_CONFIG},mailCapture:async m=>{captures.push(m);throw new Error('test delivery failure');},logger:createLogger({service:'mail-failure',sink:()=>{}})});
    const r=await register();expect(r.statusCode).toBe(503);expect(r.json().error.code).toBe('email_delivery_failed');expect((await counts()).accounts).toBe(0);
    expect((await complete(token(),responseCookie(r)!)).statusCode).toBe(201);
  });
});
describe('real PostgreSQL concurrent consume, admission and lifecycle',()=>{
  it('admits exactly one of20 concurrent pending completes (five repetitions)',async()=>{
    for(let n=0;n<5;n++){
      await truncateAll(pool);await pool.query('TRUNCATE email_verification_admission');
      const r=await register('race@example.test');const c=responseCookie(r)!,t=token();
      const results=await Promise.all(Array.from({length:20},()=>complete(t,c)));
      expect(results.filter(x=>x.statusCode===201)).toHaveLength(1);
      expect(results.every(x=>[201,409,410].includes(x.statusCode))).toBe(true);expect((await counts()).accounts).toBe(1);
    }
  });
  it('admits exactly one of20 existing consumes and serializes revocation races',async()=>{
    for(let n=0;n<5;n++){
      await truncateAll(pool);await pool.query('TRUNCATE email_verification_admission');
      const a=await legacy();await send(a.c);const t=token();
      const results=await Promise.all(Array.from({length:20},()=>verify(t,a.c)));
      expect(results.filter(x=>x.statusCode===200)).toHaveLength(1);expect((await me(a.c)).email_verified).toBe(true);
    }
  });
  it('two pools enforce cooldown and each hourly limit before any extra token',async()=>{
    const a=await legacy();const otherPool=createPool({databaseUrl:appDatabaseUrl(),applicationName:'email-second-process'});
    const stores=[new EmailVerificationStore(pool,TEST_MAIL_CONFIG.abuseKey),new EmailVerificationStore(otherPool,TEST_MAIL_CONFIG.abuseKey)];
    try {
      const results=await Promise.allSettled(Array.from({length:20},(_,i)=>stores[i%2]!.issue({cookie:a.c,ip:'198.51.100.0/24'})));
      expect(results.filter(x=>x.status==='fulfilled')).toHaveLength(1);expect(results.filter(x=>x.status==='rejected')).toHaveLength(19);
      for(let n=0;n<4;n++){await cool();await stores[0]!.issue({cookie:a.c,ip:'different'+n});}
      await cool();await expect(stores[1]!.issue({cookie:a.c,ip:'another'})).rejects.toMatchObject({status:429,retryAfter:expect.any(Number)});
    } finally {await otherPool.end();}
  });
  it('rechecks the pending password snapshot after KDF while waiting for the global lock',async()=>{
    await register();const t=token(),other=await device();const changedHash=await hashPassword('replacement-test-password');
    const blocker=await pool.connect();let result:ReturnType<typeof complete>|undefined;
    try {
      await blocker.query('BEGIN');await lockScanBudget(blocker);
      result=complete(t,other,password);
      // A real advisory wait proves KDF already finished and the transaction reached its FIRST lock.
      let waiting=false;
      for(let n=0;n<100;n++){
        const row=(await pool.query<{n:number}>(`SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE application_name='n4-email-verification' AND wait_event='advisory'`)).rows[0]!;
        if(row.n>0){waiting=true;break;}await new Promise(resolve=>setTimeout(resolve,10));
      }
      expect(waiting).toBe(true);
      await blocker.query('UPDATE pending_email_registration SET password_hash=$1',[changedHash]);
      await blocker.query('COMMIT');expect((await result).statusCode).toBe(410);
      expect((await counts()).accounts).toBe(0);
    }finally{await blocker.query('ROLLBACK');blocker.release();if(result)await result;}
  });
  it('rolls back consume and account insert if final session linkage fails',async()=>{
    const r=await register();const c=responseCookie(r)!,t=token();
    await pool.query(`CREATE FUNCTION email_test_link_failure() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.account_id IS NOT NULL AND OLD.account_id IS NULL THEN RAISE EXCEPTION 'synthetic linkage failure'; END IF; RETURN NEW; END $$`);
    await pool.query('CREATE TRIGGER email_test_link_failure BEFORE UPDATE ON device_session FOR EACH ROW EXECUTE FUNCTION email_test_link_failure()');
    try {
      expect((await complete(t,c)).statusCode).toBe(503);expect((await counts()).accounts).toBe(0);
      expect((await pool.query('SELECT used_at FROM email_verification_token WHERE digest=$1',[tokenDigest(t)])).rows[0]!.used_at).toBeNull();
    }finally{await pool.query('DROP TRIGGER email_test_link_failure ON device_session');await pool.query('DROP FUNCTION email_test_link_failure()');}
    expect((await complete(t,c)).statusCode).toBe(201);
  });
  it('holds no database transaction while the external transport capability runs',async()=>{
    await app.close();let inTransaction=-1;
    app=buildServer({pool,config:{...testApiConfig(),mail:TEST_MAIL_CONFIG},mailCapture:async message=>{
      captures.push(message);inTransaction=(await pool.query<{n:number}>(`SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE application_name='n4-email-verification' AND state='idle in transaction'`)).rows[0]!.n;
    },logger:createLogger({service:'network-seam',sink:()=>{}})});
    expect((await register()).statusCode).toBe(202);expect(inTransaction).toBe(0);
  });
  it('expiry and changed email snapshots refuse without marking verified',async()=>{
    const a=await legacy();await send(a.c);const t=token();
    await pool.query("UPDATE email_verification_token SET expires_at=clock_timestamp()-interval '1 second'");
    expect((await verify(t,a.c)).statusCode).toBe(410);await cool();await send(a.c);const next=token();
    await pool.query("UPDATE account SET email='changed@example.test' WHERE id=$1",[a.id]);
    expect((await verify(next,a.c)).statusCode).toBe(410);expect((await me(a.c)).email_verified).toBe(false);
  });
  it('shared IP-prefix hour limit refuses another email even after its cooldown',async()=>{
    const a=await legacy(),b=await legacy('ip-other@example.test');await send(a.c);await cool();
    const row=(await pool.query<{ip_hash:string}>('SELECT ip_hash FROM email_verification_admission LIMIT 1')).rows[0]!;
    await pool.query(`INSERT INTO email_verification_admission(email_hash,ip_hash,created_at)
      SELECT 'other-'||i,$1,clock_timestamp()-interval '61 seconds' FROM generate_series(1,29) AS i`,[row.ip_hash]);
    const denied=await send(b.c);expect(denied.statusCode).toBe(429);expect(Number(denied.headers['retry-after'])).toBeGreaterThan(3000);
    expect(captures).toHaveLength(1);
  });
  it('token and pending capacities independently refuse before external sending',async()=>{
    const a=await legacy();await send(a.c);
    await pool.query(`INSERT INTO email_verification_token(account_id,email_snapshot,digest,issuing_session_hash,expires_at)
      SELECT $1,'legacy@example.test',lpad(i::text,64,'0'),$2,clock_timestamp()+interval '24 hours' FROM generate_series(1,9999) AS i`,[a.id,hashSessionToken(a.c)]);
    expect((await send(a.c)).statusCode).toBe(503);expect(captures).toHaveLength(1);
    await pool.query('DELETE FROM email_verification_token');
    await pool.query(`INSERT INTO pending_email_registration(email,password_hash,expires_at)
      SELECT 'pending-'||i||'@example.test','fixture-not-auth-principal',clock_timestamp()+interval '24 hours' FROM generate_series(1,10000) AS i`);
    expect((await register('capacity@example.test')).statusCode).toBe(503);
    expect((await pool.query('SELECT count(*)::int AS n FROM pending_email_registration')).rows[0]!.n).toBe(10000);expect(captures).toHaveLength(1);
  });
  it('capacity refuses without replacement and cleanup removes no more than100 expired rows per class',async()=>{
    const a=await legacy();await send(a.c);const t=token();
    await pool.query(`INSERT INTO email_verification_admission(email_hash,ip_hash) SELECT 'other','other' FROM generate_series(1,9999)`);
    expect((await send(a.c)).statusCode).toBe(503);expect((await verify(t,a.c)).statusCode).toBe(200);
    await pool.query("UPDATE email_verification_admission SET created_at=clock_timestamp()-interval '2 hours'");
    const store=new EmailVerificationStore(pool,TEST_MAIL_CONFIG.abuseKey);await store.cleanup();
    expect((await pool.query('SELECT count(*)::int AS n FROM email_verification_admission')).rows[0]!.n).toBe(9900);
  });
  it('resend versus consume and logout versus consume have only serialized outcomes',async()=>{
    for(let n=0;n<5;n++){
      await truncateAll(pool);await pool.query('TRUNCATE email_verification_admission');const a=await legacy();await send(a.c);const t=token();await cool();
      const [confirmed,resent]=await Promise.all([verify(t,a.c),send(a.c)]);
      expect([200,410]).toContain(confirmed.statusCode);expect([200,202]).toContain(resent.statusCode);
      if(resent.statusCode===202){expect((await verify(t,a.c)).statusCode).toBe(410);}
      await pool.query('UPDATE account SET email_verified_at=NULL WHERE id=$1',[a.id]);await cool();await send(a.c);const fresh=token();
      const [consumed,logout]=await Promise.all([verify(fresh,a.c),app.inject({method:'POST',url:'/api/v1/auth/logout',cookies:cookies(a.c)})]);
      expect([200,401,410]).toContain(consumed.statusCode);expect(logout.statusCode).toBe(200);
      expect((await pool.query('SELECT used_at FROM email_verification_token WHERE digest=$1',[tokenDigest(fresh)])).rows[0]!.used_at).not.toBeNull();
    }
  });
});
