import { createHash, createHmac, randomBytes } from 'node:crypto';
import { retireForeignPwaProof, lockIdentityParticipants, lockScanBudget, withTransaction, type DbClient, type DbPool } from '@n4/db';
import { createOrReuseDeviceSession, hashSessionToken } from '../session/create-device-session.js';
import { linkSessionToAccount } from '../auth/link-session-to-account.js';
import { verifyPassword } from '../auth/password.js';
import type { DeliveryState } from './mailer.js';

export class EmailError extends Error {
  constructor(public readonly status: number, public readonly code: string, public readonly retryAfter?: number) { super(code); }
}
export const tokenDigest = (token: string): string => createHash('sha256').update(token).digest('hex');
interface Session { id: string; cookie_token_hash: string; account_id: string | null }
interface Token { id: string; account_id: string | null; pending_registration_id: string | null; issuing_session_hash: string; email_snapshot: string }
interface Pending { id: string; email: string; password_hash: string }
export interface Issuance { id: string; token: string; email: string; registration: boolean; issuedCookie?: string; clearPwaCookie?: boolean }
const invalid = (): never => { throw new EmailError(410,'verification_invalid'); };

export class EmailVerificationStore {
  constructor(private readonly pool: DbPool, private readonly abuseKey: string) {}
  private key(kind: string, value: string): string { return createHmac('sha256',Buffer.from(this.abuseKey,'hex')).update(kind+'\0'+value).digest('hex'); }
  private async session(db: DbClient, hash: string): Promise<Session | undefined> {
    return (await db.query<Session>('SELECT id,cookie_token_hash,account_id FROM device_session WHERE cookie_token_hash=$1',[hash])).rows[0];
  }
  private async lockSessions(db: DbClient, hashes: string[]): Promise<Session[]> {
    return (await db.query<Session>(`SELECT id,cookie_token_hash,account_id FROM device_session
      WHERE cookie_token_hash=ANY($1::text[]) ORDER BY id FOR NO KEY UPDATE`,[[...new Set(hashes)].sort()])).rows;
  }
  async cleanup(): Promise<void> {
    await withTransaction(this.pool,async db=>{
      await db.query(`DELETE FROM email_verification_admission WHERE id IN (SELECT id FROM email_verification_admission
        WHERE created_at<clock_timestamp()-interval '1 hour' ORDER BY created_at LIMIT 100 FOR UPDATE SKIP LOCKED)`);
      await db.query(`DELETE FROM email_verification_token WHERE id IN (SELECT id FROM email_verification_token
        WHERE COALESCE(used_at,expires_at)<clock_timestamp()-interval '7 days' ORDER BY created_at LIMIT 100 FOR UPDATE SKIP LOCKED)`);
      await db.query(`DELETE FROM pending_email_registration WHERE id IN (SELECT id FROM pending_email_registration
        WHERE expires_at<=clock_timestamp() ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED)`);
    });
  }
  private async admission(db: DbClient, email: string, ip: string): Promise<void> {
    const emailHash=this.key('email',email),ipHash=this.key('ip-prefix',ip);
    for (const key of ['n4-email:capacity','n4-email:e:'+emailHash,'n4-email:i:'+ipHash,'n4-email:p:'+emailHash+':'+ipHash].sort()) {
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
    }
    const capacity=(await db.query<{full:boolean}>(`SELECT
      (SELECT count(*) FROM email_verification_token)>=10000 OR
      (SELECT count(*) FROM email_verification_admission)>=10000 OR
      (SELECT count(*) FROM pending_email_registration)>=10000 AS full`)).rows[0];
    if (!capacity || capacity.full) throw new EmailError(503,'email_capacity');
    const now=(await db.query<{at:Date}>('SELECT clock_timestamp() AS at')).rows[0]!.at.getTime();
    const rows=(await db.query<{email_hash:string;ip_hash:string;created_at:Date}>(`SELECT email_hash,ip_hash,created_at
      FROM email_verification_admission WHERE created_at>clock_timestamp()-interval '1 hour'
      AND (email_hash=$1 OR ip_hash=$2) ORDER BY created_at`,[emailHash,ipHash])).rows;
    const byEmail=rows.filter(r=>r.email_hash===emailHash),byIP=rows.filter(r=>r.ip_hash===ipHash),pair=byEmail.filter(r=>r.ip_hash===ipHash);
    let next=0;
    for (const [matches,limit] of [[byEmail,5],[byIP,30],[pair,5]] as const) {
      if(matches.length>=limit) next=Math.max(next,matches[matches.length-limit]!.created_at.getTime()+3600000);
    }
    if(byEmail.length)next=Math.max(next,byEmail[byEmail.length-1]!.created_at.getTime()+60000);
    if(next>now)throw new EmailError(429,'rate_limited',Math.max(1,Math.ceil((next-now)/1000)));
    await db.query('INSERT INTO email_verification_admission(email_hash,ip_hash) VALUES($1,$2)',[emailHash,ipHash]);
  }
  async issue(input: { cookie?: string; ip: string; installationHash?: string; registration?: {email: string; passwordHash: string} }): Promise<Issuance | null> {
    await this.cleanup();
    return withTransaction(this.pool,async db=>{
      await lockScanBudget(db);
      const hash=input.cookie ? hashSessionToken(input.cookie):'';
      await lockIdentityParticipants(db,{sessionHashes:hash?[hash]:[],installationHashes:input.installationHash?[input.installationHash]:[]});
      const session=await this.session(db,hash);
      let email: string, accountId: string | null=null;
      if(input.registration) {
        if(session?.account_id)throw new EmailError(409,'already_authenticated');
        email=input.registration.email;
        if((await db.query("SELECT 1 FROM account WHERE lower(email)=$1 AND status<>'erased'",[email])).rowCount)throw new EmailError(409,'email_taken');
      } else {
        if(!session?.account_id)throw new EmailError(401,'authentication_required');
        const account=(await db.query<{email:string|null;status:string;email_verified_at:Date|null}>(
          'SELECT email,status,email_verified_at FROM account WHERE id=$1 FOR NO KEY UPDATE',[session.account_id])).rows[0];
        if(!account || account.status!=='active')throw new EmailError(409,'account_erasing');
        if(!account.email)throw new EmailError(409,'email_missing');
        if(account.email_verified_at)return null;
        email=account.email;accountId=session.account_id;
      }
      await this.admission(db,email,input.ip);
      let pendingId: string | null=null;
      if(input.registration) {
        const pending=(await db.query<{id:string}>(`INSERT INTO pending_email_registration(email,password_hash,expires_at)
          VALUES($1,$2,clock_timestamp()+interval '24 hours') ON CONFLICT(email) DO UPDATE
          SET password_hash=EXCLUDED.password_hash,created_at=clock_timestamp(),expires_at=EXCLUDED.expires_at RETURNING id`,
        [email,input.registration.passwordHash])).rows[0]!;
        pendingId=pending.id;
      }
      let issuingHash=hash,issuedCookie: string | undefined,clearPwaCookie=false;
      if(input.registration && !session) {
        const created=await createOrReuseDeviceSession(db,{presentedToken:undefined,ipPrefix:input.ip,installationHash:input.installationHash,participantsLocked:true});
        issuedCookie=created.issuedToken!;issuingHash=hashSessionToken(issuedCookie);
        clearPwaCookie=created.clearPwaCookie===true;
      }
      const locked=await this.lockSessions(db,[issuingHash]);
      if(locked.length!==1 || locked[0]!.account_id!==accountId)throw new EmailError(401,'authentication_required');
      clearPwaCookie=await retireForeignPwaProof(db,input.installationHash,locked[0]!.id)||clearPwaCookie;
      await db.query(`UPDATE email_verification_token SET used_at=clock_timestamp()
        WHERE ((account_id=$1 AND $1 IS NOT NULL) OR (pending_registration_id=$2 AND $2 IS NOT NULL)) AND used_at IS NULL`,[accountId,pendingId]);
      const token=randomBytes(32).toString('base64url');
      const row=(await db.query<{id:string}>(`INSERT INTO email_verification_token(account_id,pending_registration_id,email_snapshot,digest,issuing_session_hash,expires_at)
        VALUES($1,$2,$3,$4,$5,clock_timestamp()+interval '24 hours') RETURNING id`,[accountId,pendingId,email,tokenDigest(token),issuingHash])).rows[0]!;
      return {id:row.id,token,email,registration:!!input.registration,clearPwaCookie,...(issuedCookie ? {issuedCookie}: {})};
    });
  }
  async delivery(id: string, state: DeliveryState): Promise<void> {
    await this.pool.query('UPDATE email_verification_token SET delivery_state=$2 WHERE id=$1',[id,state]);
  }
  private async peek(token: string): Promise<Token | undefined> {
    return (await this.pool.query<Token>(`SELECT id,account_id,pending_registration_id,issuing_session_hash,email_snapshot
      FROM email_verification_token WHERE digest=$1 AND used_at IS NULL AND expires_at>clock_timestamp()`,[tokenDigest(token)])).rows[0];
  }
  async confirmExisting(token: string, cookie: string | undefined, installationHash?: string): Promise<boolean> {
    if(!cookie)throw new EmailError(401,'authentication_required');
    const hash=hashSessionToken(cookie);
    const current=(await this.pool.query<Session>('SELECT id,cookie_token_hash,account_id FROM device_session WHERE cookie_token_hash=$1',[hash])).rows[0];
    if(!current?.account_id)throw new EmailError(401,'authentication_required');
    const hint=await this.peek(token);if(!hint?.account_id || hint.account_id!==current.account_id)invalid();
    return withTransaction(this.pool,async db=>{
      await lockScanBudget(db);
      await lockIdentityParticipants(db,{accountIds:[hint!.account_id!],sessionHashes:[hash,hint!.issuing_session_hash],installationHashes:installationHash?[installationHash]:[]});
      const account=(await db.query<{email:string;status:string}>('SELECT email,status FROM account WHERE id=$1 FOR NO KEY UPDATE',[hint!.account_id])).rows[0];
      const hashes=[...new Set([hash,hint!.issuing_session_hash])];const sessions=await this.lockSessions(db,hashes);
      if(!account || account.status!=='active' || sessions.length!==hashes.length || sessions.some(s=>s.account_id!==hint!.account_id))invalid();
      const used=await db.query(`UPDATE email_verification_token SET used_at=clock_timestamp() WHERE digest=$1 AND account_id=$2
        AND email_snapshot=$3 AND used_at IS NULL AND expires_at>clock_timestamp() RETURNING id`,[tokenDigest(token),hint!.account_id,account!.email]);
      if(used.rowCount!==1)invalid();
      await db.query('UPDATE account SET email_verified_at=clock_timestamp() WHERE id=$1',[hint!.account_id]);
      return retireForeignPwaProof(db,installationHash,current.id);
    });
  }
  async completeRegistration(token: string, cookie: string | undefined, password: string | undefined, installationHash?: string): Promise<boolean> {
    if(!cookie)throw new EmailError(401,'authentication_required');
    const hash=hashSessionToken(cookie);
    const current=(await this.pool.query<Session>('SELECT id,cookie_token_hash,account_id FROM device_session WHERE cookie_token_hash=$1',[hash])).rows[0];
    if(!current)throw new EmailError(401,'authentication_required');
    if(current.account_id)throw new EmailError(409,'already_authenticated');
    const hint=await this.peek(token);if(!hint?.pending_registration_id)invalid();
    const snapshot=(await this.pool.query<Pending>('SELECT id,email,password_hash FROM pending_email_registration WHERE id=$1',[hint!.pending_registration_id])).rows[0];
    if(!snapshot)invalid();
    const other=hash!==hint!.issuing_session_hash;
    if(other && password===undefined)throw new EmailError(428,'registration_password_required');
    if(other && !await verifyPassword(snapshot!.password_hash,password!))invalid(); // KDF outside transaction.
    try {
      return await withTransaction(this.pool,async db=>{
        await lockScanBudget(db);
        const hashes=[...new Set([hash,hint!.issuing_session_hash])];
        await lockIdentityParticipants(db,{sessionHashes:hashes,installationHashes:installationHash?[installationHash]:[]});
        const pending=(await db.query<Pending>(`SELECT id,email,password_hash FROM pending_email_registration
          WHERE id=$1 AND expires_at>clock_timestamp() FOR UPDATE`,[snapshot!.id])).rows[0];
        const sessions=await this.lockSessions(db,hashes);
        if(!pending || pending.password_hash!==snapshot!.password_hash || pending.email!==snapshot!.email ||
          sessions.length!==hashes.length || sessions.some(s=>s.account_id!==null))invalid();
        const used=await db.query(`UPDATE email_verification_token SET used_at=clock_timestamp() WHERE digest=$1 AND pending_registration_id=$2
          AND email_snapshot=$3 AND used_at IS NULL AND expires_at>clock_timestamp() RETURNING id`,[tokenDigest(token),pending!.id,pending!.email]);
        if(used.rowCount!==1)invalid();
        const account=(await db.query<{id:string}>(`INSERT INTO account(email,password_hash,tier,status,email_verified_at)
          VALUES($1,$2,'free','active',clock_timestamp()) ON CONFLICT(lower(email)) WHERE status<>'erased' AND email IS NOT NULL
          DO NOTHING RETURNING id`,[pending!.email,pending!.password_hash])).rows[0];
        if(!account)invalid();
        const linked=await linkSessionToAccount(db,{sessionId:current.id,accountId:account!.id,sessionWasUnlinked:true,installationHash});
        await db.query('DELETE FROM pending_email_registration WHERE id=$1',[pending!.id]);
        return linked.clearPwaCookie===true;
      });
    } catch(error) { if((error as {code?:string}).code==='23505')invalid(); throw error; }
  }
}
