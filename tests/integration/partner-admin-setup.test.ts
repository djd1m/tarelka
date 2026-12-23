import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DbPool } from '@n4/db';
import { createLogger } from '@n4/shared';
import { buildServer } from '../../apps/api/src/server.js';
import { createFakePaymentProvider } from '../../apps/api/src/payments/fake.js';
import { generateSessionToken, hashSessionToken, SESSION_COOKIE_NAME } from '../../apps/api/src/session/create-device-session.js';
import { migratedPool, truncateAll } from '../helpers/db.js';
import { testApiConfig } from '../helpers/config.js';

let app: FastifyInstance;
let pool: DbPool;
let owner: string;
const ownerId = 777000111;
const payload = { display_name: 'Партнёр', contact: 'contact@example.com' };

async function session(telegramId: number) {
  const token = generateSessionToken();
  const account = await pool.query<{ id: string }>('INSERT INTO account (telegram_user_id) VALUES ($1) RETURNING id', [telegramId]);
  const id = account.rows[0]!.id;
  await pool.query(
    `INSERT INTO device_session (cookie_token_hash, ip_prefix, account_id, anonymous_diary_expires_at)
     VALUES ($1, '203.0.113.0/24', $2, now() + interval '7 days')`, [hashSessionToken(token), id],
  );
  return { token, id };
}

function create(body: Record<string, unknown>, token = owner) {
  return app.inject({ method: 'POST', url: '/api/v1/admin/partners', payload: body, cookies: { [SESSION_COOKIE_NAME]: token } });
}

function overview(token = owner) {
  return app.inject({ method: 'GET', url: '/api/v1/admin/overview', cookies: { [SESSION_COOKIE_NAME]: token } });
}

beforeAll(async () => {
  pool = await migratedPool('n4-tests-partner-admin');
  app = buildServer({
    config: testApiConfig({ rateLimits: { mutatePerMinute: 1000, readPerMinute: 1000 } }),
    pool, logger: createLogger({ service: 'api-test', sink: () => {} }),
    payments: createFakePaymentProvider(), ownerTelegramUserIds: [ownerId],
  });
  await app.ready();
}, 60_000);

afterAll(async () => {
  await app.close();
  await pool.end();
});

beforeEach(async () => {
  await truncateAll(pool);
  owner = (await session(ownerId)).token;
});

describe('владелец создаёт партнёра с автоматическим кодом', () => {
  it('параллельные повторы возвращают одну пару «партнёр и код», другой запрос получает новый код', async () => {
    const input = { ...payload, request_id: randomUUID() };
    const [first, repeated] = await Promise.all([create(input), create(input)]);
    expect(first.statusCode).toBe(201);
    expect(repeated.statusCode).toBe(201);
    expect(first.json().data).toEqual(repeated.json().data);
    expect(first.json().data).toMatchObject({ code: expect.stringMatching(/^[A-HJ-NP-Z2-9]{8}$/), commission_rate_bp: 5000 });
    const another = await create({ ...payload, display_name: 'Второй', contact: '@other' });
    expect(another.statusCode).toBe(201);
    expect(another.json().data.code).not.toBe(first.json().data.code);
    for (const change of [{ display_name: 'Другой' }, { contact: '@another' }, { commission_rate_bp: 0 }]) {
      const conflict = await create({ ...input, ...change });
      expect(conflict.statusCode).toBe(409);
      expect(conflict.json().error.code).toBe('partner_request_conflict');
      expect(conflict.json().data).toBeUndefined();
    }
    const duplicate = await create({ ...payload, code: first.json().data.code });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().error.code).toBe('code_taken');
    expect((await pool.query('SELECT id FROM partner')).rows).toHaveLength(2);
    expect((await pool.query('SELECT id FROM partner_code')).rows).toHaveLength(2);
    expect((await pool.query('SELECT id FROM partner_invite')).rows).toHaveLength(0);
  });

  it('не игнорирует некорректный ручной код или идентификатор запроса', async () => {
    for (const extra of [{ code: '' }, { code: null }, { request_id: 'abc' }, { request_id: null }, { code: 'MANUAL01', request_id: randomUUID() }]) {
      expect((await create({ ...payload, ...extra })).statusCode).toBe(422);
    }
    expect((await pool.query('SELECT id FROM partner')).rows).toHaveLength(0);
  });

  it('повтор после блокировки не заменяет код, несколько кодов не умножают баланс', async () => {
    const input = { ...payload, request_id: randomUUID() };
    const { partner_id, code } = (await create(input)).json().data;
    await pool.query("UPDATE partner_code SET status='blocked' WHERE partner_id=$1", [partner_id]);
    await pool.query("INSERT INTO partner_code (partner_id, code) VALUES ($1, 'OTHER123')", [partner_id]);
    await pool.query("INSERT INTO commission_entry (partner_id, kind, amount_minor, available_at) VALUES ($1,'accrual',12500,now())", [partner_id]);
    expect((await create(input)).statusCode).toBe(409);
    const partner = (await overview()).json().data.partners[0];
    expect(partner.balance_minor).toBe(12500);
    expect(partner.referral_links).toEqual([
      { code, status: 'blocked', referral_url: '' },
      { code: 'OTHER123', status: 'active', referral_url: 'https://tarelka.test/r/OTHER123' },
    ]);
    await pool.query("UPDATE partner SET status='suspended' WHERE id=$1", [partner_id]);
    expect((await overview()).json().data.partners[0].referral_links[1]).toMatchObject({ status: 'blocked', referral_url: '' });
  });

  it('различает контакт и подтверждённую почту активного связанного аккаунта, не раскрывает их посторонним', async () => {
    const user = await session(901);
    await pool.query("UPDATE account SET email=$2, password_hash='test', email_verified_at=now() WHERE id=$1", [user.id, payload.contact]);
    const created = await create(payload);
    expect(created.statusCode).toBe(201);
    const summary = await overview();
    expect(summary.headers['cache-control']).toBe('no-store');
    expect(summary.json().data.partners[0]).toMatchObject({ contact: payload.contact, verified_email: null, needs_invite: true });
    const email = 'verified@example.com';
    await pool.query('UPDATE account SET email=$2, email_verified_at=NULL WHERE id=$1', [user.id, email]);
    await pool.query('UPDATE partner SET account_id=$1 WHERE id=$2', [user.id, created.json().data.partner_id]);
    expect((await overview()).json().data.partners[0]).toMatchObject({ verified_email: null, needs_invite: false });
    await pool.query('UPDATE account SET email_verified_at=now() WHERE id=$1', [user.id]);
    expect((await overview()).json().data.partners[0]).toMatchObject({ contact: payload.contact, verified_email: email });
    const denied = await overview(user.token);
    expect(denied.statusCode).toBe(404);
    expect(denied.body).not.toContain(email);
    expect(denied.body).not.toContain(payload.contact);
    expect((await create(payload, user.token)).statusCode).toBe(404);
    await pool.query("UPDATE account SET status='erasing' WHERE id=$1", [user.id]);
    expect((await overview()).json().data.partners[0].verified_email).toBeNull();
  });
});
