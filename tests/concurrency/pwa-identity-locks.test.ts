import { beforeAll, beforeEach, afterAll, describe, expect, it } from 'vitest';
import { lockIdentityParticipants, lockScanBudget, type DbPool } from '@n4/db';
import { linkSessionToAccount } from '../../apps/api/src/auth/link-session-to-account.js';
import { migratedPool, truncateAll, seedSession } from '../helpers/db.js';

let pool: DbPool;
beforeAll(async () => { pool = await migratedPool('n4-test-pwa-identity-locks'); });
beforeEach(async () => { await truncateAll(pool); });
afterAll(async () => { await pool.end(); });
const A = '00000000-0000-4000-8000-000000000001';
const B = '00000000-0000-4000-8000-000000000002';

async function waitForLock(pid: number): Promise<void> {
  const until = Date.now() + 2000;
  while (Date.now() < until) {
    const state = (await pool.query<{ waiting: boolean }>(`SELECT wait_event_type='Lock' AS waiting
      FROM pg_stat_activity WHERE pid=$1`, [pid])).rows[0];
    if (state?.waiting) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('Expected actual PostgreSQL lock contention was not observed');
}

describe('PWA identity participant locks against monetary notification foreign keys', () => {
  for (const first of ['money', 'identity'] as const) {
    it(`${first} first: cross-account notification and actual identity link both commit`, async () => {
      await pool.query(`INSERT INTO account(id,telegram_user_id,tier,status) VALUES($1,'994000001','free','active'),($2,'994000002','free','active')`, [A, B]);
      const session = await seedSession(pool, `pwa-identity-${first}`);
      await pool.query('UPDATE device_session SET account_id=$2 WHERE id=$1', [session.id, A]);
      await pool.query(`INSERT INTO pwa_installation(device_session_id,account_id,install_token_hash,state,
        endpoint_digest,secret_ciphertext,secret_key_id,secret_nonce,secret_tag,vapid_key_id)
        VALUES($1,$2,repeat('a',64),'active',repeat('b',64),decode('0102','hex'),'fixture',
          decode(repeat('00',12),'hex'),decode(repeat('00',16),'hex'),'fixture')`, [session.id, A]);
      const money = await pool.connect(), identity = await pool.connect();
      let pending: Promise<unknown> | undefined;
      try {
        const moneyPid = (await money.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
        const identityPid = (await identity.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
        await money.query('BEGIN'); await identity.query('BEGIN');
        await money.query("SET LOCAL statement_timeout='2000ms'");
        await identity.query("SET LOCAL statement_timeout='3000ms'");
        await lockScanBudget(identity);
        if (first === 'money') {
          await money.query('SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE', [B]);
          pending = lockIdentityParticipants(identity, { accountIds: [B], sessionIds: [session.id] });
          await waitForLock(identityPid);
          // A is already locked by identity while it waits on B. The real FK to A
          // must remain compatible; a FOR UPDATE mutation creates the A/B cycle.
          await money.query(`INSERT INTO notification(account_id,kind,amount_minor)
            VALUES($1,'commission_accrued',100)`, [A]);
          await money.query('COMMIT');
          await pending;
          await linkSessionToAccount(identity, { sessionId: session.id, accountId: B, sessionWasUnlinked: false });
          await identity.query('COMMIT');
        } else {
          await lockIdentityParticipants(identity, { accountIds: [B], sessionIds: [session.id] });
          pending = money.query('SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE', [B]);
          await waitForLock(moneyPid);
          await linkSessionToAccount(identity, { sessionId: session.id, accountId: B, sessionWasUnlinked: false });
          await identity.query('COMMIT');
          await pending;
          await money.query(`INSERT INTO notification(account_id,kind,amount_minor)
            VALUES($1,'commission_accrued',100)`, [A]);
          await money.query('COMMIT');
        }
        expect((await pool.query('SELECT account_id FROM device_session WHERE id=$1', [session.id])).rows[0]?.account_id).toBe(B);
        expect((await pool.query('SELECT account_id,amount_minor FROM notification')).rows).toEqual([{ account_id: A, amount_minor: 100 }]);
        expect((await pool.query('SELECT state,generation::text,secret_ciphertext FROM pwa_installation')).rows)
          .toEqual([{ state: 'revoked', generation: '2', secret_ciphertext: null }]);
      } finally {
        await money.query('ROLLBACK');
        await pending?.catch(() => undefined);
        await identity.query('ROLLBACK');
        money.release(); identity.release();
      }
    });
  }
});
