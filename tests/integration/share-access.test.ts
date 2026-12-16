import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbPool } from '@n4/db';
import { createLogger } from '@n4/shared';
import { buildServer } from '../../apps/api/src/server.js';
import { generateSessionToken, hashSessionToken, SESSION_COOKIE_NAME } from '../../apps/api/src/session/create-device-session.js';
import { testApiConfig } from '../helpers/config.js';
import { migratedPool, truncateAll } from '../helpers/db.js';
import { makeJpegFixture } from '../helpers/image-fixtures.js';

let pool: DbPool;
let app: FastifyInstance;
const presignedGetUrl = vi.fn(async () => `data:image/jpeg;base64,${(await makeJpegFixture()).toString('base64')}`);
const putOriginal = vi.fn(async () => {});

beforeAll(async () => {
  pool = await migratedPool('n4-tests-share-access');
  app = buildServer({
    pool, config: testApiConfig(), logger: createLogger({ service: 'api-test', sink: () => {} }),
    storage: { presignedGetUrl, putOriginal, ensureBucket: async () => {}, removeObject: async () => {}, exists: async () => true },
  });
  await app.ready();
});

beforeEach(async () => {
  await truncateAll(pool);
  vi.clearAllMocks();
  putOriginal.mockReset();
});

afterAll(async () => {
  await app.close();
  await pool.end();
});

async function session(accountId: string | null) {
  const token = generateSessionToken();
  const result = await pool.query<{ id: string }>(
    `INSERT INTO device_session (account_id, cookie_token_hash, ip_prefix, anonymous_diary_expires_at, consent_at)
     VALUES ($1, $2, '203.0.113.0/24', now() + interval '7 days', now()) RETURNING id`,
    [accountId, hashSessionToken(token)],
  );
  return { id: result.rows[0]!.id, cookie: `${SESSION_COOKIE_NAME}=${token}` };
}

async function setup(anonymous = false) {
  const { rows } = await pool.query<{ id: string }>(
    "INSERT INTO account (telegram_user_id, consent_at) VALUES ('71801', now()), ('71802', now()) RETURNING id",
  );
  const ownerId = anonymous ? null : rows[0]!.id;
  const foreignId = rows[1]!.id;
  const original = await session(ownerId);
  const second = await session(ownerId);
  const { rows: scans } = await pool.query<{ id: string }>(
    `WITH pic AS (
       INSERT INTO photo (device_session_id, object_key, mime, bytes, width, height, expires_on)
       VALUES ($1, 'fixture.jpg', 'image/jpeg', 1024, 800, 600, current_date + 30) RETURNING id
     )
     INSERT INTO recognition (device_session_id, account_id, photo_id, status, items)
     SELECT $1, $2, id, 'done', $3::jsonb FROM pic RETURNING id`,
    [original.id, ownerId, JSON.stringify([{
      label_ru: 'Рис', mass_g: 80, unmatched: false, food_item_id: randomUUID(),
      source_snapshot: { source: 'USDA-FDC', source_id: '123456', kcal_per_100g: 130, protein_per_100g: 2, fat_per_100g: 0.3, carb_per_100g: 28 },
    }])],
  );
  const scanId = scans[0]!.id;
  const share = (caller: { cookie: string }) => app.inject({
    method: 'POST', url: '/api/v1/share-cards', headers: { cookie: caller.cookie }, payload: { recognition_id: scanId },
  });
  return { original, second, ownerId, foreignId, share };
}

describe('Доступ к публикации скана', () => {
  it('два устройства одного аккаунта одновременно получают одну карточку, клики относятся к вызывающим сессиям', async () => {
    const { original, second, ownerId, share } = await setup();
    const results = await Promise.all([share(second), share(original)]);
    expect(results.map(r => r.statusCode).sort()).toEqual([200, 201]);
    const card = results[0]!.json().data;
    expect(results[1]!.json().data).toEqual(card);
    expect((await pool.query('SELECT id, owner_key FROM share_card')).rows).toEqual([{ id: card.card_id, owner_key: ownerId }]);
    const events = await pool.query<{ device_session_id: string }>("SELECT device_session_id FROM growth_event WHERE type='share_click'");
    expect(events.rows.map(r => r.device_session_id).sort()).toEqual([original.id, second.id].sort());
    vi.clearAllMocks();
    const retry = await share(second);
    expect(retry.statusCode).toBe(200);
    expect(retry.json().data).toEqual(card);
    expect(presignedGetUrl).not.toHaveBeenCalled();
    expect(putOriginal).not.toHaveBeenCalled();
  });

  it('доступ после выхода, смены владельца сессии и начала удаления аккаунта закрыт до хранилища', async () => {
    const { original, second, ownerId, foreignId, share } = await setup();
    await pool.query('UPDATE device_session SET account_id = NULL WHERE id = $1', [original.id]);
    expect((await share(original)).statusCode).toBe(404);
    await pool.query('UPDATE device_session SET account_id = $1 WHERE id = $2', [foreignId, original.id]);
    expect((await share(original)).statusCode).toBe(404);
    await pool.query("UPDATE account SET status = 'erasing', deletion_requested_at = now() WHERE id = $1", [ownerId]);
    expect((await share(second)).statusCode).toBe(404);
    expect(presignedGetUrl).not.toHaveBeenCalled();
    expect(putOriginal).not.toHaveBeenCalled();
  });

  it('смена аккаунта во время ожидания согласия блокирует повторную выдачу ссылки', async () => {
    const { original, second, ownerId, foreignId, share } = await setup();
    expect((await share(original)).statusCode).toBe(201);
    vi.clearAllMocks();
    const blocker = await pool.connect();
    try {
      await blocker.query('BEGIN');
      const lock = await blocker.query('SELECT pg_backend_pid() AS pid FROM account WHERE id = $1 FOR UPDATE', [ownerId]);
      const pending = share(second).then(r => r.statusCode);
      await vi.waitFor(async () => {
        const waiting = await pool.query(
          'SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [lock.rows[0].pid],
        );
        expect(waiting.rowCount).toBeGreaterThan(0);
      }, { timeout: 5000 });
      await blocker.query('UPDATE device_session SET account_id = $1 WHERE id = $2', [foreignId, second.id]);
      await blocker.query('COMMIT');
      expect(await pending).toBe(404);
      expect(presignedGetUrl).not.toHaveBeenCalled();
      expect(putOriginal).not.toHaveBeenCalled();
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
    }
  });

  it('смена аккаунта на втором устройстве во время загрузки JPEG отменяет публикацию', async () => {
    const { second, foreignId, share } = await setup();
    putOriginal.mockImplementationOnce(async () => {
      await pool.query('UPDATE device_session SET account_id = $1 WHERE id = $2', [foreignId, second.id]);
    });
    expect((await share(second)).statusCode).toBe(404);
    expect(putOriginal).toHaveBeenCalledOnce();
    expect((await pool.query('SELECT id FROM share_card')).rowCount).toBe(0);
    expect((await pool.query("SELECT id FROM growth_event WHERE type='share_click'")).rowCount).toBe(0);
  });

  it('не возвращает старую ссылку без согласия, при другом владельце или после отзыва карточки', async () => {
    const { original, second, ownerId, foreignId, share } = await setup();
    expect((await share(original)).statusCode).toBe(201);
    vi.clearAllMocks();
    await pool.query('UPDATE account SET consent_at = NULL WHERE id = $1', [ownerId]);
    expect((await share(second)).statusCode).toBe(403);
    await pool.query('UPDATE account SET consent_at = now() WHERE id = $1', [ownerId]);
    await pool.query('UPDATE share_card SET owner_key = $1', [foreignId]);
    expect((await share(second)).statusCode).toBe(404);
    await pool.query('UPDATE share_card SET owner_key = $1, revoked_at = now()', [ownerId]);
    expect((await share(second)).statusCode).toBe(404);
    expect(presignedGetUrl).not.toHaveBeenCalled();
    expect(putOriginal).not.toHaveBeenCalled();
  });

  it('анонимная публикация остаётся у исходной сессии', async () => {
    const { original, second, share } = await setup(true);
    expect((await share(second)).statusCode).toBe(404);
    expect((await share(original)).statusCode).toBe(201);
    expect((await share(second)).statusCode).toBe(404);
    expect((await share(original)).statusCode).toBe(200);
    expect(putOriginal).toHaveBeenCalledOnce();
  });
});
