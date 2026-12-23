// Кабинет владельца: `GET /api/v1/admin/overview`, `POST /api/v1/admin/payouts` (FR-CAB-2/3).
//
// ДОСТУП — по закрытому списку владельцев В КОДЕ, не в окружении
// (`fail-closed-defaults.md`, правило 3): вынесенный наружу список однажды приедет пустым, а
// пустой список читается как «ограничений нет» ровно там, где он единственная защита.
//
// Чужому — `404`, а не `403`: `403` подтвердил бы, что кабинет существует, а перебор и есть
// способ это выяснить (`security.md`).

import { createHash } from 'node:crypto';
import { OWNER_EMAILS, VERIFIED_OWNER_DIGESTS } from '../auth/verified-owners.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { DbPool } from '@n4/db';
import { withTransaction, readPartnerReviewBalance } from '@n4/db';
import { fail, ok, type Logger } from '@n4/shared';
import { requireSession } from './scans.js';
import { deliverNotification, notifyPartner, type TelegramSender } from '../notifications/notify.js';
import { registerRefundReviewRoutes, lockCurrentOwner } from '../billing/review.js';
import { paymentHttpError, requirePaymentOrigin } from '../billing/http.js';

/**
 * Владельцы продукта. Пусто ЗАКОННО и означает «кабинет закрыт всем» — это самое строгое
 * состояние, а не самое разрешающее.
 */
export const OWNER_TELEGRAM_USER_IDS: readonly number[] = [];
/** OWN-012: владелец входит и по почте (PWA — первый приоритет). Тот же закрытый список В КОДЕ. */
export { OWNER_EMAILS };

export interface OwnerLists {
  readonly ownerTelegramUserIds?: readonly number[];
  readonly ownerEmails?: readonly string[];
}

export interface AdminDeps extends OwnerLists {
  readonly appOrigin: string;
  readonly holdDays: number;
  readonly pool: DbPool;
  readonly logger: Logger;
  /** Отправитель уведомлений наружу; `undefined` — только строка в базе. */
  readonly notificationSender?: TelegramSender;
}

/** These fields must come from the same active account. */
export function isOwnerAccount(account: {
  readonly accountId: string;
  readonly emailVerified: boolean;
  readonly telegramUserId: string | null;
  readonly email: string | null;
}, lists: OwnerLists): boolean {
  const ids = lists.ownerTelegramUserIds ?? OWNER_TELEGRAM_USER_IDS;
  const emails = (lists.ownerEmails ?? OWNER_EMAILS).map((e) => e.toLowerCase());
  if (account.telegramUserId !== null) {
    const id = Number(account.telegramUserId);
    if (Number.isSafeInteger(id) && ids.includes(id)) return true;
  }
  if (!account.email) return false;
  const email = account.email.toLowerCase();
  if (emails.includes(email)) return true;

  // Explicit lists replace the production policy for isolated instances.
  if (lists.ownerEmails !== undefined || lists.ownerTelegramUserIds !== undefined ||
      account.emailVerified !== true || !account.accountId) return false;
  const digest = createHash('sha256').update(`n4-owner-v1\0${account.accountId}\0${email}`).digest('hex');
  return VERIFIED_OWNER_DIGESTS.includes(digest);
}

interface PayoutBody {
  readonly partner_id?: unknown;
  readonly amount_minor?: unknown;
  readonly payout_key?: unknown;
  readonly note?: unknown;
}

export async function requireOwner(request: FastifyRequest, deps: { readonly pool: DbPool; readonly owners: OwnerLists }): Promise<{ accountId: string } | null> {
  const session = await requireSession(request, deps.pool);
  if (session === null || session.accountId === null || session.accountStatus !== 'active') return null;
  const account = await deps.pool.query<{ telegram_user_id: string | null; email: string | null; email_verified: boolean }>(
    `SELECT telegram_user_id, email, email_verified_at IS NOT NULL AS email_verified FROM account WHERE id = $1 AND status = 'active'`,
    [session.accountId],
  );
  const row = account.rows[0];
  if (row === undefined) return null;
  if (!isOwnerAccount({
    accountId: session.accountId, emailVerified: row.email_verified,
    telegramUserId: row.telegram_user_id, email: row.email,
  }, deps.owners)) return null;
  return { accountId: session.accountId };
}

export function registerAdminRoutes(app: FastifyInstance, deps: AdminDeps): void {
  registerRefundReviewRoutes(app, deps);
  const origin = new URL(deps.appOrigin).origin;
  app.addHook('onRequest', async (request, reply) => {
    if (request.method === 'POST' && request.routeOptions.url === '/api/v1/admin/payouts') requirePaymentOrigin(request, reply, deps.appOrigin);
  });
  app.get('/api/v1/admin/overview', async (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('Cache-Control', 'no-store');
    if ((await requireOwner(request, { pool: deps.pool, owners: deps })) === null) return reply.code(404).send(fail('not_found', 'маршрут не найден'));

    const data = await withTransaction(deps.pool,async db => {
      await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const revenue = await db.query<{ gross: string | null; net: string | null; payments: string }>(
        `SELECT sum(gross_minor) gross, sum(net_minor) net, count(*) payments FROM payment WHERE status = 'succeeded'`,
      );
      const subscriptions = await db.query<{ status: string; c: string }>(
        `SELECT status::text AS status, count(*) c FROM subscription GROUP BY status`,
      );
      const partners = await db.query<{
        partner_id: string; display_name: string; contact: string; verified_email: string | null;
        balance: string; available: string; has_account: boolean; active: boolean;
      }>(
        `SELECT p.id AS partner_id, p.display_name, p.contact, (p.account_id IS NOT NULL) AS has_account,
                p.status = 'active' AS active, a.email AS verified_email,
                coalesce(sum(ce.amount_minor), 0) AS balance,
                coalesce(sum(ce.amount_minor) FILTER (WHERE ce.amount_minor < 0 OR ce.available_at <= now()), 0) AS available
         FROM partner p LEFT JOIN commission_entry ce ON ce.partner_id = p.id
         LEFT JOIN account a ON a.id = p.account_id AND a.status = 'active' AND a.email_verified_at IS NOT NULL
         GROUP BY p.id, a.email ORDER BY balance DESC, p.created_at DESC, p.id`,
      );
      // Отдельно от начислений, чтобы несколько кодов одного партнёра не умножали баланс.
      type Code = { code: string; status: 'active' | 'blocked' };
      const codes = await db.query<Code & { partner_id: string }>(
        'SELECT partner_id, code, status FROM partner_code ORDER BY created_at, id',
      );
      const byPartner = new Map<string, Code[]>();
      for (const { partner_id, code, status } of codes.rows) {
        const list = byPartner.get(partner_id) ?? [];
        list.push({ code, status });
        byPartner.set(partner_id, list);
      }
      const review = await db.query<{ c: string }>(`SELECT count(*) c FROM payment WHERE needs_review`);

      const cutoff = (await db.query<{at: Date}>('SELECT transaction_timestamp() AS at')).rows[0]!.at;
      const balances = new Map(await Promise.all(partners.rows.map(async p => [p.partner_id, await readPartnerReviewBalance(db,p.partner_id,cutoff)] as const)));
      return {
        revenue_gross_minor: Number(revenue.rows[0]?.gross ?? 0),
        revenue_net_minor: Number(revenue.rows[0]?.net ?? 0),
        payments_count: Number(revenue.rows[0]?.payments ?? 0),
        subscriptions: Object.fromEntries(subscriptions.rows.map((r) => [r.status, Number(r.c)])),
        // Платежи, ушедшие в ручной разбор: сумма не совпала с ценой или провайдер не назвал
        // удержание. Их нельзя не показывать — иначе они тихо копятся.
        needs_review_count: Number(review.rows[0]?.c ?? 0),
        partners: partners.rows.map((r) => ({
          partner_id: r.partner_id,
          display_name: r.display_name,
          contact: r.contact,
          verified_email: r.verified_email,
          referral_links: (byPartner.get(r.partner_id) ?? []).map(({ code, status }) =>
            r.active && status === 'active'
              ? { code, status, referral_url: `${origin}/r/${encodeURIComponent(code)}` }
              : { code, status: 'blocked', referral_url: '' }),

          balance_minor: Number(r.balance),
          available_minor: Number(r.available),
          held_for_review_minor: balances.get(r.partner_id)!.heldForReviewMinor,
          payable_minor: balances.get(r.partner_id)!.payableMinor,
          // OWN-012: партнёру без аккаунта владелец выписывает приглашение из кабинета.
          needs_invite: !r.has_account,
        })),
      };
    });
    return reply.code(200).send(ok(data));
  });

  app.post('/api/v1/admin/payouts', async (request: FastifyRequest<{ Body: PayoutBody }>, reply: FastifyReply) => {
    reply.header('Cache-Control', 'no-store');
    const owner = await requireOwner(request, { pool: deps.pool, owners: deps });
    if (owner === null) return reply.code(404).send(fail('not_found', 'маршрут не найден'));

    const body = request.body ?? {};
    const partnerId = typeof body.partner_id === 'string' ? body.partner_id : '';
    const amountMinor = body.amount_minor;
    const payoutKey = typeof body.payout_key === 'string' ? body.payout_key.trim() : '';
    if (partnerId === '' || payoutKey === '') {
      return reply.code(422).send(fail('invalid_payout', 'partner_id и payout_key обязательны'));
    }
    if (typeof amountMinor !== 'number' || !Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      return reply.code(422).send(fail('invalid_amount', 'сумма выплаты обязана быть положительным целым числом копеек'));
    }

    try {
      const outcome = await withTransaction(deps.pool, async (client) => {
        await lockCurrentOwner(client,deps,owner.accountId,owner.accountId,request.cookies.n4_session ?? '');
        // Блокируется СТРОКА ПАРТНЁРА, а не результат суммы: `FOR UPDATE` с агрегатом
        // Postgres не принимает, а блокировка строк леджера не помешала бы появиться НОВОЙ
        // записи между чтением и вставкой. Партнёр — та точка, за которую выплаты этому
        // партнёру выстраиваются в очередь.
        const locked = await client.query<{ id: string }>(`SELECT id FROM partner WHERE id = $1 FOR UPDATE`, [partnerId]);
        if (locked.rows[0] === undefined) return { kind: 'unknown_partner' as const };

        // ⚠ ПОВТОРНОСТЬ ПРОВЕРЯЕТСЯ РАНЬШЕ БАЛАНСА, и порядок здесь — не стиль. После
        // успешной выплаты доступное уменьшается на её сумму, поэтому повтор того же
        // запроса не проходит проверку баланса и получил бы «недостаточно средств» — то
        // есть отказ вместо «уже выплачено». Оператор прочитал бы это как несостоявшуюся
        // выплату и заплатил бы второй раз мимо системы.
        const already = await client.query<{ id: string }>(
          `SELECT id FROM commission_entry WHERE partner_id = $1 AND kind = 'payout' AND payout_key = $2`,
          [partnerId, payoutKey],
        );
        if (already.rows[0] !== undefined) return { kind: 'duplicate' as const };

        // Доступное считается ВНУТРИ транзакции: между чтением и записью баланс мог
        // измениться возвратом, и выплата ушла бы сверх доступного.
        const availableMinor = (await readPartnerReviewBalance(client,partnerId,new Date())).payableMinor;
        if (amountMinor > availableMinor) {
          return { kind: 'over' as const, availableMinor };
        }
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO commission_entry (partner_id, kind, amount_minor, available_at, payout_key, note)
           VALUES ($1, 'payout', $2, now(), $3, $4)
           ON CONFLICT DO NOTHING RETURNING id`,
          [partnerId, -amountMinor, payoutKey, typeof body.note === 'string' ? body.note.slice(0, 500) : null],
        );
        // Двойной клик по кнопке не выплачивает дважды: уникальность держит БАЗА.
        if (inserted.rows[0] === undefined) return { kind: 'duplicate' as const };
        return { kind: 'recorded' as const, id: inserted.rows[0].id, availableMinor: availableMinor - amountMinor };
      });

      if (outcome.kind === 'unknown_partner') {
        // Несуществующий партнёр — `404`, как и чужой: перебор идентификаторов не должен
        // отличать «нет такого» от «есть, но не ваш».
        return reply.code(404).send(fail('not_found', 'партнёр не найден'));
      }
      if (outcome.kind === 'over') {
        // Отказ НАЗЫВАЕТ доступную сумму: «недостаточно» без числа непроверяемо.
        return reply.code(422).send(fail('over_available', `сумма превышает доступную к выплате: ${outcome.availableMinor} копеек`));
      }
      if (outcome.kind === 'duplicate') {
        return reply.code(200).send(ok({ recorded: false, reason: 'duplicate_payout_key' }));
      }
      deps.logger.info('payout_recorded', { partnerId, amountMinor });
      // Уведомление о выплате — вне транзакции записи: сама выплата уже зафиксирована, и
      // отказ уведомления не имеет права её отменять (DEC-A-059). Строка в базе создаётся
      // всегда, доставка наружу — по возможности.
      const notificationId = await notifyPartner(deps.pool, { partnerId, kind: 'payout_recorded', amountMinor });
      if (notificationId !== null) {
        await deliverNotification(deps.pool, { sender: deps.notificationSender ?? null, logger: deps.logger }, notificationId);
      }
      return reply.code(201).send(ok({ recorded: true, entry_id: outcome.id, available_after_minor: outcome.availableMinor }));
    } catch (error) {
      deps.logger.warn('payout_failed', { reason: 'transaction_refused' });
      return paymentHttpError(error,reply);
    }
  });
}
