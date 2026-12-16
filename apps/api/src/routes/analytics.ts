import { scanOwnerSql } from '../scan-access.js';
import type { FastifyInstance } from 'fastify';
import type { DbPool } from '@n4/db';
import { fail, ok } from '@n4/shared';
import { requireSession } from './scans.js';
import { requireOwner, type OwnerLists } from './admin.js';
import { recordServiceEvent } from '../analytics/record-event.js';
import { analyticsRange, serviceAnalytics } from '../analytics/report.js';

export function registerAnalyticsRoutes(app: FastifyInstance, pool: DbPool, owners: OwnerLists): void {
  app.post('/api/v1/analytics/events', { bodyLimit: 1024 }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const session = await requireSession(request, pool);
    if (!session) return reply.code(401).send(fail('unauthenticated', 'Сессия отсутствует.'));
    if (session.accountId !== null && session.accountStatus !== 'active') return reply.code(404).send(fail('not_found', 'Аккаунт недоступен.'));
    const body = request.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return reply.code(422).send(fail('invalid_event', 'Некорректное событие.'));
    const data = body as Record<string, unknown>;
    if (Object.keys(data).some((key) => key !== 'event' && key !== 'scan_id')) return reply.code(422).send(fail('invalid_event', 'Некорректное событие.'));
    if (data.event === 'pro_view' && data.scan_id === undefined) {
      await recordServiceEvent(pool, 'pro_view', session.deviceSessionId);
    } else if ((data.event === 'lenta_open' || data.event === 'lenta_cart_open') && typeof data.scan_id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(data.scan_id)) {
      const scan = await pool.query(`SELECT 1 FROM recognition WHERE id = $1 AND ${scanOwnerSql('recognition', '$2', '$3')} AND status = 'done'`, [data.scan_id, session.deviceSessionId, session.accountId]);
      if (scan.rowCount !== 1) return reply.code(404).send(fail('not_found', 'Скан не найден.'));
      await recordServiceEvent(pool, data.event, session.deviceSessionId, data.scan_id);
    } else return reply.code(422).send(fail('invalid_event', 'Некорректное событие.'));
    return reply.code(200).send(ok({ recorded: true }));
  });
  app.get<{ Querystring: { from?: string; through?: string } }>('/api/v1/admin/analytics', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const session = await requireSession(request, pool);
    if (!session || session.accountStatus !== 'active' || !(await requireOwner(request, { pool, owners }))) return reply.code(404).send(fail('not_found', 'Маршрут не найден.'));
    const range = analyticsRange(request.query.from, request.query.through);
    if (!range) return reply.code(422).send(fail('invalid_range', 'Укажите существующие даты и период до 93 дней.'));
    return reply.send(ok(await serviceAnalytics(pool, range)));
  });
}
