import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { DbPool } from '@n4/db';
import { createLogger } from '@n4/shared';
import { buildServer } from '../../apps/api/src/server.js';
import { getDiaryDay } from '../../apps/api/src/diary/get-diary-day.js';
import type { PhotoStorage } from '../../apps/api/src/photo/store-original.js';
import { migratedPool, seedPhoto, truncateAll } from '../helpers/db.js';
import { testApiConfig } from '../helpers/config.js';
import { deviceSession, getDiary, grantConsent, patchDiary, seedRecognition, type DeviceFixture } from '../helpers/diary.js';

let pool: DbPool;
let app: FastifyInstance;
let storageCalls: string[];
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const cookie = (token: string) => ({ cookie: `n4_session=${token}` });
const photoPath = (id: string) => `/api/v1/scans/${id}/photo`;

interface DayEntry {
  readonly entry_id: string;
  readonly recognition_id: string;
  readonly photo_url: string | null;
  readonly kcal_total: number;
}
const dayEntries = (response: Awaited<ReturnType<typeof getDiary>>) => (response.json() as { data: { entries: DayEntry[] } }).data.entries;

beforeAll(async () => {
  pool = await migratedPool('n4-tests-diary-photo-metadata');
  const record = (operation: string) => { storageCalls.push(operation); };
  const storage: PhotoStorage = {
    async ensureBucket() { record('ensureBucket'); },
    async putOriginal() { record('putOriginal'); },
    async removeObject() { record('removeObject'); },
    async exists() { record('exists'); return true; },
    async presignedGetUrl() { record('presignedGetUrl'); return 'data:image/jpeg;base64,c3ludGhldGlj'; },
  };
  app = buildServer({ pool, storage, config: testApiConfig({ rateLimits: { mutatePerMinute: 1000, readPerMinute: 1000 } }), logger: createLogger({ service: 'api-test', sink: () => {} }) });
  await app.ready();
});
beforeEach(async () => { await truncateAll(pool); storageCalls = []; });
afterAll(async () => { await app.close(); await pool.end(); });

async function account(status = 'active'): Promise<string> {
  const result = await pool.query<{ id: string }>(`INSERT INTO account (telegram_user_id, status) VALUES ($1, $2) RETURNING id`, [randomUUID(), status]);
  return result.rows[0]!.id;
}

async function device(accountId: string | null = null): Promise<DeviceFixture> {
  const session = await deviceSession(app, pool, '203.0.113.181');
  if (accountId !== null) await pool.query(`UPDATE device_session SET account_id=$2 WHERE id=$1`, [session.sessionId, accountId]);
  await grantConsent(app, session.token);
  return session;
}

async function saveMeal(session: DeviceFixture, options: { photo?: 'present' | 'purged' | 'unnormalized' | 'none'; accountId?: string | null } = {}) {
  const scanId = await seedRecognition(pool, { deviceSessionId: session.sessionId, accountId: options.accountId ?? null });
  let photoId: string | null = null;
  if (options.photo !== 'none') {
    photoId = await seedPhoto(pool, session.sessionId, randomUUID());
    await pool.query(`UPDATE photo SET normalized_object_key=$2, file_state=$3 WHERE id=$1`, [photoId, options.photo === 'unnormalized' ? null : `normalized/${randomUUID()}.jpg`, options.photo === 'purged' ? 'purged' : 'present']);
    await pool.query(`UPDATE recognition SET photo_id=$2 WHERE id=$1`, [scanId, photoId]);
  }
  const response = await patchDiary(app, session.token, scanId, { op: 'confirm' });
  expect(response.statusCode, response.body).toBe(200);
  return { scanId, photoId, entryId: response.json().data.entry.entry_id as string };
}

describe('owned diary photo metadata', () => {
  it('returns protected anonymous photo paths and nullable metadata without storage calls or leaked keys', async () => {
    const owner = await device();
    const present = await saveMeal(owner);
    const absent = await saveMeal(owner, { photo: 'none' });
    const unnormalized = await saveMeal(owner, { photo: 'unnormalized' });
    const purged = await saveMeal(owner, { photo: 'purged' });
    const response = await getDiary(app, owner.token, today());
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('private, no-store');
    const entries = dayEntries(response);
    expect(entries).toHaveLength(4);
    expect(entries.find((entry) => entry.recognition_id === present.scanId)?.photo_url).toBe(photoPath(present.scanId));
    for (const meal of [absent, unnormalized, purged]) expect(entries.find((entry) => entry.recognition_id === meal.scanId)?.photo_url).toBeNull();
    expect(entries.every((entry) => entry.kcal_total === 325)).toBe(true);
    expect(response.body).not.toMatch(/normalized\/|object_key|X-Amz-|presigned|account_id|device_session_id/);
    expect(storageCalls).toEqual([]);
    const bytes = await app.inject({ url: photoPath(present.scanId), headers: cookie(owner.token) });
    expect(bytes.statusCode).toBe(200);
    expect(storageCalls).toEqual(['presignedGetUrl']);
  });

  it('shares account-owned previews across sessions while preserving original-device legacy access', async () => {
    const accountId = await account();
    const first = await device(accountId);
    const second = await device(accountId);
    const owned = await saveMeal(first, { accountId });
    const legacy = await saveMeal(first);
    const elsewhere = await getDiary(app, second.token, today());
    expect(dayEntries(elsewhere).find((entry) => entry.recognition_id === owned.scanId)?.photo_url).toBe(photoPath(owned.scanId));
    expect(dayEntries(elsewhere).find((entry) => entry.recognition_id === legacy.scanId)?.photo_url).toBeNull();
    expect(dayEntries(await getDiary(app, first.token, today())).find((entry) => entry.recognition_id === legacy.scanId)?.photo_url).toBe(photoPath(legacy.scanId));
    expect(storageCalls).toEqual([]);
    expect((await app.inject({ url: photoPath(owned.scanId), headers: cookie(second.token) })).statusCode).toBe(200);
  });

  it('isolates foreign days and rejects guessed photo paths before storage', async () => {
    const owner = await device(); const foreign = await device();
    const saved = await saveMeal(foreign);
    const response = await app.inject({ url: `/api/v1/diary?date=${today()}&owner_key=${foreign.sessionId}`, headers: { ...cookie(owner.token), 'x-owner-key': foreign.sessionId } });
    expect(dayEntries(response)).toEqual([]);
    const denied = await app.inject({ url: photoPath(saved.scanId), headers: cookie(owner.token) });
    const missing = await app.inject({ url: photoPath(randomUUID()), headers: cookie(owner.token) });
    expect(denied.statusCode).toBe(404);
    expect(denied.json().error).toEqual(missing.json().error);
    expect(storageCalls).toEqual([]);
  });

  it('does not advertise a foreign recognition even under inconsistent legacy diary ownership', async () => {
    const owner = await device(); const foreign = await device();
    const saved = await saveMeal(foreign);
    await pool.query(`UPDATE diary_entry SET owner_key=$2 WHERE id=$1`, [saved.entryId, owner.sessionId]);
    const entries = dayEntries(await getDiary(app, owner.token, today()));
    expect(entries).toHaveLength(1);
    expect(entries[0]?.kcal_total).toBe(325);
    expect(entries[0]?.photo_url).toBeNull();
    expect(storageCalls).toEqual([]);
  });

  it('hides inactive stored-owner photos after logout and refuses an inactive caller', async () => {
    const accountId = await account(); const owner = await device(accountId);
    const saved = await saveMeal(owner, { accountId });
    await pool.query(`UPDATE account SET status='erasing' WHERE id=$1`, [accountId]);
    expect((await getDiary(app, owner.token, today())).statusCode).toBe(404);
    expect((await app.inject({ url: photoPath(saved.scanId), headers: cookie(owner.token) })).statusCode).toBe(404);
    await pool.query(`UPDATE device_session SET account_id=NULL WHERE id=$1`, [owner.sessionId]);
    await pool.query(`UPDATE diary_entry SET owner_key=$2 WHERE id=$1`, [saved.entryId, owner.sessionId]);
    const entries = dayEntries(await getDiary(app, owner.token, today()));
    expect(entries).toHaveLength(1);
    expect(entries[0]?.photo_url).toBeNull();
    expect((await app.inject({ url: photoPath(saved.scanId), headers: cookie(owner.token) })).statusCode).toBe(404);
    expect(storageCalls).toEqual([]);
  });

  it('keeps saved numbers after photo purge and excludes deleted meals', async () => {
    const owner = await device(); const saved = await saveMeal(owner);
    expect(dayEntries(await getDiary(app, owner.token, today()))[0]?.photo_url).toBe(photoPath(saved.scanId));
    await pool.query(`UPDATE photo SET file_state='purged' WHERE id=$1`, [saved.photoId]);
    const afterPurge = dayEntries(await getDiary(app, owner.token, today()));
    expect(afterPurge[0]?.photo_url).toBeNull(); expect(afterPurge[0]?.kcal_total).toBe(325);
    expect((await app.inject({ url: photoPath(saved.scanId), headers: cookie(owner.token) })).statusCode).toBe(404);
    await pool.query(`UPDATE diary_entry SET deleted_at=now() WHERE id=$1`, [saved.entryId]);
    const response = await getDiary(app, owner.token, today());
    expect(dayEntries(response)).toEqual([]);
    expect(response.json().data.totals.kcal).toBe(0);
    expect(storageCalls).toEqual([]);
  });

  it('uses the same five real database queries for one and many entries in a read-only snapshot', async () => {
    const owner = await device(); await saveMeal(owner);
    async function readCount() {
      const queries: string[] = [];
      const measured = { connect: async () => {
        const client = await pool.connect();
        return new Proxy(client, { get(target, key) {
          if (key === 'query') return async (text: string, values?: unknown[]) => { queries.push(text); return target.query(text, values); };
          if (key === 'release') return target.release.bind(target);
          return Reflect.get(target, key);
        } });
      } } as unknown as DbPool;
      const result = await getDiaryDay(measured, owner.sessionId, today(), undefined, { deviceSessionId: owner.sessionId, accountId: null });
      expect(result.outcome).toBe('ok');
      expect(queries[0]).toBe('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      expect(queries.at(-1)).toBe('COMMIT');
      expect(queries).toHaveLength(5);
      return result.outcome === 'ok' ? result.entries.length : -1;
    }
    expect(await readCount()).toBe(1);
    for (let i = 0; i < 7; i += 1) await saveMeal(owner);
    expect(await readCount()).toBe(8);
    expect(storageCalls).toEqual([]);
  });

  it('rejects unauthenticated and injected dates without exposing or changing saved entries', async () => {
    const owner = await device(); await saveMeal(owner);
    expect((await app.inject({ url: `/api/v1/diary?date=${today()}` })).statusCode).toBe(401);
    expect((await app.inject({ url: photoPath(randomUUID()) })).statusCode).toBe(401);
    for (const invalid of ["2026-12-09' OR '1'='1", '2019-12-31', '2099-12-31', '2026-02-30']) expect((await getDiary(app, owner.token, invalid)).statusCode).toBe(422);
    expect(dayEntries(await getDiary(app, owner.token, today()))).toHaveLength(1);
    expect(storageCalls).toEqual([]);
  });
});
