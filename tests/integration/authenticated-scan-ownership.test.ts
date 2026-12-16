import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { DbPool } from '@n4/db';
import { createLogger } from '@n4/shared';
import { buildServer } from '../../apps/api/src/server.js';
import type { PhotoStorage } from '../../apps/api/src/photo/store-original.js';
import { runErasureJob } from '../../apps/recognizer/src/consent/erasure-job.js';
import { migratedPool, seedPhoto, truncateAll } from '../helpers/db.js';
import { testApiConfig } from '../helpers/config.js';
import { buildInitData } from '../helpers/telegram.js';
import { deviceSession, getDiary, grantConsent, patchDiary, riceItem, seedRecognition } from '../helpers/diary.js';
import { makeJpegFixture } from '../helpers/image-fixtures.js';
import { buildMultipartBody } from '../helpers/multipart.js';

let pool: DbPool;
let app: FastifyInstance;
let jpeg: Buffer;
let objects: Map<string, Uint8Array>;
let presigned: string[];
let removed: string[];
let beforePutReturns: (() => Promise<void>) | null;
const logger = createLogger({ service: 'test', sink: () => undefined });
beforeAll(async () => { pool = await migratedPool('n4-tests-authenticated-scan-owner'); jpeg = await makeJpegFixture(); });
beforeEach(async () => {
  await truncateAll(pool);
  objects = new Map(); presigned = []; removed = []; beforePutReturns = null;
  const storage: PhotoStorage = {
    async ensureBucket() {},
    async putOriginal(key, value) { objects.set(key, value); await beforePutReturns?.(); },
    async removeObject(key) { removed.push(key); objects.delete(key); },
    async exists(key) { return objects.has(key); },
    async presignedGetUrl(key) { presigned.push(key); const value = objects.get(key); if (!value) throw new Error('test object missing'); return `data:image/jpeg;base64,${Buffer.from(value).toString('base64')}`; },
  };
  app = buildServer({ pool, storage, config: testApiConfig({ rateLimits: { mutatePerMinute: 1000, readPerMinute: 1000 } }), logger });
  await app.ready();
});
afterEach(async () => { await app.close(); });
afterAll(async () => { await pool.end(); });
const cookie = (token: string) => ({ cookie: `n4_session=${token}` });
async function login(telegramId = '910001') {
  const device = await deviceSession(app, pool, '203.0.113.50');
  const response = await app.inject({ method: 'POST', url: '/api/v1/auth/telegram', headers: cookie(device.token), payload: { init_data: buildInitData(telegramId, { queryId: randomUUID() }) } });
  expect(response.statusCode).toBe(200);
  return { ...device, accountId: response.json().data.account_id as string };
}
function sendUpload(token: string) {
  const multipart = buildMultipartBody([{ fieldName: 'photo', filename: 'meal.jpg', contentType: 'image/jpeg', data: jpeg }]);
  return app.inject({ method: 'POST', url: '/api/v1/scans', headers: { ...cookie(token), 'content-type': multipart.contentType, 'idempotency-key': randomUUID() }, payload: multipart.body });
}
async function upload(token: string) {
  const response = await sendUpload(token);
  expect(response.statusCode, response.body).toBe(202);
  return response.json().data.scan_id as string;
}
async function finishRecognition(scanId: string) {
  await pool.query(`UPDATE recognition SET status='done', items=$2::jsonb, db_kcal_total=325, finished_at=now() WHERE id=$1`, [scanId, JSON.stringify([riceItem(250)])]);
  await pool.query(`UPDATE photo SET normalized_object_key=object_key WHERE id=(SELECT photo_id FROM recognition WHERE id=$1)`, [scanId]);
}
const result = (token: string, scanId: string) => app.inject({ url: `/api/v1/scans/${scanId}`, headers: cookie(token) });
const photo = (token: string, scanId: string) => app.inject({ url: `/api/v1/scans/${scanId}/photo`, headers: cookie(token) });
function pausePut() {
  let release!: () => void;
  let arrived!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const reached = new Promise<void>((resolve) => { arrived = resolve; });
  beforePutReturns = async () => { arrived(); await gate; };
  return { reached, release };
}

describe('authenticated upload ownership across devices', () => {
  it('persists account ownership, reopens result/photo on another device and saves one shared diary entry only after consent', async () => {
    const first = await login(); const second = await login();
    expect(first.accountId).toBe(second.accountId);
    const scanId = await upload(first.token);
    expect((await pool.query(`SELECT account_id FROM recognition WHERE id=$1`, [scanId])).rows[0]!.account_id).toBe(first.accountId);
    expect(Number((await pool.query(`SELECT count(*) FROM diary_entry`)).rows[0]!.count)).toBe(0);
    await finishRecognition(scanId);
    expect((await result(second.token, scanId)).statusCode).toBe(200);
    expect((await photo(second.token, scanId)).rawPayload).toEqual(jpeg);
    expect((await patchDiary(app, second.token, scanId, { op: 'confirm' })).statusCode).toBe(403);
    await grantConsent(app, first.token);
    const confirmed = await patchDiary(app, second.token, scanId, { op: 'confirm' });
    expect(confirmed.statusCode).toBe(200);
    const day = confirmed.json().data.entry.eaten_on as string;
    for (const token of [first.token, second.token]) expect((await getDiary(app, token, day)).json().data.entries).toHaveLength(1);
    expect((await patchDiary(app, first.token, scanId, { op: 'confirm' })).statusCode).toBe(200);
    expect(Number((await pool.query(`SELECT count(*) FROM diary_entry`)).rows[0]!.count)).toBe(1);
    const foreign = await login('910002'); const anonymous = await deviceSession(app, pool, '203.0.113.51');
    const calls = presigned.length;
    for (const token of [foreign.token, anonymous.token]) {
      expect((await result(token, scanId)).statusCode).toBe(404);
      expect((await photo(token, scanId)).statusCode).toBe(404);
    }
    expect(presigned).toHaveLength(calls);
  });
  it('keeps the original cookie from reopening an account scan after logout or a switch of account', async () => {
    const original = await login();
    const otherDevice = await login();
    const scanId = await upload(original.token);
    await finishRecognition(scanId);
    await grantConsent(app, original.token);
    expect((await patchDiary(app, original.token, scanId, { op: 'confirm' })).statusCode).toBe(200);
    const openOrder = (token: string) => app.inject({
      method: 'POST', url: '/api/v1/analytics/events', headers: cookie(token),
      payload: { event: 'lenta_open', scan_id: scanId },
    });
    const checkOriginalDenied = async () => {
      const reads = presigned.length;
      expect((await result(original.token, scanId)).statusCode).toBe(404);
      expect((await photo(original.token, scanId)).statusCode).toBe(404);
      expect((await openOrder(original.token)).statusCode).toBe(404);
      expect((await patchDiary(app, original.token, scanId, { op: 'confirm' })).statusCode).toBe(404);
      expect(presigned).toHaveLength(reads);
    };
    expect((await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: cookie(original.token) })).statusCode).toBe(200);
    await grantConsent(app, original.token);
    await checkOriginalDenied();
    const switched = await app.inject({
      method: 'POST', url: '/api/v1/auth/telegram', headers: cookie(original.token),
      payload: { init_data: buildInitData('910003', { queryId: randomUUID() }) },
    });
    expect(switched.statusCode).toBe(200);
    expect(switched.json().data.account_id).not.toBe(original.accountId);
    await grantConsent(app, original.token);
    await checkOriginalDenied();

    expect((await result(otherDevice.token, scanId)).statusCode).toBe(200);
    expect((await photo(otherDevice.token, scanId)).rawPayload).toEqual(jpeg);
    expect((await openOrder(otherDevice.token)).statusCode).toBe(200);
    expect((await patchDiary(app, otherDevice.token, scanId, { op: 'confirm' })).statusCode).toBe(200);
    expect((await pool.query('SELECT owner_key FROM diary_entry')).rows).toEqual([{ owner_key: original.accountId }]);
  });

  it('never returns another diary owner’s entry on an inconsistent legacy conflict', async () => {
    const owner = await login();
    const foreign = await login('910002');
    const scanId = await upload(owner.token);
    await finishRecognition(scanId);
    await grantConsent(app, owner.token);
    expect((await patchDiary(app, owner.token, scanId, { op: 'confirm' })).statusCode).toBe(200);
    await pool.query('UPDATE diary_entry SET owner_key=$2 WHERE recognition_id=$1', [scanId, foreign.accountId]);
    expect((await patchDiary(app, owner.token, scanId, { op: 'confirm' })).statusCode).toBe(404);
    expect((await pool.query('SELECT owner_key FROM diary_entry')).rows).toEqual([{ owner_key: foreign.accountId }]);
  });

  it('keeps anonymous uploads owned by the original device and rejects inactive account reads', async () => {
    const anonymous = await deviceSession(app, pool, '203.0.113.52');
    const other = await deviceSession(app, pool, '203.0.113.53');
    const scanId = await upload(anonymous.token);
    expect((await pool.query(`SELECT account_id FROM recognition WHERE id=$1`, [scanId])).rows[0]!.account_id).toBeNull();
    await finishRecognition(scanId);
    expect((await result(anonymous.token, scanId)).statusCode).toBe(200);
    expect((await photo(anonymous.token, scanId)).statusCode).toBe(200);
    expect((await result(other.token, scanId)).statusCode).toBe(404);
    const owner = await login(); const second = await login(); const owned = await upload(owner.token);
    await finishRecognition(owned);
    await pool.query(`UPDATE account SET status='erasing',deletion_requested_at=now() WHERE id=$1`, [owner.accountId]);
    const calls = presigned.length;
    for (const token of [owner.token, second.token]) {
      expect((await result(token, owned)).statusCode).toBe(404);
      expect((await photo(token, owned)).statusCode).toBe(404);
    }
    expect(presigned).toHaveLength(calls);
    expect((await app.inject({ method: 'POST', url: '/api/v1/scans', headers: cookie(owner.token) })).statusCode).toBe(409);
  });
  it('erasure waits for an after-login queued upload then removes its recognition, diary and photo', async () => {
    const owner = await login();
    const savedScan = await upload(owner.token);
    await finishRecognition(savedScan);
    await grantConsent(app, owner.token);
    expect((await patchDiary(app, owner.token, savedScan, { op: 'confirm' })).statusCode).toBe(200);
    const scanId = await upload(owner.token);
    await pool.query(`UPDATE account SET status='erasing',deletion_requested_at=now() WHERE id=$1`, [owner.accountId]);
    const purged: string[] = [];
    const photoStore = { async purgeObject(key: string) { purged.push(key); objects.delete(key); } };
    const waiting = await runErasureJob({ pool, photoStore, logger });
    expect(waiting.skippedActiveScan).toBe(1);
    expect(waiting.erased).toBe(0);
    await finishRecognition(scanId);
    expect((await runErasureJob({ pool, photoStore, logger })).erased).toBe(1);
    expect(Number((await pool.query(`SELECT count(*) FROM recognition WHERE id=ANY($1::uuid[])`, [[scanId, savedScan]])).rows[0]!.count)).toBe(0);
    expect(Number((await pool.query(`SELECT count(*) FROM diary_entry WHERE owner_key=$1`, [owner.accountId])).rows[0]!.count)).toBe(0);
    expect(purged.length).toBeGreaterThan(0);
    expect((await result(owner.token, scanId)).statusCode).toBe(404);
  });
  it('rejects and cleans an upload whose account was erased while its PUT was in flight', async () => {
    const owner = await login(); const barrier = pausePut();
    const pending = sendUpload(owner.token).then((response) => response);
    try {
      await barrier.reached;
      const request = await app.inject({ method: 'DELETE', url: '/api/v1/account', headers: cookie(owner.token), payload: { confirm: true, scope: 'erase_all' } });
      expect(request.statusCode).toBe(200);
      expect((await runErasureJob({ pool, photoStore: { async purgeObject(key) { objects.delete(key); } }, logger })).erased).toBe(1);
    } finally { barrier.release(); await pending; }
    const response = await pending;
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('account_erasing');
    expect(removed).toHaveLength(1);
    expect(objects.size).toBe(0);
    for (const table of ['recognition', 'photo', 'scan_quota_counter']) expect(Number((await pool.query(`SELECT count(*) FROM ${table}`)).rows[0]!.count)).toBe(0);
    expect((await pool.query(`SELECT account_id FROM device_session WHERE id=$1`, [owner.sessionId])).rows[0]!.account_id).toBeNull();
  });
  it('rejects a stale anonymous upload after login changes its binding during PUT', async () => {
    const device = await deviceSession(app, pool, '203.0.113.56'); const barrier = pausePut();
    const pending = sendUpload(device.token).then((response) => response);
    try {
      await barrier.reached;
      const response = await app.inject({ method: 'POST', url: '/api/v1/auth/telegram', headers: cookie(device.token), payload: { init_data: buildInitData('910001', { queryId: randomUUID() }) } });
      expect(response.statusCode).toBe(200);
    } finally { barrier.release(); await pending; }
    const response = await pending;
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('session_changed');
    expect(removed).toHaveLength(1); expect(objects.size).toBe(0);
    expect(Number((await pool.query(`SELECT count(*) FROM recognition`)).rows[0]!.count)).toBe(0);
  });
  it('erases legacy null-account scans through their session binding, waits for queued work and preserves another explicit owner', async () => {
    const owner = await login(); const foreign = await login('910002');
    const legacy = await upload(owner.token);
    await pool.query(`UPDATE recognition SET account_id=NULL WHERE id=$1`, [legacy]);
    const foreignPhoto = await seedPhoto(pool, owner.sessionId, 'foreign-preserved');
    objects.set('photos/foreign-preserved.jpg', jpeg);
    const foreignScan = await seedRecognition(pool, { deviceSessionId: owner.sessionId, accountId: foreign.accountId });
    await pool.query(`UPDATE recognition SET photo_id=$2 WHERE id=$1`, [foreignScan, foreignPhoto]);
    expect((await app.inject({ method: 'DELETE', url: '/api/v1/account', headers: cookie(owner.token), payload: { confirm: true, scope: 'erase_all' } })).statusCode).toBe(200);
    const purged: string[] = [];
    const photoStore = { async purgeObject(key: string) { purged.push(key); objects.delete(key); } };
    expect((await runErasureJob({ pool, photoStore, logger })).skippedActiveScan).toBe(1);
    expect(Number((await pool.query(`SELECT count(*) FROM recognition WHERE id=$1`, [legacy])).rows[0]!.count)).toBe(1);
    await finishRecognition(legacy);
    expect((await runErasureJob({ pool, photoStore, logger })).erased).toBe(1);
    expect(Number((await pool.query(`SELECT count(*) FROM recognition WHERE id=$1`, [legacy])).rows[0]!.count)).toBe(0);
    expect((await result(owner.token, legacy)).statusCode).toBe(404);
    expect((await photo(owner.token, legacy)).statusCode).toBe(404);
    expect((await pool.query(`SELECT account_id FROM recognition WHERE id=$1`, [foreignScan])).rows[0]!.account_id).toBe(foreign.accountId);
    expect((await pool.query(`SELECT file_state FROM photo WHERE id=$1`, [foreignPhoto])).rows[0]!.file_state).toBe('present');
    expect(objects.has('photos/foreign-preserved.jpg')).toBe(true);
    expect(purged).not.toContain('photos/foreign-preserved.jpg');
  });
  it('retains durable photo ownership after original-device logout and retries failed normalized purge before deleting recognition', async () => {
    const original = await login(); const second = await login();
    const scanId = await upload(original.token);
    await finishRecognition(scanId);
    const savedPhoto = (await pool.query<{ id: string; object_key: string }>(`SELECT p.id,p.object_key FROM photo p JOIN recognition r ON r.photo_id=p.id WHERE r.id=$1`, [scanId])).rows[0]!;
    const normalizedKey = `${savedPhoto.object_key}.normalized.jpg`;
    objects.set(normalizedKey, jpeg);
    await pool.query(`UPDATE photo SET normalized_object_key=$2 WHERE id=$1`, [savedPhoto.id, normalizedKey]);
    expect((await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: cookie(original.token) })).statusCode).toBe(200);
    expect((await pool.query(`SELECT account_id FROM device_session WHERE id=$1`, [original.sessionId])).rows[0]!.account_id).toBeNull();
    await pool.query(`INSERT INTO model_usage_attempt (attempt_id,device_session_id,recognition_id,provider,model_role,cost_usd)
      VALUES ('logged-out-owned',$1,$2,'fake','haiku-4.5',0.01),('unrelated-anonymous',$1,NULL,'fake','haiku-4.5',0.02)`, [original.sessionId, scanId]);
    await pool.query(`INSERT INTO service_event (event_key,type,device_session_id,recognition_id)
      VALUES ('logged-out-owned','lenta_open',$1,$2),('unrelated-anonymous','lenta_open',$1,NULL)`, [original.sessionId, scanId]);
    expect((await app.inject({ method: 'DELETE', url: '/api/v1/account', headers: cookie(second.token), payload: { confirm: true, scope: 'erase_all' } })).statusCode).toBe(200);
    const purged: string[] = []; let failNormalized = true;
    const photoStore = { async purgeObject(key: string) {
      purged.push(key);
      if (key === normalizedKey && failNormalized) { failNormalized = false; throw new Error('test normalized purge interruption'); }
      objects.delete(key);
    } };
    const first = await runErasureJob({ pool, photoStore, logger });
    expect(first.incomplete).toBe(1); expect(first.erased).toBe(0);
    const presignedBeforeRead = presigned.length;
    expect((await app.inject({ url: `/api/v1/scans/${scanId}`, headers: cookie(original.token) })).statusCode).toBe(404);
    expect((await app.inject({ url: `/api/v1/scans/${scanId}/photo`, headers: cookie(original.token) })).statusCode).toBe(404);
    expect(presigned).toHaveLength(presignedBeforeRead);
    expect((await pool.query(`SELECT account_id FROM recognition WHERE id=$1`, [scanId])).rows[0]!.account_id).toBe(original.accountId);
    expect((await pool.query(`SELECT file_state FROM photo WHERE id=$1`, [savedPhoto.id])).rows[0]!.file_state).toBe('present');
    expect(objects.has(savedPhoto.object_key)).toBe(false); expect(objects.has(normalizedKey)).toBe(true);
    expect((await runErasureJob({ pool, photoStore, logger })).erased).toBe(1);
    expect(purged).toEqual([savedPhoto.object_key, normalizedKey, savedPhoto.object_key, normalizedKey]);
    expect(objects.size).toBe(0);
    expect((await pool.query(`SELECT file_state FROM photo WHERE id=$1`, [savedPhoto.id])).rows[0]!.file_state).toBe('purged');
    expect(Number((await pool.query(`SELECT count(*) FROM recognition WHERE id=$1`, [scanId])).rows[0]!.count)).toBe(0);
    const usage = await pool.query(`SELECT attempt_id,device_session_id,recognition_id,cost_usd FROM model_usage_attempt`);
    expect(usage.rows.find((row) => row.attempt_id === 'logged-out-owned')).toMatchObject({ device_session_id: null, recognition_id: null, cost_usd: '0.01' });
    expect(usage.rows.find((row) => row.attempt_id === 'unrelated-anonymous')).toMatchObject({ device_session_id: original.sessionId, recognition_id: null, cost_usd: '0.02' });
    const events = await pool.query(`SELECT event_key,device_session_id,recognition_id FROM service_event`);
    expect(events.rows.find((row) => row.event_key === 'logged-out-owned')).toMatchObject({ device_session_id: null, recognition_id: null });
    expect(events.rows.find((row) => row.event_key === 'unrelated-anonymous')).toMatchObject({ device_session_id: original.sessionId, recognition_id: null });
    expect((await result(original.token, scanId)).statusCode).toBe(404);
    expect((await photo(original.token, scanId)).statusCode).toBe(404);
  });
  it('backfills only null scan ownership from linked active accounts, leaving diary and consent untouched', async () => {
    const active = await login(); const erasing = await login('910002'); const explicit = await login('910003');
    await pool.query(`UPDATE account SET status='erasing',deletion_requested_at=now() WHERE id=$1`, [erasing.accountId]);
    const missing = await seedRecognition(pool, { deviceSessionId: active.sessionId });
    const inactive = await seedRecognition(pool, { deviceSessionId: erasing.sessionId });
    const alreadyOwned = await seedRecognition(pool, { deviceSessionId: active.sessionId, accountId: explicit.accountId });
    const anon = await deviceSession(app, pool, '203.0.113.54');
    const anonymous = await seedRecognition(pool, { deviceSessionId: anon.sessionId });
    const sql = await readFile(new URL('../../packages/db/migrations/016_recognition_account_ownership.sql', import.meta.url), 'utf8');
    await pool.query(sql); await pool.query(sql);
    const rows = await pool.query<{ id: string; account_id: string | null }>(`SELECT id,account_id FROM recognition`);
    const owners = new Map(rows.rows.map((row) => [row.id, row.account_id]));
    expect(owners.get(missing)).toBe(active.accountId);
    expect(owners.get(inactive)).toBeNull(); expect(owners.get(anonymous)).toBeNull();
    expect(owners.get(alreadyOwned)).toBe(explicit.accountId);
    expect(Number((await pool.query(`SELECT count(*) FROM diary_entry`)).rows[0]!.count)).toBe(0);
    expect(Number((await pool.query(`SELECT count(*) FROM account WHERE consent_at IS NOT NULL`)).rows[0]!.count)).toBe(0);
  });
});
