// Вход по почте и паролю (OWN-012: PWA — первый приоритет).
//
// `POST /api/v1/auth/register` · `POST /api/v1/auth/login` · `POST /api/v1/auth/logout` ·
// `GET /api/v1/auth/me`. Расширение закрытого списка маршрутов канона — объявлено в
// `docs/decisions-owner.md` (OWN-012), не добавлено молча.
//
// Регистрация НЕ предшествует ценности: посетитель снимает, ведёт дневник и делится анонимно,
// а аккаунт заводит тогда, когда ему нужно то, что живёт дольше устройства — подписка или
// кабинет. Поэтому и регистрация, и вход СВЯЗЫВАЮТ текущую сессию устройства с аккаунтом
// тем же кодом, что и вход через Telegram (`auth/link-session-to-account.ts`): дневник,
// карточки и сканы, сделанные до входа, переезжают на аккаунт.
//
// Порядок на входе — `security-operation-order.md`: ограничитель частоты (общий, до разбора
// тела) → валидация формы → KDF. Вход по несуществующей почте всё равно считает KDF против
// хеша-заглушки: время ответа не должно отличать «нет такой почты» от «пароль не тот».

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { retireForeignPwaProof, revokePwaForIdentity, lockIdentityParticipants, lockScanBudget, revokeSessionEmailTokens, ensureTrialBudget, trialView, withTransaction, type DbPool } from '@n4/db';
import { CANON, fail, ok, type Logger } from '@n4/shared';
import { hashSessionToken, createOrReuseDeviceSession, SESSION_COOKIE_NAME } from '../session/create-device-session.js';
import { clientAddressFrom, toIpPrefix } from '../session/ip-prefix.js';
import { linkSessionToAccount } from '../auth/link-session-to-account.js';
import { dummyHash, isValidPassword, normalizeEmail, verifyPassword } from '../auth/password.js';
import { requireSession } from './scans.js';
import { isOwnerAccount, type OwnerLists } from './admin.js';
import { resolveTier } from '../subscription/is-pro.js';
import { clearObsoletePwaCookie, pwaInstallationHash } from '../session/pwa-proof.js';

interface CredentialsBody {
  readonly email?: unknown;
  readonly password?: unknown;
}

export interface AuthEmailDeps {
  readonly pool: DbPool;
  readonly logger: Logger;
  readonly owners: OwnerLists;
  readonly mailAvailable: boolean;
}

class AccountErasingError extends Error {}

function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.setCookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: CANON.anonymousDiaryDays * 24 * 60 * 60,
  });
}

export function registerAuthEmailRoutes(app: FastifyInstance, deps: AuthEmailDeps): void {
  app.post('/api/v1/auth/login', async (request: FastifyRequest<{ Body: CredentialsBody }>, reply: FastifyReply) => {
    const body = request.body ?? {};
    const email = normalizeEmail(body.email);
    // Одна и та же ошибка на плохую форму и на неверную пару: форма здесь не раскрывает,
    // существует ли почта.
    if (email === null || !isValidPassword(body.password)) return reply.code(401).send(fail('invalid_credentials', 'почта или пароль неверны'));

    const found = await deps.pool.query<{ id: string; password_hash: string | null; status: string }>(
      `SELECT id, password_hash, status FROM account WHERE lower(email) = $1 AND status <> 'erased'`,
      [email],
    );
    const account = found.rows[0];
    const storedHash = account?.password_hash ?? (await dummyHash());
    const verified = await verifyPassword(storedHash, body.password);
    if (account === undefined || !verified) return reply.code(401).send(fail('invalid_credentials', 'почта или пароль неверны'));
    if (account.status !== 'active') return reply.code(409).send(fail('account_erasing', 'аккаунт удаляется, вход закрыт'));

    const address = clientAddressFrom(request.headers['x-forwarded-for'], request.ip);
    const ipPrefix = toIpPrefix(address);
    const presentedToken = request.cookies[SESSION_COOKIE_NAME];
    const installationHash = pwaInstallationHash(request);
    try {
      const outcome = await withTransaction(deps.pool, async (client) => {
        await lockScanBudget(client);
        await lockIdentityParticipants(client, { accountIds: [account.id], sessionHashes: presentedToken ? [hashSessionToken(presentedToken)] : [], installationHashes: installationHash ? [installationHash] : [] });
        const fresh = await client.query<{ status: string }>('SELECT status FROM account WHERE id=$1 FOR NO KEY UPDATE', [account.id]);
        if (fresh.rows[0]?.status !== 'active') throw new AccountErasingError();
        const session = await createOrReuseDeviceSession(client, { presentedToken, ipPrefix, installationHash, participantsLocked: true });
        const link = await linkSessionToAccount(client, {
          sessionId: session.session.id,
          accountId: account.id,
          sessionWasUnlinked: session.session.account_id === null,
        });
        return { issuedToken: session.issuedToken, diaryMigrated: link.diaryMigrated, clearPwaCookie: session.clearPwaCookie };
      });
      if (outcome.issuedToken !== undefined) setSessionCookie(reply, outcome.issuedToken);
      clearObsoletePwaCookie(reply, outcome.clearPwaCookie);
      return reply.code(200).send(ok({ email, diary_migrated: outcome.diaryMigrated }));
    } catch (error) {
      if (error instanceof AccountErasingError) return reply.code(409).send(fail('account_erasing', 'аккаунт удаляется, вход закрыт'));
      deps.logger.error('login_failed', { message: (error as Error).message });
      return reply.code(503).send(fail('dependency_unavailable', 'база данных недоступна'));
    }
  });

  // Выход — отвязка ЭТОЙ сессии устройства от аккаунта. Cookie остаётся: анонимная сессия
  // с её дневником продолжает жить, как жила до входа.
  app.post('/api/v1/auth/logout', async (request: FastifyRequest, reply: FastifyReply) => {
    const session = await requireSession(request, deps.pool);
    if (session === null) return reply.code(401).send(fail('unauthenticated', 'сессия отсутствует'));
    const installationHash = pwaInstallationHash(request);
    const clearPwa = await withTransaction(deps.pool, async (db) => {
      await lockScanBudget(db);
      await lockIdentityParticipants(db, { sessionIds: [session.deviceSessionId], installationHashes: installationHash ? [installationHash] : [] });
      const clearCookie = await retireForeignPwaProof(db, installationHash, session.deviceSessionId);
      await revokePwaForIdentity(db, { sessionIds: [session.deviceSessionId] });
      await ensureTrialBudget(db, session.deviceSessionId);
      await revokeSessionEmailTokens(db, session.deviceSessionId);
      await db.query(`UPDATE device_session SET account_id = NULL WHERE id = $1`, [session.deviceSessionId]);
      return clearCookie;
    });
    clearObsoletePwaCookie(reply, clearPwa);
    return reply.code(200).send(ok({ logged_out: true }));
  });

  // Кто я: экрану настроек и кабинету нужно знать, вошёл ли посетитель и в каких ролях.
  // Роль владельца НЕ раскрывается постороннему: она вычисляется по тому же закрытому списку,
  // что и маршруты кабинета, и для не-владельца просто `false`.
  app.get('/api/v1/auth/me', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
    const session = await requireSession(request, deps.pool);
    if (session === null) return reply.code(200).send(ok({ authenticated: false, email_verification_available: deps.mailAvailable }));
    // An inactive binding is not a usable anonymous session. Expose recovery, never identity/status.
    if (session.accountId !== null && session.accountStatus !== 'active') return reply.code(200).send(ok({ authenticated: false, session_reset_required: true, email_verification_available: deps.mailAvailable }));
    const freeTrial = await withTransaction(deps.pool, async (db) => { await lockScanBudget(db); return trialView(await ensureTrialBudget(db, session.deviceSessionId)); });
    if (session.accountId === null) return reply.code(200).send(ok({ authenticated: false, free_trial: freeTrial, email_verification_available: deps.mailAvailable }));
    const account = await deps.pool.query<{ email: string | null; telegram_user_id: string | null; email_verified_at: Date | null }>(
      `SELECT email, telegram_user_id, email_verified_at FROM account WHERE id = $1 AND status = 'active'`,
      [session.accountId],
    );
    const row = account.rows[0];
    if (row === undefined) return reply.code(200).send(ok({ authenticated: false, email_verification_available: deps.mailAvailable }));
    const partner = await deps.pool.query<{ id: string }>(`SELECT id FROM partner WHERE account_id = $1`, [session.accountId]);
    const owner = isOwnerAccount({
      accountId: session.accountId, emailVerified: row.email_verified_at !== null,
      telegramUserId: row.telegram_user_id, email: row.email,
    }, deps.owners);
    return reply.code(200).send(ok({
      authenticated: true,
      free_trial: freeTrial,
      email: row.email,
      email_verified: row.email !== null && row.email_verified_at !== null,
      email_verification_available: deps.mailAvailable,
      telegram_linked: row.telegram_user_id !== null,
      tier: await resolveTier(deps.pool, session.accountId),
      partner: partner.rows.length > 0,
      owner,
    }));
    } catch { return reply.code(503).send(fail('dependency_unavailable', 'Не удалось проверить состояние аккаунта.')); }
  });
}
