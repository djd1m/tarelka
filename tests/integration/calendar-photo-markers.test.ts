import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import type { DbPool } from '@n4/db';
import { createLogger } from '@n4/shared';
import { buildServer } from '../../apps/api/src/server.js';
import { createFakePaymentProvider } from '../../apps/api/src/payments/fake.js';
import { getPhotoDays, SELECT_PHOTO_DAYS } from '../../apps/api/src/diary/get-photo-days.js';
import { registerDiaryPhotoDaysRoute } from '../../apps/api/src/routes/diary-photo-days.js';
import { hashSessionToken, SESSION_COOKIE_NAME } from '../../apps/api/src/session/create-device-session.js';
import { migratedPool, seedPhoto, truncateAll } from '../helpers/db.js';
import { deviceSession, seedRecognition, type DeviceFixture } from '../helpers/diary.js';
import { testScanApiConfig } from '../helpers/scan-config.js';
import type { VerificationMessage } from '../../apps/api/src/email/mailer.js';
import { confirmedRegistration, EMAIL_TEST_ORIGIN, TEST_MAIL_CONFIG } from '../helpers/email-registration.js';

let pool: DbPool, app: FastifyInstance;
const captures: VerificationMessage[] = [];
beforeAll(async () => { pool = await migratedPool('n4-calendar-photo-markers'); app = buildServer({ pool, config: { ...testScanApiConfig(), appOrigin: EMAIL_TEST_ORIGIN, mail: TEST_MAIL_CONFIG }, mailCapture: async message => { captures.push(message); }, logger: createLogger({ service: 'test', sink: () => {} }), payments: createFakePaymentProvider() }); await app.ready(); });
afterAll(async () => { await app?.close(); await pool?.end(); });
beforeEach(async () => { await truncateAll(pool); captures.length = 0; });
const cookies = (owner: DeviceFixture) => ({ [SESSION_COOKIE_NAME]: owner.token });
const read = (owner: DeviceFixture, month = '2024-02', extra = '') => app.inject({ url: `/api/v1/diary/photo-days?month=${encodeURIComponent(month)}${extra}`, cookies: cookies(owner) });
async function scan(owner: DeviceFixture, date: string, status: 'done' | 'queued' | 'failed' | 'refused' = 'done', accountId: string | null = null, withPhoto = true) {
  const id = await seedRecognition(pool, { deviceSessionId: owner.sessionId, accountId, status });
  const photoId = withPhoto ? await seedPhoto(pool, owner.sessionId, id) : null;
  await pool.query(`UPDATE recognition SET photo_id=$2, created_at=$3, finished_at='2024-03-04T00:00Z' WHERE id=$1`, [id, photoId, date]);
  return { id, photoId };
}
async function account() { return (await pool.query<{ id: string }>(`INSERT INTO account (email,password_hash,status) VALUES (gen_random_uuid()::text || '@fixture.test','unused-fixture-hash','active') RETURNING id`)).rows[0]!.id; }

describe('owned calendar month API on PostgreSQL', () => {
  it('returns only distinct owned done creation days in Moscow, retaining TTL-purged and deleted-diary marks', async () => {
    const a = await deviceSession(app, pool, '203.0.113.1'), b = await deviceSession(app, pool, '203.0.114.1');
    await scan(a, '2024-01-31T20:59:59Z'); // outside Moscow February
    const kept = await scan(a, '2024-01-31T21:00:00Z');
    await scan(a, '2024-02-01T20:59:59Z'); // same Moscow day, completed later
    await scan(a, '2024-02-29T20:59:59Z');
    await scan(a, '2024-02-29T21:00:00Z'); // Moscow March
    for (const status of ['queued', 'failed', 'refused'] as const) await scan(a, '2024-02-05T00:00Z', status);
    await scan(a, '2024-02-06T00:00Z', 'done', null, false);
    await scan(b, '2024-02-07T00:00Z');
    await pool.query(`UPDATE photo SET file_state='purged' WHERE id=$1`, [kept.photoId]);
    await pool.query(`INSERT INTO diary_entry (owner_key,recognition_id,eaten_on,meal_slot,items,source_snapshot,kcal_total,protein_total,fat_total,carb_total,deleted_at) VALUES ($1,$2,'2024-02-15','lunch','[]','{}',0,0,0,0,now())`, [a.sessionId, kept.id]);
    const response = await read(a, '2024-02', `&owner_key=${b.sessionId}`);
    expect(response.statusCode).toBe(200); expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.json().data).toEqual({ month: '2024-02', days: ['2024-02-01', '2024-02-29'] });
    expect(response.body).not.toMatch(/photo_id|object_key|https:|photo_url/);
    expect((await read(b)).json().data.days).toEqual(['2024-02-07']);
  });
  it('rejects missing/unknown sessions and malformed, duplicate, future or injected months without exposing rows', async () => {
    expect((await app.inject({ url: '/api/v1/diary/photo-days?month=2024-02' })).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/v1/diary/photo-days?month=2024-02', cookies: { [SESSION_COOKIE_NAME]: 'unknown' } })).statusCode).toBe(401);
    const owner = await deviceSession(app, pool, '203.0.113.1'); await scan(owner, '2024-02-02T00:00Z');
    for (const month of ['', '2019-12', '2099-01', '2024-13', '2024-2', "2024-02' OR 1=1 --", '<script>']) { const response = await read(owner, month); expect(response.statusCode).toBe(422); expect(response.json().data).toBeUndefined(); }
    expect((await read(owner, '2024-02', '&month=2024-03')).statusCode).toBe(422);
    expect((await pool.query('SELECT id FROM recognition')).rows).toHaveLength(1);
  });
  it('moves anonymous marks on real login, hides them after logout/switch on the same cookie and rejects inactive accounts', async () => {
    const owner = await deviceSession(app, pool, '203.0.113.1'); await scan(owner, '2024-02-02T00:00Z');
    const register = (email: string) => confirmedRegistration(app, captures, email, 'fixture-password', owner.token);
    expect((await register('a@fixture.test')).statusCode).toBe(201);
    const a = (await pool.query<{ account_id: string }>('SELECT account_id FROM device_session WHERE id=$1', [owner.sessionId])).rows[0]!.account_id;
    expect((await read(owner)).json().data.days).toEqual(['2024-02-02']);
    expect((await app.inject({ method: 'POST', url: '/api/v1/auth/logout', cookies: cookies(owner) })).statusCode).toBe(200);
    expect((await read(owner)).json().data.days).toEqual([]);
    expect((await register('b@fixture.test')).statusCode).toBe(201);
    const b = (await pool.query<{ account_id: string }>('SELECT account_id FROM device_session WHERE id=$1', [owner.sessionId])).rows[0]!.account_id;
    await scan(owner, '2024-02-03T00:00Z', 'done', b);
    await scan(owner, '2024-02-04T00:00Z', 'done', null); // original device must not expand account scope
    expect((await read(owner)).json().data.days).toEqual(['2024-02-03']);
    expect((await app.inject({ method: 'POST', url: '/api/v1/auth/login', cookies: cookies(owner), payload: { email: 'a@fixture.test', password: 'fixture-password' } })).statusCode).toBe(200);
    expect((await read(owner)).json().data.days).toEqual(['2024-02-02', '2024-02-04']); // existing login transfers the NULL-owned scan
    for (const status of ['erasing', 'erased']) { await pool.query('UPDATE account SET status=$2 WHERE id=$1', [a, status]); expect((await read(owner)).statusCode).toBe(404); }
  });
  it('cuts off future Moscow days and includes the new day exactly at midnight', async () => {
    const owner = await deviceSession(app, pool, '203.0.113.1');
    await scan(owner, '2024-02-28T20:59:59Z'); await scan(owner, '2024-02-28T21:00:00Z');
    expect(await getPhotoDays(pool, hashSessionToken(owner.token), '2024-02', new Date('2024-02-28T20:59:59Z'))).toMatchObject({ days: ['2024-02-28'] });
    expect(await getPhotoDays(pool, hashSessionToken(owner.token), '2024-02', new Date('2024-02-28T21:00:00Z'))).toMatchObject({ days: ['2024-02-28', '2024-02-29'] });
    expect(await getPhotoDays(pool, hashSessionToken(owner.token), '2024-03', new Date('2024-02-28T21:00:00Z'))).toEqual({ outcome: 'invalid_month' });
  });
  it.each(['switch', 'logout', 'erasing'])('reads fresh session binding/status when %s commits before the data statement', async (change) => {
    const owner = await deviceSession(app, pool, '203.0.113.1'), a = await account(), b = await account();
    await pool.query('UPDATE device_session SET account_id=$2 WHERE id=$1', [owner.sessionId, a]);
    await scan(owner, '2024-02-02T00:00Z', 'done', a); await scan(owner, '2024-02-03T00:00Z', 'done', b);
    let release!: () => void, entered!: () => void;
    const gate = new Promise<void>((yes) => { release = yes; }), waiting = new Promise<void>((yes) => { entered = yes; });
    const delayed = { query: async (sql: string, params: unknown[]) => { if (sql === SELECT_PHOTO_DAYS) { entered(); await gate; } return pool.query(sql, params); } } as unknown as DbPool;
    const isolated = Fastify(); isolated.register(cookie); registerDiaryPhotoDaysRoute(isolated, delayed); await isolated.ready();
    const request = isolated.inject({ url: '/api/v1/diary/photo-days?month=2024-02', cookies: cookies(owner) }).then((response) => response);
    await waiting;
    if (change === 'erasing') await pool.query(`UPDATE account SET status='erasing' WHERE id=$1`, [a]);
    else await pool.query('UPDATE device_session SET account_id=$2 WHERE id=$1', [owner.sessionId, change === 'switch' ? b : null]);
    release(); const response = await request;
    expect(response.statusCode).toBe(change === 'erasing' ? 404 : 200);
    if (change !== 'erasing') expect(response.json().data.days).toEqual(change === 'switch' ? ['2024-02-03'] : []);
    await isolated.close();
  });
});
