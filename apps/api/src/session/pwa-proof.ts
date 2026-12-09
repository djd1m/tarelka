import { createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';

const INSTALL_COOKIE = 'n4_pwa_install';
/** Only this actual HttpOnly cookie is trusted as revocation proof, never body/URL IDs. */
export function pwaInstallationHash(request: Pick<FastifyRequest, 'cookies'>): string | undefined {
  const token = request.cookies[INSTALL_COOKIE];
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token) || Buffer.from(token, 'base64url').toString('base64url') !== token) return undefined;
  return createHash('sha256').update(token).digest('hex');
}
/** Invoke after commit, after setting n4_session if one was issued. */
export function clearObsoletePwaCookie(reply: FastifyReply, shouldClear: boolean | undefined): void {
  if (shouldClear) reply.clearCookie(INSTALL_COOKIE, { httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
}
