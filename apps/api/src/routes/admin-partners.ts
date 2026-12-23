// Заведение партнёра и его кода владельцем (пункт 2 из пяти пробелов, 16.09.2026).
//
// До этого маршрута строка `partner` и её `partner_code` вставлялись SQL-запросом в базу
// руками: кнопка «пригласить» в кабинете работала только для УЖЕ существующего партнёра, а
// откуда он там берётся — не отвечал никто. Владелец не обязан открывать psql, чтобы завести
// блогера.
//
// `POST /api/v1/admin/partners` — расширение закрытого списка маршрутов канона; записано в
// `docs/decisions-autonomous.md` (DEC-A-057), а не добавлено молча.
//
// Доступ — тот же `requireOwner`, что и у остальных маршрутов кабинета: посторонний получает
// `404`, а не `403`, и не узнаёт, что маршрут существует.

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { PaymentDomainError, withTransaction, type DbPool } from '@n4/db';
import { fail, ok, type Logger } from '@n4/shared';
import { SESSION_COOKIE_NAME } from '../session/create-device-session.js';
import { lockCurrentOwner } from '../billing/review.js';
import { reservePartnerCode } from '../partner/issue-code.js';
import { normalizeCode } from '../partner/normalize-code.js';
import { requireOwner, type OwnerLists } from './admin.js';

export interface AdminPartnersDeps {
  readonly pool: DbPool;
  readonly logger: Logger;
  readonly owners: OwnerLists;
}

interface CreatePartnerBody {
  readonly display_name?: unknown;
  readonly contact?: unknown;
  readonly code?: unknown;
  readonly request_id?: unknown;
  readonly commission_rate_bp?: unknown;
}

/** Тот же формат, что CHECK в схеме: 4–12 знаков, заглавная латиница и цифры. */
const CODE_RE = /^[A-Z0-9]{4,12}$/;
const REQUEST_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NAME_MAX = 100;
const DEFAULT_RATE_BP = 5000;

class CodeTakenError extends Error {}
class RequestConflictError extends Error {}

/** Строка обязательна, не пуста после обрезки и не длиннее предела. */
function requireText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed === '' || trimmed.length > max) return null;
  return trimmed;
}

export function registerAdminPartnersRoutes(app: FastifyInstance, deps: AdminPartnersDeps): void {
  app.post('/api/v1/admin/partners', async (request: FastifyRequest<{ Body: CreatePartnerBody }>, reply: FastifyReply) => {
    reply.header('Cache-Control', 'no-store');
    const owner = await requireOwner(request, { pool: deps.pool, owners: deps.owners });
    if (owner === null) {
      return reply.code(404).send(fail('not_found', 'маршрут не найден'));
    }

    const body = request.body ?? {};
    const displayName = requireText(body.display_name, NAME_MAX);
    if (displayName === null) return reply.code(422).send(fail('invalid_display_name', `имя партнёра обязательно и не длиннее ${NAME_MAX} знаков`));
    const contact = requireText(body.contact, NAME_MAX);
    if (contact === null) return reply.code(422).send(fail('invalid_contact', `контакт обязателен и не длиннее ${NAME_MAX} знаков`));

    // Только старый клиент указывает код. Явно переданный неверный код не заменяем.
    const manualCode = body.code === undefined ? null : typeof body.code === 'string' ? normalizeCode(body.code) : '';
    if (manualCode !== null && !CODE_RE.test(manualCode)) {
      return reply.code(422).send(fail('invalid_code', 'код — от 4 до 12 знаков: заглавная латиница и цифры'));
    }
    const requestId = body.request_id;
    if (requestId !== undefined && (manualCode !== null || typeof requestId !== 'string' || !REQUEST_ID_RE.test(requestId))) {
      return reply.code(422).send(fail('invalid_request_id', 'для автоматического кода допустим идентификатор запроса UUID v4'));
    }

    // Ставка — необязательна; отсутствие означает КАНОНИЧЕСКИЕ 50 %, а не ноль. Значение вне
    // 0…10000 базисных пунктов отвергается: «сто процентов и ещё немного» — это не договор.
    const rateRaw = body.commission_rate_bp;
    let rateBp = DEFAULT_RATE_BP;
    if (rateRaw !== undefined && rateRaw !== null && rateRaw !== '') {
      if (typeof rateRaw !== 'number' || !Number.isSafeInteger(rateRaw) || rateRaw < 0 || rateRaw > 10_000) {
        return reply.code(422).send(fail('invalid_rate', 'ставка — целое число базисных пунктов от 0 до 10000 (5000 = 50 %)'));
      }
      rateBp = rateRaw;
    }

    try {
      const created = await withTransaction(deps.pool, async (client) => {
        await lockCurrentOwner(client, deps.owners, owner.accountId, owner.accountId, request.cookies[SESSION_COOKIE_NAME] ?? '');
        const partner = await client.query<{ id: string }>(
          `INSERT INTO partner (display_name, contact, commission_rate_bp, creation_request_id)
           VALUES ($1, $2, $3, $4) ON CONFLICT (creation_request_id) DO NOTHING RETURNING id`,
          [displayName, contact, rateBp, requestId ?? null],
        );
        const partnerId = partner.rows[0]?.id;
        if (!partnerId) {
          // Повтор после обрыва связи. Не выдаём новый код при изменении параметров или блокировке.
          const previous = await client.query<{ id: string; code: string; status: string }>(
            `SELECT p.id, pc.code, pc.status
               FROM partner p JOIN partner_code pc ON pc.partner_id = p.id
              WHERE p.creation_request_id = $1 AND p.display_name = $2 AND p.contact = $3
                AND p.commission_rate_bp = $4 AND p.status = 'active'
              ORDER BY pc.created_at, pc.id LIMIT 1`,
            [requestId, displayName, contact, rateBp],
          );
          const row = previous.rows[0];
          if (!row || row.status !== 'active') throw new RequestConflictError();
          return { partnerId: row.id, code: row.code, isNew: false };
        }
        // Ошибка выдачи кода откатывает и создание партнёра.
        const insertCode = async (code: string): Promise<boolean> => {
          const result = await client.query(
            `INSERT INTO partner_code (partner_id, code) VALUES ($1, $2)
             ON CONFLICT (code) DO NOTHING RETURNING id`,
            [partnerId, code],
          );
          return result.rows.length === 1;
        };
        if (manualCode !== null && !(await insertCode(manualCode))) throw new CodeTakenError();
        return { partnerId, code: manualCode ?? await reservePartnerCode(insertCode), isNew: true };
      });
      if (created.isNew) deps.logger.info('partner_created', { partner_id: created.partnerId });
      return reply.code(201).send(ok({ partner_id: created.partnerId, code: created.code, commission_rate_bp: rateBp }));
    } catch (error) {
      if (error instanceof PaymentDomainError && error.code === 'not_found') return reply.code(404).send(fail('not_found', 'маршрут не найден'));
      if (error instanceof CodeTakenError) return reply.code(409).send(fail('code_taken', 'такой код уже занят — придумайте другой'));
      if (error instanceof RequestConflictError) return reply.code(409).send(fail('partner_request_conflict', 'данные изменились, проверьте список партнёров'));
      deps.logger.error('partner_create_failed', { reason: 'partner_or_code_insert_failed' });
      return reply.code(503).send(fail('dependency_unavailable', 'база данных недоступна'));
    }
  });
}
