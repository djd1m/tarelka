import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { DbPool } from '@n4/db';
import { createLogger } from '@n4/shared';
import { hashPassword } from '../../apps/api/src/auth/password.js';
import { buildServer } from '../../apps/api/src/server.js';
import { SESSION_COOKIE_NAME } from '../../apps/api/src/session/create-device-session.js';
import { testApiConfig } from '../helpers/config.js';
import { migratedPool, truncateAll } from '../helpers/db.js';
import { responseCookie } from '../helpers/email-registration.js';

const { accountId, email } = vi.hoisted(() => ({
  accountId: 'aa394bb1-e7db-47aa-aa52-a399778acba5',
  email: 'Owner@fixture.test',
}));

vi.mock('../../apps/api/src/auth/verified-owners.js', async () => {
  const { createHash } = await import('node:crypto');
  const digest = createHash('sha256').update('n4-owner-v1\0' + accountId + '\0' + email.toLowerCase()).digest('hex');
  return { OWNER_EMAILS: [], VERIFIED_OWNER_DIGESTS: [digest] };
});

let pool: DbPool;
let app: FastifyInstance;

beforeAll(async () => {
  pool = await migratedPool('n4-tests-verified-owner-account');
  await truncateAll(pool);
  app = buildServer({
    pool, config: testApiConfig(),
    logger: createLogger({ service: 'verified-owner-test', sink: () => undefined }),
  });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await pool.end();
});

async function createVerifiedAccount(id: string): Promise<string> {
  const password = randomUUID();
  await pool.query(
    "INSERT INTO account (id, email, password_hash, status, email_verified_at) VALUES ($1, $2, $3, 'active', now())",
    [id, email, await hashPassword(password)],
  );
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password } });
  expect(login.statusCode).toBe(200);
  const cookie = responseCookie(login);
  if (!cookie) throw new Error('Вход по паролю не выдал сессию');
  return cookie;
}

async function checkAccess(cookie: string, verified: boolean, owner: boolean): Promise<void> {
  const cookies = { [SESSION_COOKIE_NAME]: cookie };
  const me = await app.inject({ method: 'GET', url: '/api/v1/auth/me', cookies });
  expect(me.statusCode).toBe(200);
  expect(me.json().data).toMatchObject({ authenticated: true, email_verified: verified, owner });
  const overview = await app.inject({ method: 'GET', url: '/api/v1/admin/overview', cookies });
  expect(overview.statusCode).toBe(owner ? 200 : 404);
}

it('права владельца требуют подтверждения и совпадения как аккаунта, так и адреса', async () => {
  const original = await createVerifiedAccount(accountId);
  await checkAccess(original, true, true);

  await pool.query('UPDATE account SET email_verified_at = NULL WHERE id = $1', [accountId]);
  await checkAccess(original, false, false);

  await pool.query('UPDATE account SET email = $2, email_verified_at = now() WHERE id = $1',
    [accountId, 'changed@fixture.test']);
  await checkAccess(original, true, false);

  const replacement = await createVerifiedAccount(randomUUID());
  await checkAccess(replacement, true, false);
});
