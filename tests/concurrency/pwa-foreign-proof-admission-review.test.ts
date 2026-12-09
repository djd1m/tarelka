import { createECDH, createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPwaDispatchRepository, createPwaRepository, type DbPool } from '@n4/db';
import { createLogger, type PwaOptInInput, type PwaPreferences } from '@n4/shared';
import { buildServer } from '../../apps/api/src/server.js';
import { hashPassword } from '../../apps/api/src/auth/password.js';
import { sealPushSecret } from '../../apps/api/src/pwa/crypto.js';
import { migratedPool, truncateAll } from '../helpers/db.js';
import { syntheticPushConfig } from '../helpers/pwa-state.js';
import { testApiConfig } from '../helpers/config.js';

let pool: DbPool, passwordHash: string;
const push = syntheticPushConfig(), password = 'r7-foreign-proof-review-password';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const preferences: PwaPreferences = { timezone: 'UTC', lunch: { enabled: true, time: '12:30' }, dinner: { enabled: true, time: '19:00' }, quiet: { start: '00:00', end: '00:00' }, paused_until: null, show_remaining: true };
function deferred() { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve }; }
function gateAfter(sqlMatches: (text: string, values: readonly unknown[]) => boolean) {
  const entered = deferred(), release = deferred(); let armed = true, holderPid = 0;
  const proxy = new Proxy(pool, { get(target, key) {
    if (key === 'connect') return async () => {
      const client = await target.connect();
      return new Proxy(client, { get(connection, member) {
        if (member === 'query') return async (text: string, values: readonly unknown[] = []) => {
          const result = await connection.query(text, [...values]);
          if (armed && sqlMatches(text, values)) {
            armed = false;
            holderPid = (await connection.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
            entered.resolve(); await release.promise;
          }
          return result;
        };
        const value = Reflect.get(connection, member); return typeof value === 'function' ? value.bind(connection) : value;
      } });
    };
    const value = Reflect.get(target, key); return typeof value === 'function' ? value.bind(target) : value;
  } });
  return { pool: proxy, entered, release, get holderPid() { return holderPid; } };
}
async function waitForGate(entered: Promise<void>) {
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Transaction gate was not reached')), 5000);
    void entered.then(() => { clearTimeout(timer); resolve(); });
  });
}
async function observedBlock(holderPid: number) {
  for (let n = 0; n < 300; n++) {
    if ((await pool.query('SELECT 1 FROM pg_stat_activity WHERE wait_event_type=\'Lock\' AND $1=ANY(pg_blocking_pids(pid))', [holderPid])).rowCount) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('Expected real PostgreSQL wait on the first transaction was not observed');
}
async function actor() {
  const email = `${randomUUID()}@review.example.test`;
  const account = (await pool.query<{ id: string }>('INSERT INTO account(email,password_hash,email_verified_at) VALUES($1,$2,clock_timestamp()) RETURNING id', [email, passwordHash])).rows[0]!.id;
  const token = randomBytes(32).toString('base64url');
  const session = (await pool.query<{ id: string }>(`INSERT INTO device_session(cookie_token_hash,ip_prefix,anonymous_diary_expires_at,account_id) VALUES($1,'198.18.39.0/24',clock_timestamp()+interval '7 days',$2) RETURNING id`, [hash(token), account])).rows[0]!.id;
  const budget = (await pool.query<{ id: string }>('INSERT INTO free_trial_budget(used) VALUES(7) RETURNING id')).rows[0]!.id;
  await pool.query('UPDATE account SET free_trial_budget_id=$2 WHERE id=$1', [account, budget]);
  await pool.query('UPDATE device_session SET free_trial_budget_id=$2 WHERE id=$1', [session, budget]);
  return { account, token, session, email };
}
async function binding(token: string) {
  const repository = createPwaRepository(pool, { sealSecret: (subscription, id, generation) => sealPushSecret(push, subscription, id, generation) });
  const proof = { sessionHash: hash(token), key: randomUUID(), requestHash: hash('{}') };
  const boot = await repository.bootstrap(proof), install = boot.issuedToken!;
  const key = createECDH('prime256v1'); key.generateKeys();
  const input: PwaOptInInput = { expected_generation: 1, confirm_rebind: false, preferences, subscription: { endpoint: `https://updates.push.services.mozilla.com/wpush/v1/${randomUUID()}`, expirationTime: null, keys: { p256dh: key.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') } } };
  await repository.optIn({ ...proof, installHash: hash(install), key: randomUUID(), requestHash: hash(JSON.stringify(input)) }, input);
  return install;
}
beforeAll(async () => { pool = await migratedPool('n4-r7-foreign-proof-admission'); passwordHash = await hashPassword(password); });
beforeEach(async () => { await truncateAll(pool); });
afterAll(async () => { await pool?.end(); });

describe('Independent foreign installation proof versus sender admission barriers', () => {
  for (const first of ['identity', 'admission'] as const) it(`${first} first: missing-session B login and A admission serialize on the surviving installation proof`, async () => {
    const a = await actor(), install = await binding(a.token), b = await actor();
    const dispatcher = createPwaDispatchRepository(pool);
    await pool.query(`UPDATE pwa_schedule SET next_due_at=clock_timestamp()-interval '1 second'`);
    await dispatcher.enqueueDue(true); const claim = (await dispatcher.claim(true, randomUUID()))[0]!; expect(claim).toBeDefined();
    const gate = gateAfter((text, values) => first === 'identity'
      ? text.includes('UPDATE device_session SET account_id = $2') && values[1] === b.account
      : text.includes("UPDATE pwa_dispatch SET status='sending'") && values[0] === claim.dispatchId);
    const app = buildServer({ pool: first === 'identity' ? gate.pool : pool, config: testApiConfig({ rateLimits: { mutatePerMinute: 1000, readPerMinute: 1000 } }), pushConfig: push, logger: createLogger({ service: 'r7-barrier', sink: () => undefined }) });
    await app.ready();
    const login = () => app.inject({ method: 'POST', url: '/api/v1/auth/login', cookies: { n4_pwa_install: install }, payload: { email: b.email, password } });
    let pending: Promise<unknown> | undefined;
    try {
      if (first === 'identity') {
        const identity = login(); pending = identity;
        await waitForGate(gate.entered.promise);
        const admission = dispatcher.admit(claim, true, push.vapidKeyId); pending = Promise.all([identity, admission]);
        await observedBlock(gate.holderPid); gate.release.resolve();
        const [response, admitted] = await Promise.all([identity, admission]);
        expect(response.statusCode, response.body).toBe(200); expect(admitted).toBeNull();
      } else {
        const admission = createPwaDispatchRepository(gate.pool).admit(claim, true, push.vapidKeyId); pending = admission;
        await waitForGate(gate.entered.promise);
        const identity = login(); pending = Promise.all([admission, identity]);
        await observedBlock(gate.holderPid); gate.release.resolve();
        const [admitted, response] = await Promise.all([admission, identity]);
        expect(response.statusCode, response.body).toBe(200); expect(admitted?.payload.free_remaining).toBe(3);
        expect(await dispatcher.complete(claim, { kind: 'accepted' })).toBe(false);
      }
      expect((await pool.query('SELECT account_id FROM device_session WHERE id=$1', [a.session])).rows[0]!.account_id).toBe(a.account);
      expect((await pool.query('SELECT state,generation::text,secret_ciphertext FROM pwa_installation WHERE install_token_hash=$1', [hash(install)])).rows).toEqual([{ state: 'revoked', generation: '2', secret_ciphertext: null }]);
      expect(await dispatcher.claim(true, randomUUID())).toEqual([]);
    } finally { gate.release.resolve(); await pending?.catch(() => undefined); await app.close(); }
  });
});
