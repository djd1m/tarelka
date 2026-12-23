// Full ledger aggregates are independent of the bounded history page (ADR-013/014).
import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbPool } from '@n4/db';
import { withTransaction, readPartnerReviewBalance } from '@n4/db';
import { fail, ok, nextPayoutDate } from '@n4/shared';
import { activePartnerActor } from '../partner/actor.js';
import { encodeHistoryCursor, parseHistoryQuery, safeMinor } from '../partner/earnings-cursor.js';

export interface EarningsDeps { readonly pool: DbPool; readonly appOrigin: string }
interface EntryRow {
  code: string | null; payment_kind: 'first' | 'repeat' | null; demo: boolean;
  id: string; kind: string; amount_minor: number; available_at: Date; created_at: Date; cursor_at: string }
export function registerEarningsRoute(app: FastifyInstance, deps: EarningsDeps): void {
  const origin = new URL(deps.appOrigin).origin;
  app.get<{ Querystring: Record<string, unknown> }>('/api/v1/partner/earnings', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const accountId = await activePartnerActor(request, deps.pool).catch(() => undefined);
    if (accountId === undefined) return reply.code(503).send(fail('dependency_unavailable', 'данные временно недоступны'));
    if (accountId === null) return reply.code(401).send(fail('unauthenticated', 'вход обязателен'));
    let query: ReturnType<typeof parseHistoryQuery>;
    try { query = parseHistoryQuery(request.query); }
    catch (error) { return reply.code(422).send(fail((error as Error).message, 'неверный параметр истории')); }
    try {
      const data = await withTransaction(deps.pool, async (db) => {
        await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const partner = (await db.query<{ id: string; commission_rate_bp: number }>(
          `SELECT p.id,p.commission_rate_bp FROM partner p JOIN account a ON a.id=p.account_id
           WHERE p.account_id=$1 AND a.status='active'`, [accountId])).rows[0];
        if (!partner) return null;
        const now = new Date(), payoutDate = nextPayoutDate(now);
        const sums = (await db.query<Record<string, string>>(`SELECT
          COALESCE(sum(amount_minor) FILTER (WHERE kind='accrual'),0) AS accrued_total_minor,
          COALESCE(sum(amount_minor) FILTER (WHERE kind='clawback'),0) AS clawed_back_total_minor,
          -COALESCE(sum(amount_minor) FILTER (WHERE kind='payout'),0) AS paid_out_total_minor,
          COALESCE(sum(amount_minor),0) AS balance_minor,
          COALESCE(sum(CASE WHEN amount_minor<0 OR available_at<=$2 THEN amount_minor ELSE 0 END),0) AS due_next_payout_minor
          FROM commission_entry WHERE partner_id=$1`, [partner.id, payoutDate])).rows[0]!;
        const totals = Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, safeMinor(v)]));
        const reviewBalance = await readPartnerReviewBalance(db,partner.id,payoutDate);
        const currentBalance = await readPartnerReviewBalance(db,partner.id,now);
        const rows = (await db.query<EntryRow>(`SELECT ce.id, ce.kind::text, ce.amount_minor, ce.available_at, ce.created_at,
          pc.code, CASE WHEN d.first_payment_id IS NULL THEN NULL
            WHEN d.first_payment_id=p.id THEN 'first' ELSE 'repeat' END AS payment_kind,
          coalesce(p.provider='fake' OR p.environment IN ('test','fake'), false) AS demo,
          to_char(ce.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at
          FROM commission_entry ce
          LEFT JOIN payment p ON p.id=ce.payment_id
          LEFT JOIN partner_first_paid_attribution d ON d.account_id=p.account_id
            AND d.partner_id=ce.partner_id AND d.decision='fixed'
          LEFT JOIN partner_code pc ON pc.id=d.partner_code_id AND pc.partner_id=ce.partner_id
          WHERE ce.partner_id=$1 AND ($7::text IS NULL OR ce.kind::text=$7)
          AND ($2::timestamptz IS NULL OR (ce.created_at,ce.id)<=($2::timestamptz,$3::uuid))
          AND ($4::timestamptz IS NULL OR (ce.created_at,ce.id)<($4::timestamptz,$5::uuid))
          ORDER BY ce.created_at DESC,ce.id DESC LIMIT $6`, [partner.id, query.cursor?.anchor.at ?? null,
          query.cursor?.anchor.id ?? null, query.cursor?.after.at ?? null, query.cursor?.after.id ?? null, query.limit + 1,
          query.kind ?? null])).rows;
        const page = rows.slice(0, query.limit);
        const last = page.at(-1), first = page[0];
        const links = (await db.query<{ code: string; status: 'active' | 'blocked' }>(
          'SELECT code,status::text FROM partner_code WHERE partner_id=$1 ORDER BY created_at,id', [partner.id])).rows;
        return {
          actor_key: createHash('sha256').update(`cabinet:${accountId}:${partner.id}`).digest('hex'),
          commission_rate_bp: partner.commission_rate_bp, ...totals,
          held_for_review_minor: reviewBalance.heldForReviewMinor,
          payable_minor: reviewBalance.payableMinor,
          held_now_minor: currentBalance.heldForReviewMinor,
          payable_now_minor: currentBalance.payableMinor,
          deferred_to_following_minor: safeMinor(totals.balance_minor! - totals.due_next_payout_minor!),
          next_payout_date: payoutDate.toISOString(),
          referral_links: links.map((l) => ({ ...l, referral_url: `${origin}/r/${encodeURIComponent(l.code)}` })),
          entries: page.map((entry) => ({ code: entry.code, payment_kind: entry.payment_kind, demo: entry.demo, id: entry.id, kind: entry.kind, amount_minor: entry.amount_minor, available_at: entry.available_at, created_at: entry.created_at })),
          next_cursor: rows.length > query.limit && last && first ? encodeHistoryCursor({ v: 1,
            anchor: query.cursor?.anchor ?? { at: first.cursor_at, id: first.id },
            after: { at: last.cursor_at, id: last.id } }) : null,
        };
      });
      if (data === null) return reply.code(403).send(fail('not_partner', 'вызывающий не является партнёром'));
      return reply.send(ok(data));
    } catch { return reply.code(503).send(fail('dependency_unavailable', 'данные временно недоступны')); }
  });
}
