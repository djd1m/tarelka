// `POST /api/v1/consent` — GrantOrDeclineConsent (FR-consent-and-telegram-auth-5/6,
// маршрут 12 канона, DEC-A-019).
//
// Работает на ЛЮБОЙ сессии — анонимной или связанной с аккаунтом (маршрут НЕ требует входа):
// владелец записи — `account`, если `device_session.account_id` заполнен, иначе сама
// `device_session`.

import type { FastifyInstance } from 'fastify';
import { lockIdentityParticipants, lockScanBudget, withTransaction, type DbPool } from '@n4/db';
import { CANON, fail, ok, type Logger } from '@n4/shared';
import { grantOrDeclineConsent } from '../consent/grant-or-decline.js';
import { createOrReuseDeviceSession, hashSessionToken, SESSION_COOKIE_NAME } from '../session/create-device-session.js';
import { clientAddressFrom, toIpPrefix } from '../session/ip-prefix.js';
import { clearObsoletePwaCookie, pwaInstallationHash } from '../session/pwa-proof.js';

interface ConsentBody {
  readonly decision?: 'grant' | 'decline';
  readonly consent_version?: string;
  readonly consent_text_hash?: string;
}
class ConsentRefused extends Error {}

export function registerConsentRoute(app: FastifyInstance, pool: DbPool, logger: Logger): void {
  app.post<{ Body: ConsentBody }>('/api/v1/consent', async (request, reply) => {
    const body = request.body ?? {};
    if (body.decision !== 'grant' && body.decision !== 'decline') {
      return reply.code(422).send(fail('invalid_decision', 'decision обязан быть grant или decline'));
    }
    if (typeof body.consent_version !== 'string' || body.consent_version.trim() === '') {
      return reply.code(422).send(fail('unknown_consent_version', 'consent_version не указана'));
    }

    const presented = request.cookies[SESSION_COOKIE_NAME];
    const installationHash = pwaInstallationHash(request);
    const address = clientAddressFrom(request.headers['x-forwarded-for'], request.ip);
    const decision = body.decision, consentVersion = body.consent_version;
    let completed;
    try { completed = await withTransaction(pool, async db => {
      await lockScanBudget(db);
      await lockIdentityParticipants(db, { sessionHashes: presented ? [hashSessionToken(presented)] : [], installationHashes: installationHash ? [installationHash] : [] });
      const sessionOutcome = await createOrReuseDeviceSession(db, { presentedToken: presented, ipPrefix: toIpPrefix(address), installationHash, participantsLocked: true });
      const session = sessionOutcome.session;
      const ownerTable = session.account_id !== null ? ('account' as const) : ('device_session' as const);
      const result = await grantOrDeclineConsent(db, { ownerTable, ownerId: session.account_id ?? session.id,
        decision, consentVersion, consentTextHash: body.consent_text_hash ?? '' });
      if (result.outcome === 'refused') throw new ConsentRefused();
      return { sessionOutcome, ownerTable, result };
    }); } catch (error) {
      if (error instanceof ConsentRefused) return reply.code(422).send(fail('unknown_consent_version', 'согласие на неизвестный текст не является согласием'));
      throw error;
    }
    const { sessionOutcome, ownerTable, result } = completed;

    if (sessionOutcome.issuedToken !== undefined) {
      reply.setCookie(SESSION_COOKIE_NAME, sessionOutcome.issuedToken, {
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
        maxAge: CANON.anonymousDiaryDays * 24 * 60 * 60,
      });
    }
    clearObsoletePwaCookie(reply, sessionOutcome.clearPwaCookie);

    if (result.outcome === 'declined') {
      // Аудит отказа: владелец, версия текста, время — структурный журнал (`ConsentAndErasure`
      // шаг 2). `consent_at` НЕ пишется: отсутствие поля уже есть состояние «согласия нет».
      logger.info('consent_declined', { owner_table: ownerTable, consent_version: result.consentVersion });
    }

    return reply
      .code(200)
      .send(ok({ decision: result.outcome === 'granted' ? 'grant' : 'decline', consent_version: result.consentVersion, recorded_at: result.recordedAt.toISOString() }));
  });
}
