import { beforeAll, beforeEach, afterAll, afterEach, describe, expect, it } from 'vitest';
import { createHash, createHmac } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbPool } from '@n4/db';
import { createLogger } from '@n4/shared';
import { buildServer } from '../../apps/api/src/server.js';
import { testApiConfig } from '../helpers/config.js';
import { migratedPool, truncateAll } from '../helpers/db.js';
import { runErasureJob, NOOP_PHOTO_STORE } from '../../apps/recognizer/src/consent/erasure-job.js';

let pool: DbPool; let app: FastifyInstance;
let sign: (nonce: string, id?: number) => Promise<{ widget_user: Record<string, unknown>; nonce: string }>;
const config = testApiConfig({ rateLimits: { mutatePerMinute: 1000, readPerMinute: 1000 } });
const origin = config.appOrigin;
beforeAll(async () => {
  pool = await migratedPool('n4-tests-telegram-browser');
  sign = async (nonce, id = 987654321) => {
    const user = { id, first_name: 'Test', auth_date: Math.floor(Date.now()/1000) };
    const check = Object.entries(user).sort(([a],[b]) => a.localeCompare(b)).map(([key,value]) => `${key}=${value}`).join('\n');
    const hash = createHmac('sha256', createHash('sha256').update(config.telegramBotToken).digest()).update(check).digest('hex');
    return { widget_user: { ...user, hash }, nonce };
  };
});
beforeEach(async () => {
  await truncateAll(pool);
  app = buildServer({ pool, config, logger: createLogger({ service: 'test', sink: () => undefined }) });
  await app.ready();
});
afterEach(async () => { await app.close(); });
afterAll(async () => { await pool.end(); });
async function challenge(cookie?: string) {
  const response = await app.inject({ method: 'POST', url: '/api/v1/auth/telegram/browser/challenge', headers: { origin, ...(cookie ? { cookie } : {}) } });
  expect(response.statusCode).toBe(200);
  const raw = response.headers['set-cookie'];
  const nextCookie = typeof raw === 'string' ? raw.split(';')[0]! : cookie!;
  return { ...response.json().data as { nonce: string; client_id: number; expires_at: string }, cookie: nextCookie };
}
function finish(cookie: string, token: unknown, requestOrigin = origin) {
  return app.inject({ method: 'POST', url: '/api/v1/auth/telegram/browser', headers: { cookie, origin: requestOrigin }, payload: token && typeof token === 'object' ? token as Record<string, unknown> : { widget_user: token } });
}

describe('Telegram browser login, signed Login Widget and real PostgreSQL', () => {
  it('only same-origin challenges, stores a nonce hash and binds login to its own browser', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/v1/auth/telegram/browser/challenge', headers: { origin: 'https://other.invalid' } })).statusCode).toBe(403);
    const a = await challenge(); const b = await challenge();
    const stored = await pool.query(`SELECT nonce_hash FROM telegram_browser_challenge`);
    expect(stored.rows.map((row) => row.nonce_hash)).toContain(createHash('sha256').update(a.nonce).digest('hex'));
    expect(JSON.stringify(stored.rows)).not.toContain(a.nonce);
    const token = await sign(a.nonce);
    expect((await finish(b.cookie, token)).statusCode).toBe(401);
    expect((await finish(a.cookie, token, 'https://other.invalid')).statusCode).toBe(403);
    expect(Number((await pool.query(`SELECT count(*) FROM account`)).rows[0]!.count)).toBe(0);
    const response = await finish(a.cookie, token);
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const me = await app.inject({ url: '/api/v1/auth/me', headers: { cookie: a.cookie } });
    expect(me.json().data.authenticated).toBe(true);
    expect((await finish(a.cookie, token)).statusCode).toBe(401);
    const refreshed = await challenge(a.cookie);
    expect((await finish(a.cookie, { ...token, nonce: refreshed.nonce })).statusCode).toBe(401);
    expect((await pool.query(`SELECT telegram_user_id FROM account`)).rows[0]!.telegram_user_id).toBe('987654321');
  });
  it('a restart invalidates the previous unused challenge; expiry and bad tokens cannot create accounts', async () => {
    const a = await challenge(); const b = await challenge(a.cookie);
    expect((await finish(a.cookie, await sign(a.nonce))).statusCode).toBe(401);
    expect((await finish(a.cookie, 'unsigned')).statusCode).toBe(401);
    await pool.query(`UPDATE telegram_browser_challenge SET expires_at=now()-interval '1 second'`);
    expect((await finish(a.cookie, await sign(b.nonce))).statusCode).toBe(401);
    expect(Number((await pool.query(`SELECT count(*) FROM account`)).rows[0]!.count)).toBe(0);
  });
  it('20 concurrent completions commit one login and one account', async () => {
    const a = await challenge(); const token = await sign(a.nonce);
    const results = await Promise.all(Array.from({ length: 20 }, () => finish(a.cookie, token)));
    expect(results.filter((response) => response.statusCode === 200)).toHaveLength(1);
    expect(results.every((response) => [200,401].includes(response.statusCode))).toBe(true);
    expect(Number((await pool.query(`SELECT count(*) FROM account`)).rows[0]!.count)).toBe(1);
    expect(Number((await pool.query(`SELECT count(*) FROM telegram_login_replay`)).rows[0]!.count)).toBe(1);
  });
  it('refresh and callback waiting on the same session do not invert row locks', async () => {
    await app.close();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let reached = false;
    const observedPool = new Proxy(pool, { get(target, property) {
      if (property === 'connect') return async () => {
        const client = await target.connect();
        return new Proxy(client, { get(value, key) {
          const method = Reflect.get(value, key);
          if (key === 'query') return async (...args: unknown[]) => {
            const result = await Reflect.apply(method, value, args);
            if (typeof args[0] === 'string' && /FOR (?:NO KEY )?UPDATE OF ds/.test(args[0])) { reached = true; await gate; }
            return result;
          };
          return typeof method === 'function' ? method.bind(value) : method;
        } });
      };
      const value = Reflect.get(target, property);
      return typeof value === 'function' ? value.bind(target) : value;
    } });
    // Initial challenge must complete before arming the row-lock barrier.
    let armed = false;
    const armedPool = new Proxy(pool, { get(target, property) {
      const value = Reflect.get(armed ? observedPool : target, property);
      return typeof value === 'function' ? value.bind(armed ? observedPool : target) : value;
    } });
    app = buildServer({ pool: armedPool, config, logger: createLogger({ service: 'test', sink: () => undefined }) });
    await app.ready();
    const a = await challenge(); const token = await sign(a.nonce);
    armed = true;
    const refresh = app.inject({ method: 'POST', url: '/api/v1/auth/telegram/browser/challenge', headers: { origin, cookie: a.cookie } }).then((response) => response);
    let completion;
    try {
      for (let n=0;!reached && n<100;n++) await new Promise((resolve) => setTimeout(resolve,10));
      expect(reached).toBe(true);
      completion = finish(a.cookie, token).then((response) => response);
      let blocked = false;
      for (let n=0;n<100;n++) {
        const row = (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name='n4-tests-telegram-browser' AND wait_event_type='Lock'`)).rows[0]!;
        if (row.n >= 1) { blocked = true; break; }
        await new Promise((resolve) => setTimeout(resolve,10));
      }
      expect(blocked).toBe(true);
      release();
      expect((await refresh).statusCode).toBe(200);
      expect((await completion).statusCode).toBe(401);
    } finally { release(); await Promise.allSettled([refresh, completion]); }
  });
  it('erasing accounts reject login and roll back nonce consumption', async () => {
    await pool.query(`INSERT INTO account (telegram_user_id,status,deletion_requested_at) VALUES ('987654321','erasing',now())`);
    const a = await challenge();
    expect((await finish(a.cookie, await sign(a.nonce))).statusCode).toBe(409);
    expect((await pool.query(`SELECT used_at FROM telegram_browser_challenge`)).rows[0]!.used_at).toBeNull();
    expect(Number((await pool.query(`SELECT count(*) FROM account`)).rows[0]!.count)).toBe(1);
  });
  it('erasure removes outstanding browser challenges before the session is detached', async () => {
    const a = await challenge(); const token = await sign(a.nonce);
    const account = (await pool.query<{ id: string }>(`INSERT INTO account (telegram_user_id,status,deletion_requested_at) VALUES ('987654321','erasing',now()) RETURNING id`)).rows[0]!;
    await pool.query(`UPDATE device_session SET account_id=$1`, [account.id]);
    expect((await runErasureJob({ pool, photoStore: NOOP_PHOTO_STORE, logger: createLogger({ service: 'test', sink: () => undefined }) })).erased).toBe(1);
    expect(Number((await pool.query(`SELECT count(*) FROM telegram_browser_challenge`)).rows[0]!.count)).toBe(0);
    expect((await finish(a.cookie, token)).statusCode).toBe(401);
    expect(Number((await pool.query(`SELECT count(*) FROM account`)).rows[0]!.count)).toBe(1);
  });
});
