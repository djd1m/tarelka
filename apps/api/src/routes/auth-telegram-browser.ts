import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { lockIdentityParticipants, lockScanBudget, withTransaction, type DbPool } from '@n4/db';
import { CANON, fail, ok, type ApiConfig, type Logger } from '@n4/shared';
import { verifyTelegramWidget } from '../auth/verify-telegram-widget.js';
import { createOrReuseDeviceSession, hashSessionToken, SESSION_COOKIE_NAME } from '../session/create-device-session.js';
import { clientAddressFrom, toIpPrefix } from '../session/ip-prefix.js';
import { requireSession } from './scans.js';
import { finishTelegramLogin, AccountErasingError, LoginReplayedError } from './auth-telegram.js';
import { clearObsoletePwaCookie, pwaInstallationHash } from '../session/pwa-proof.js';

const nonceHash = (nonce: string) => createHash('sha256').update(nonce).digest('hex');
function setSession(reply: FastifyReply, token: string): void {
  reply.setCookie(SESSION_COOKIE_NAME, token, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: CANON.anonymousDiaryDays * 86400 });
}
class InvalidChallenge extends Error {}

export function registerTelegramBrowserRoutes(app: FastifyInstance, deps: { pool: DbPool; config: ApiConfig; logger: Logger }): void {
  const { pool, config, logger } = deps;
  const clientId = config.telegramBotToken.split(':')[0]!;
  app.post('/api/v1/auth/telegram/browser/challenge', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (request.headers.origin !== config.appOrigin) return reply.code(403).send(fail('invalid_origin', 'Начните вход со страницы настроек сайта.'));
    const ipPrefix = toIpPrefix(clientAddressFrom(request.headers['x-forwarded-for'], request.ip));
    const presentedToken = request.cookies[SESSION_COOKIE_NAME], installationHash = pwaInstallationHash(request);
    const nonce = randomBytes(32).toString('base64url');
    await pool.query(`DELETE FROM telegram_browser_challenge WHERE expires_at <= now()`);
    try {
      const completed = await withTransaction(pool, async (db) => {
        await lockScanBudget(db);
        await lockIdentityParticipants(db, { sessionHashes: presentedToken ? [hashSessionToken(presentedToken)] : [], installationHashes: installationHash ? [installationHash] : [] });
        const session = await createOrReuseDeviceSession(db, { presentedToken, ipPrefix, installationHash, participantsLocked: true });
        await db.query(`SELECT pg_advisory_xact_lock(740015, hashtext($1))`, [session.session.id]);
        const found = await db.query(`SELECT ds.id FROM device_session ds LEFT JOIN account a ON a.id=ds.account_id WHERE ds.id=$1 AND (a.status IS NULL OR a.status='active') FOR NO KEY UPDATE OF ds`, [session.session.id]);
        if (found.rowCount !== 1) throw new AccountErasingError();
        // A canceled/restarted browser attempt invalidates the previous unused nonce.
        await db.query(`DELETE FROM telegram_browser_challenge WHERE device_session_id=$1 AND used_at IS NULL`, [session.session.id]);
        const created = await db.query<{ expires_at: Date }>(`INSERT INTO telegram_browser_challenge (nonce_hash, device_session_id, expires_at) VALUES ($1,$2,now()+interval '5 minutes') RETURNING expires_at`, [nonceHash(nonce), session.session.id]);
        return { expiry: created.rows[0]!.expires_at, session };
      });
      if (completed.session.issuedToken) setSession(reply, completed.session.issuedToken);
      clearObsoletePwaCookie(reply, completed.session.clearPwaCookie);
      return reply.send(ok({ nonce, client_id: Number(clientId), expires_at: completed.expiry.toISOString() }));
    } catch (error) {
      if (error instanceof AccountErasingError) return reply.code(409).send(fail('account_erasing', 'Аккаунт удаляется, вход временно недоступен.'));
      throw error;
    }
  });
  app.post<{ Body: { widget_user?: unknown; nonce?: unknown } }>('/api/v1/auth/telegram/browser', { bodyLimit: 16 * 1024 }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (request.headers.origin !== config.appOrigin) return reply.code(403).send(fail('invalid_origin', 'Начните вход со страницы настроек сайта.'));
    const session = await requireSession(request, pool);
    if (!session) return reply.code(401).send(fail('unauthorized', 'Начните вход заново.'));
    if (session.accountId !== null && session.accountStatus !== 'active') return reply.code(409).send(fail('account_erasing', 'Аккаунт удаляется, вход временно недоступен.'));
    const nonce = request.body?.nonce;
    const verified = verifyTelegramWidget(request.body?.widget_user, config.telegramBotToken);
    if (!verified || typeof nonce !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(nonce)) return reply.code(401).send(fail('unauthorized', 'Telegram не подтвердил вход. Попробуйте ещё раз.'));
    try {
      const outcome = await withTransaction(pool, async (db) => {
        await lockScanBudget(db);
        await db.query(`SELECT pg_advisory_xact_lock(740015, hashtext($1))`, [session.deviceSessionId]);
        const target = (await db.query<{ id: string }>("SELECT id FROM account WHERE telegram_user_id=$1 AND status<>'erased'", [verified.telegramUserId])).rows[0];
        const installationHash = pwaInstallationHash(request);
        await lockIdentityParticipants(db, { accountIds: target ? [target.id] : [], sessionIds: [session.deviceSessionId], installationHashes: installationHash ? [installationHash] : [] });
        const claimed = await db.query(`UPDATE telegram_browser_challenge SET used_at=now() WHERE nonce_hash=$1 AND device_session_id=$2 AND used_at IS NULL AND expires_at>now() RETURNING nonce_hash`, [nonceHash(nonce), session.deviceSessionId]);
        if (claimed.rowCount !== 1) throw new InvalidChallenge();
        return finishTelegramLogin(db, verified, request.cookies[SESSION_COOKIE_NAME], session.ipPrefix, installationHash);
      });
      setSession(reply, outcome.cookieToken);
      clearObsoletePwaCookie(reply, outcome.clearPwaCookie);
      logger.info('telegram_browser_login_succeeded', { migrated_entries: outcome.migratedEntries });
      return reply.send(ok({ account_id: outcome.accountId, migrated_entries: outcome.migratedEntries }));
    } catch (error) {
      if (error instanceof InvalidChallenge || error instanceof LoginReplayedError) return reply.code(401).send(fail('login_expired', 'Эта попытка входа завершена или устарела. Начните заново.'));
      if (error instanceof AccountErasingError) return reply.code(409).send(fail('account_erasing', 'Аккаунт удаляется, вход временно недоступен.'));
      throw error;
    }
  });
}
