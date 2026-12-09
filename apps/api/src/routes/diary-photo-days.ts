import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbPool } from '@n4/db';
import { fail, ok } from '@n4/shared';
import { SESSION_COOKIE_NAME } from '../session/create-device-session.js';
import { getPhotoDays } from '../diary/get-photo-days.js';

export function registerDiaryPhotoDaysRoute(app: FastifyInstance, pool: DbPool): void {
  app.get('/api/v1/diary/photo-days', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const token = request.cookies[SESSION_COOKIE_NAME];
    if (token === undefined || token.trim() === '') return reply.code(401).send(fail('unauthenticated', 'сессия отсутствует'));
    const query = request.query as { month?: unknown };
    const result = await getPhotoDays(pool, createHash('sha256').update(token, 'utf8').digest('hex'), query.month);
    if (result.outcome === 'unauthenticated') return reply.code(401).send(fail('unauthenticated', 'сессия отсутствует'));
    if (result.outcome === 'inactive') return reply.code(404).send(fail('not_found', 'дневник не найден'));
    if (result.outcome === 'invalid_month') return reply.code(422).send(fail('invalid_month', 'month обязан быть месяцем YYYY-MM с января 2020 до текущего по Москве'));
    if (result.outcome === 'ok') return reply.send(ok({ month: result.month, days: result.days }, { timezone: 'Europe/Moscow' }));
  });
}
