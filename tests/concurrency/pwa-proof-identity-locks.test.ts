import { beforeAll, beforeEach, afterAll, describe, expect, it } from 'vitest';
import { lockIdentityParticipants, lockScanBudget, retireForeignPwaProof, type DbPool } from '@n4/db';
import { linkSessionToAccount } from '../../apps/api/src/auth/link-session-to-account.js';
import { migratedPool, truncateAll, seedSession } from '../helpers/db.js';

let pool: DbPool;
beforeAll(async () => { pool = await migratedPool('n4-pwa-proof-locks'); });
beforeEach(async () => { await truncateAll(pool); });
afterAll(async () => { await pool.end(); });
const A = '00000000-0000-4000-8000-000000000001', B = '00000000-0000-4000-8000-000000000002', proof = 'a'.repeat(64);
async function waiting(pid: number) {
  for (let n = 0; n < 200; n++) {
    if ((await pool.query('SELECT 1 FROM pg_stat_activity WHERE pid=$1 AND wait_event_type=\'Lock\'', [pid])).rowCount) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('Actual PostgreSQL lock wait was not observed');
}
describe('Foreign installation proof resolves all participants before notification FK locks', () => {
  for (const first of ['money', 'identity'] as const) it(`${first} first: old A proof and new B session complete without a cross-account FK cycle`, async () => {
    await pool.query(`INSERT INTO account(id,email,password_hash) VALUES($1,'a@fixture.test','unused'),($2,'b@fixture.test','unused')`, [A, B]);
    const oldSession = await seedSession(pool, `old-proof-${first}`), newSession = await seedSession(pool, `new-proof-${first}`);
    await pool.query('UPDATE device_session SET account_id=$2 WHERE id=$1', [oldSession.id, A]);
    await pool.query(`INSERT INTO pwa_installation(device_session_id,account_id,install_token_hash,state,endpoint_digest,secret_ciphertext,secret_key_id,secret_nonce,secret_tag,vapid_key_id)
      VALUES($1,$2,$3,'active',repeat('b',64),decode('0102','hex'),'fixture',decode(repeat('00',12),'hex'),decode(repeat('00',16),'hex'),'fixture')`, [oldSession.id, A, proof]);
    const money = await pool.connect(), identity = await pool.connect(); let pending: Promise<unknown> | undefined;
    try {
      const moneyPid = (await money.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
      const identityPid = (await identity.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
      await money.query('BEGIN'); await identity.query('BEGIN'); await money.query("SET LOCAL statement_timeout='2000ms'"); await identity.query("SET LOCAL statement_timeout='3000ms'"); await lockScanBudget(identity);
      const resolve = async () => {
        const participants = await lockIdentityParticipants(identity, { accountIds: [B], sessionIds: [newSession.id], installationHashes: [proof] });
        expect(participants.accounts.map(a => a.id)).toEqual([A, B]); expect(participants.sessions.map(s => s.id).sort()).toEqual([oldSession.id, newSession.id].sort());
      };
      if (first === 'money') {
        await money.query('SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE', [B]); pending = resolve(); await waiting(identityPid);
        await money.query(`INSERT INTO notification(account_id,kind,amount_minor) VALUES($1,'commission_accrued',100)`, [A]); await money.query('COMMIT'); await pending;
        expect(await retireForeignPwaProof(identity, proof, newSession.id)).toBe(true);
        await linkSessionToAccount(identity, { sessionId: newSession.id, accountId: B, sessionWasUnlinked: true }); await identity.query('COMMIT');
      } else {
        await resolve(); pending = money.query('SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE', [B]); await waiting(moneyPid);
        expect(await retireForeignPwaProof(identity, proof, newSession.id)).toBe(true);
        await linkSessionToAccount(identity, { sessionId: newSession.id, accountId: B, sessionWasUnlinked: true }); await identity.query('COMMIT'); await pending;
        await money.query(`INSERT INTO notification(account_id,kind,amount_minor) VALUES($1,'commission_accrued',100)`, [A]); await money.query('COMMIT');
      }
      expect((await pool.query('SELECT account_id FROM device_session WHERE id=$1', [oldSession.id])).rows[0]!.account_id).toBe(A);
      expect((await pool.query('SELECT account_id FROM device_session WHERE id=$1', [newSession.id])).rows[0]!.account_id).toBe(B);
      expect((await pool.query('SELECT state,secret_ciphertext,generation::text FROM pwa_installation')).rows).toEqual([{ state: 'revoked', secret_ciphertext: null, generation: '2' }]);
      expect((await pool.query('SELECT account_id,amount_minor FROM notification')).rows).toEqual([{ account_id: A, amount_minor: 100 }]);
    } finally { await money.query('ROLLBACK'); await pending?.catch(() => undefined); await identity.query('ROLLBACK'); money.release(); identity.release(); }
  });
});
