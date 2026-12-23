// `GET /api/v1/partner/dashboard?window=day|week|all` — PartnerDashboard (маршрут 8 канона,
// FR-partner-codes-and-cabinet-9/10/11).
//
// Аутентификация — ТОТ ЖЕ контракт, что `DELETE /api/v1/account` (`routes/account-delete.ts`):
// токен из cookie ИЛИ заголовка `Authorization: Bearer`, сессия обязана быть связана с
// аккаунтом (`device_session.account_id IS NOT NULL`) — без входа через Telegram кабинета
// не существует. Отсутствие входа — `401`; вход есть, но аккаунт не партнёр — `403`
// (`.claude/rules/security.md`, единственное поименованное исключение из правила «чужое =
// 404»): ответ не подтверждает и не опровергает существование чужого кода, а лишь то, что
// ВЫЗЫВАЮЩИЙ не партнёр.
//
// AC-partner-codes-and-cabinet-17 (страж по исходнику, `dashboard-server-authority-guard.
// test.ts`): код кабинета разрешается ИСКЛЮЧИТЕЛЬНО из `accountId` этой сессии. Значение из
// `request.query`/`request.body` в вызов `queryPartnerDashboard` НЕ передаётся никогда —
// проверять этот файл на попытку прочитать оттуда `code`.

import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DbPool } from '@n4/db';
import { fail, ok } from '@n4/shared';
import { queryPartnerDashboard, type DashboardWindow } from '../partner/dashboard-query.js';
import { activePartnerActor } from '../partner/actor.js';
import { registerPartnerReport } from './partner-report.js';

/**
 * `raw` разбирается из `unknown` (query — внешний вход) через явное сравнение с закрытым
 * множеством, а не приводится типом (`coding-style.md`: `req as CustomType` — известные
 * грабли стека). `undefined` по умолчанию — `day`; форма вне множества — `invalid`.
 */
function parseWindow(raw: string | undefined): DashboardWindow | 'invalid' {
  if (raw === undefined) return 'day';
  if (raw === 'day' || raw === 'week' || raw === 'all') return raw;
  return 'invalid';
}

interface DashboardQuery {
  readonly window?: string;
}

export function registerPartnerRoutes(app: FastifyInstance, pool: DbPool): void {
  registerPartnerReport(app, pool);

  app.get<{ Querystring: DashboardQuery }>('/api/v1/partner/dashboard', async (request: FastifyRequest<{ Querystring: DashboardQuery }>, reply) => {
    reply.header('Cache-Control', 'no-store');
    const accountId = await activePartnerActor(request, pool).catch(() => undefined);
    if (accountId === undefined) return reply.code(503).send(fail('dependency_unavailable', 'данные временно недоступны'));
    if (accountId === null) return reply.code(401).send(fail('unauthenticated', 'вход обязателен'));

    const window = parseWindow(request.query.window);
    if (window === 'invalid') {
      return reply.code(422).send(fail('invalid_window', 'window обязан быть day, week или all'));
    }

    // Код кабинета — ТОЛЬКО из accountId этой сессии (AC-17). Никакого чтения
    // `request.query.code`/`request.body` здесь и не может быть: `queryPartnerDashboard`
    // не принимает параметра кода вовсе.
    const outcome = await queryPartnerDashboard(pool, { accountId, window }).catch(() => null);
    if (outcome === null) return reply.code(503).send(fail('dependency_unavailable', 'данные временно недоступны'));
    if (outcome.outcome === 'not_partner') {
      return reply.code(403).send(fail('not_partner', 'вызывающий не является партнёром'));
    }

    return reply.code(200).send(ok(outcome.data));
  });
}
