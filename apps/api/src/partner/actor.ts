import { createHash } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { DbPool } from '@n4/db';
import { SESSION_COOKIE_NAME } from '../session/create-device-session.js';

/** Private partner reads accept existing cookie/Bearer and require a currently active account. */
export async function activePartnerActor(request: FastifyRequest, pool: DbPool): Promise<string | null> {
  const bearer = /^Bearer\s+(.+)$/.exec(String(request.headers.authorization ?? ''))?.[1];
  const token = request.cookies[SESSION_COOKIE_NAME] ?? bearer;
  if (!token?.trim()) return null;
  const result = await pool.query<{ account_id: string }>(
    `SELECT ds.account_id FROM device_session ds JOIN account a ON a.id=ds.account_id
     WHERE ds.cookie_token_hash=$1 AND a.status='active'`,
    [createHash('sha256').update(token).digest('hex')],
  );
  return result.rows[0]?.account_id ?? null;
}
