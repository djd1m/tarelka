import type { FastifyInstance } from 'fastify';
import type { DbPool } from '@n4/db';
import { fail, ok } from '@n4/shared';
import { activePartnerActor } from '../partner/actor.js';
import { queryPartnerReport } from '../partner/report-query.js';

export function registerPartnerReport(app: FastifyInstance, pool: DbPool): void {
  app.get<{ Querystring: Record<string, unknown> }>('/api/v1/partner/report', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const accountId = await activePartnerActor(request, pool).catch(() => undefined);
    if (accountId === undefined) return reply.code(503).send(fail('dependency_unavailable', 'данные временно недоступны'));
    if (accountId === null) return reply.code(401).send(fail('unauthenticated', 'вход обязателен'));

    const { window = 'day', code } = request.query;
    if (window !== 'day' && window !== 'week' && window !== 'all') {
      return reply.code(422).send(fail('invalid_window', 'window обязан быть day, week или all'));
    }
    if (Object.keys(request.query).some((key) => key !== 'window' && key !== 'code')
      || (code !== undefined && (typeof code !== 'string' || !/^[A-Z0-9]{4,12}$/.test(code)))) {
      return reply.code(422).send(fail('invalid_filter', 'неверный фильтр отчёта'));
    }

    const result = await queryPartnerReport(pool, { accountId, window, code: code ?? null }).catch(() => null);
    if (!result) return reply.code(503).send(fail('dependency_unavailable', 'данные временно недоступны'));
    if (result.outcome === 'not_partner') return reply.code(403).send(fail('not_partner', 'вызывающий не является партнёром'));
    if (result.outcome === 'not_found') return reply.code(404).send(fail('not_found', 'код не найден'));
    return reply.send(ok(result.data));
  });
}
