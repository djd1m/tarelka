import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { DbPool } from '@n4/db';
import { createPool } from '@n4/db';
import { createLogger } from '@n4/shared';
import { buildServer } from '../../apps/api/src/server.js';
import { migratedPool, truncateAll, appDatabaseUrl } from '../helpers/db.js';
import { testApiConfig } from '../helpers/config.js';
import { TEST_MAIL_CONFIG, EMAIL_TEST_ORIGIN as origin, responseCookie } from '../helpers/email-registration.js';
import { VerificationMailer, type VerificationMessage } from '../../apps/api/src/email/mailer.js';
let pool:DbPool,app:FastifyInstance,captures:VerificationMessage[];
const password='independent-review-password';
beforeAll(async()=>{pool=await migratedPool('n4-independent-email-review');});
beforeEach(async()=>{await truncateAll(pool);captures=[];app=buildServer({pool,config:{...testApiConfig(),mail:TEST_MAIL_CONFIG},mailCapture:async m=>{captures.push(m);},logger:createLogger({service:'review',sink:()=>{}})});await app.ready();});
afterEach(async()=>{await app.close();});afterAll(async()=>{await pool.end();});
const register=(cookie?:string)=>app.inject({method:'POST',url:'/api/v1/auth/register',headers:{origin},cookies:cookie?{n4_session:cookie}:{},payload:{email:'review@example.test',password}});
it('encoded static routes cannot bypass the strict origin boundary',async()=>{
 for(const path of ['/api/v1/auth/%72egister','/%61pi/v1/auth/register','/api/v1/auth/register/','//api/v1/auth/register']) {
  const r=await app.inject({method:'POST',url:path,headers:{origin:'https://evil.test'},payload:{email:'path@example.test',password}});
  expect([403,404],path+' -> '+r.statusCode).toContain(r.statusCode);
 }
 expect(captures).toHaveLength(0);
});
it('outcome write failure after accepted mail reports unknown, retaining a usable proof',async()=>{
 await pool.query(`CREATE FUNCTION email_review_outcome_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.delivery_state<>OLD.delivery_state THEN RAISE EXCEPTION 'synthetic review persistence failure'; END IF; RETURN NEW; END $$`);
 await pool.query('CREATE TRIGGER email_review_outcome_failure BEFORE UPDATE ON email_verification_token FOR EACH ROW EXECUTE FUNCTION email_review_outcome_failure()');
 let r;
 try { r=await register(); } finally {await pool.query('DROP TRIGGER email_review_outcome_failure ON email_verification_token');await pool.query('DROP FUNCTION email_review_outcome_failure()');}
 expect(captures).toHaveLength(1);
 expect(r.statusCode).toBe(503);
 expect((await pool.query('SELECT count(*)::int AS n FROM account')).rows[0]!.n).toBe(0);
 const t=new URLSearchParams(new URL(captures[0]!.url).hash.slice(1)).get('token')!;
 const c=responseCookie(r)!;
 expect((await app.inject({method:'POST',url:'/api/v1/auth/register/confirm',headers:{origin},cookies:{n4_session:c},payload:{token:t}})).statusCode).toBe(201);
 expect(r.json().error.code).toBe('email_delivery_unknown');
});
it('anonymous issuing logout permanently invalidates pending same-cookie proof',async()=>{
 const r=await register(),c=responseCookie(r)!;
 const t=new URLSearchParams(new URL(captures[0]!.url).hash.slice(1)).get('token')!;
 expect((await app.inject({method:'POST',url:'/api/v1/auth/logout',cookies:{n4_session:c}})).statusCode).toBe(200);
 expect((await app.inject({method:'POST',url:'/api/v1/auth/register/confirm',headers:{origin},cookies:{n4_session:c},payload:{token:t}})).statusCode).toBe(410);
 expect((await pool.query('SELECT count(*)::int AS n FROM account')).rows[0]!.n).toBe(0);
});
it('application role can perform email DML but cannot alter new tables',async()=>{
 const rolePool=createPool({databaseUrl:appDatabaseUrl(),applicationName:'n4-review-role'});
 try {expect((await rolePool.query('SELECT count(*)::int AS n FROM pending_email_registration')).rows[0]!.n).toBe(0);
  await expect(rolePool.query('ALTER TABLE pending_email_registration ADD COLUMN review_forbidden int')).rejects.toMatchObject({code:'42501'});
 } finally {await rolePool.end();}
});
it('provider id containing Unicode whitespace is ambiguous rather than accepted',async()=>{
 const mailer=new VerificationMailer({mode:'resend',abuseKey:'a1'.repeat(32),from:'auth@example.test',apiKey:'re_synthetic'},undefined,async()=>new Response(JSON.stringify({id:'receipt\u00a0id'})));
 expect(await mailer.send({to:'review@example.test',url:'https://tarelka.test/auth/verify-email#token=synthetic'},'synthetic-row')).toBe('unknown');
});
it('encoded confirmation route still requires Origin before account creation',async()=>{
 const r=await register(),c=responseCookie(r)!;
 const t=new URLSearchParams(new URL(captures[0]!.url).hash.slice(1)).get('token')!;
 const result=await app.inject({method:'POST',url:'/api/v1/auth/register/%63onfirm',cookies:{n4_session:c},payload:{token:t}});
 expect(result.statusCode).toBe(403);
 expect((await pool.query('SELECT count(*)::int AS n FROM account')).rows[0]!.n).toBe(0);
});
it('encoded auth routes retain private no-store on successful current-account state',async()=>{
 const r=await register(),c=responseCookie(r)!;
 const t=new URLSearchParams(new URL(captures[0]!.url).hash.slice(1)).get('token')!;
 await app.inject({method:'POST',url:'/api/v1/auth/register/confirm',headers:{origin},cookies:{n4_session:c},payload:{token:t}});
 const result=await app.inject({url:'/%61pi/v1/auth/me',cookies:{n4_session:c}});
 expect(result.statusCode).toBe(200);expect(result.json().data.authenticated).toBe(true);
 expect(result.headers['cache-control']).toBe('private, no-store');
 expect(result.headers['referrer-policy']).toBe('no-referrer');
});
it('encoded existing send and confirm reject foreign or missing Origin and invalid Content-Type',async()=>{
 const paths=['/%61pi/v1/auth/email-verification/%73end','/api/v1/auth/email-verification/%63onfirm'];
 for(const path of paths){
  for(const headers of [{origin:'https://evil.test'},{}]){
   const r=await app.inject({method:'POST',url:path,headers,payload:{token:'x'.repeat(43)}});
   expect(r.statusCode,path).toBe(403);expect(r.headers['cache-control']).toBe('private, no-store');
   expect(r.headers['referrer-policy']).toBe('no-referrer');
  }
  const r=await app.inject({method:'POST',url:path,headers:{origin,'content-type':'text/plain'},payload:'{}'});
  expect(r.statusCode,path).toBe(422);
 }
 expect(captures).toHaveLength(0);
});
it('encoded routes retain route body limit and privacy on parser errors',async()=>{
 const path='/%61pi/v1/auth/%72egister';
 const oversized=await app.inject({method:'POST',url:path,headers:{origin},payload:{email:'large@example.test',password:'x'.repeat(5000)}});
 expect(oversized.statusCode).toBe(413);
 const malformed=await app.inject({method:'POST',url:path,headers:{origin,'content-type':'application/json'},payload:'{"broken":'});
 expect(malformed.statusCode).toBe(400);
 for(const r of [oversized,malformed]){
  expect(r.headers['cache-control']).toBe('private, no-store');expect(r.headers['referrer-policy']).toBe('no-referrer');
 }
 expect((await pool.query('SELECT count(*)::int AS n FROM pending_email_registration')).rows[0]!.n).toBe(0);
 expect(captures).toHaveLength(0);
});
it('encoded auth aliases keep private headers when the early limiter wins before Origin or parsing',async()=>{
 await app.close();app=buildServer({pool,config:{...testApiConfig({rateLimits:{mutatePerMinute:1,readPerMinute:1}}),mail:TEST_MAIL_CONFIG},
  mailCapture:async m=>{captures.push(m);},logger:createLogger({service:'review-limiter',sink:()=>{}})});
 await app.inject({method:'POST',url:'/api/v1/auth/%72egister',headers:{origin},payload:{email:'bad',password}});
 const limited=await app.inject({method:'POST',url:'/%61pi/v1/auth/%72egister',headers:{origin:'https://evil.test','content-type':'application/json'},payload:'{"broken":'});
 expect(limited.statusCode).toBe(429);
 await app.inject({url:'/%61pi/v1/auth/me'});
 const limitedMe=await app.inject({url:'/%61pi/v1/auth/me'});expect(limitedMe.statusCode).toBe(429);
 for(const r of [limited,limitedMe]){
  expect(r.headers['cache-control']).toBe('private, no-store');expect(r.headers['referrer-policy']).toBe('no-referrer');
 }
 expect(captures).toHaveLength(0);
});
it.each(['accepted','failed','unknown'] as const)('post-send persistence failure remains unknown after %s transport',async outcome=>{
 await app.close();let attempts=0;
 app=buildServer({pool,config:{...testApiConfig(),mail:{mode:'resend',abuseKey:'a1'.repeat(32),from:'auth@example.test',apiKey:'re_synthetic'}},
  mailFetch:async()=>{attempts++;return outcome==='accepted'?new Response('{"id":"receipt-1"}'):
   outcome==='failed'?new Response('synthetic refusal',{status:503}):new Response('{}');},
  logger:createLogger({service:'review-outcome',sink:()=>{}})});
 await pool.query(`CREATE FUNCTION email_review_outcome_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.delivery_state<>OLD.delivery_state THEN RAISE EXCEPTION 'synthetic review persistence failure'; END IF; RETURN NEW; END $$`);
 await pool.query('CREATE TRIGGER email_review_outcome_failure BEFORE UPDATE ON email_verification_token FOR EACH ROW EXECUTE FUNCTION email_review_outcome_failure()');
 try{
  const r=await register();expect(attempts).toBe(1);expect(r.statusCode).toBe(503);expect(r.json().error.code).toBe('email_delivery_unknown');
  expect(responseCookie(r)).toBeDefined();
  expect((await pool.query('SELECT count(*)::int AS n FROM account')).rows[0]!.n).toBe(0);
  expect((await pool.query('SELECT count(*)::int AS n FROM pending_email_registration')).rows[0]!.n).toBe(1);
  expect((await pool.query('SELECT count(*)::int AS n FROM email_verification_admission')).rows[0]!.n).toBe(1);
  expect((await pool.query('SELECT delivery_state FROM email_verification_token')).rows[0]!.delivery_state).toBe('pending');
 }finally{await pool.query('DROP TRIGGER email_review_outcome_failure ON email_verification_token');await pool.query('DROP FUNCTION email_review_outcome_failure()');}
});
