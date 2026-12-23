import type { FastifyInstance } from 'fastify';
import {
  clawbackDelta, identityFromRow, lockOwnedPaymentIntent, lockPaymentAccount, PaymentDomainError,
  requireSafeEntitlementEnd, requireUuid, resolutionRequestHash, samePaymentIdentity, withTransaction,
  type DbClient, type RefundResolutionRequest,
} from '@n4/db';
import { accrualAmountMinor, fail, ok } from '@n4/shared';
import { hashSessionToken, SESSION_COOKIE_NAME } from '../session/create-device-session.js';
import { requireOwner, isOwnerAccount, type OwnerLists, type AdminDeps } from '../routes/admin.js';
import { closedBody, paymentHttpError, privatePayment, requirePaymentOrigin } from './http.js';
import { fulfillPayment, lockAffectedPartners, type MoneyPayment } from './application.js';

const timestamp = (column: string) => `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
interface Cursor { at: string; id: string }
function parseCursor(value: unknown): Cursor | null {
  if (value === undefined) return null;
  if (typeof value !== 'string' || value.length > 512 || !/^[A-Za-z0-9_-]+$/.test(value)) throw new PaymentDomainError('invalid_query');
  let parsed: unknown;
  try { parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')); } catch { throw new PaymentDomainError('invalid_query'); }
  const row = closedBody(parsed, ['at', 'id']);
  if (typeof row.at !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(row.at) || !Number.isFinite(Date.parse(row.at)) || new Date(row.at).toISOString().slice(0,19)!==row.at.slice(0,19) || typeof row.id !== 'string') throw new PaymentDomainError('invalid_query');
  requireUuid(row.id); return { at: row.at, id: row.id };
}
function parseResolution(body: unknown): RefundResolutionRequest {
  const row = closedBody(body, ['idempotency_key','expected_refund_version','entitlement_action','expected_end','new_end','target_clawback_minor','evidence_ref']);
  if (typeof row.idempotency_key !== 'string' || typeof row.expected_refund_version !== 'string'
    || row.entitlement_action !== 'preserve' && row.entitlement_action !== 'set_end'
    || row.expected_end !== null && typeof row.expected_end !== 'string'
    || row.new_end !== null && typeof row.new_end !== 'string'
    || typeof row.target_clawback_minor !== 'number' || typeof row.evidence_ref !== 'string') throw new PaymentDomainError('invalid_resolution');
  const request: RefundResolutionRequest = { idempotencyKey: row.idempotency_key, expectedRefundVersion: row.expected_refund_version,
    entitlementAction: row.entitlement_action, expectedEnd: row.expected_end, newEnd: row.new_end,
    targetClawbackMinor: row.target_clawback_minor, evidenceRef: row.evidence_ref };
  resolutionRequestHash(request); return request;
}
interface Accrual { id: string; amount_minor: number; partner_id: string }
async function accrual(db: DbClient, paymentId: string): Promise<Accrual | undefined> {
  return (await db.query<Accrual>("SELECT id,amount_minor,partner_id FROM commission_entry WHERE payment_id=$1 AND kind='accrual'", [paymentId])).rows[0];
}
async function previousClawback(db: DbClient, paymentId: string): Promise<number> {
  const value = Number((await db.query<{ amount: string }>("SELECT (-coalesce(sum(amount_minor::bigint),0))::text AS amount FROM commission_entry WHERE payment_id=$1 AND kind='clawback'", [paymentId])).rows[0]!.amount);
  if (!Number.isSafeInteger(value)) throw new PaymentDomainError('invalid_clawback_target'); return value;
}
/** Locks the owner and affected customer in one sorted account order, then the
 * actual owner session; a login/erase waiting at either boundary cannot confer
 * stale owner authority. No global scan-budget gate is added to money writers.
 */
export async function lockCurrentOwner(db: DbClient, deps: OwnerLists, ownerId: string, buyerId: string, cookie: string): Promise<void> {
  const accounts = (await db.query<{ id: string; status: string; email: string | null; telegram_user_id: string | null; email_verified: boolean }>(`SELECT id,status,email,telegram_user_id,email_verified_at IS NOT NULL AS email_verified
    FROM account WHERE id=ANY($1::uuid[]) ORDER BY id FOR NO KEY UPDATE`, [[...new Set([ownerId,buyerId])].sort()])).rows;
  const owner = accounts.find(row => row.id === ownerId), buyer = accounts.find(row => row.id === buyerId);
  if (!owner || owner.status !== 'active' || !isOwnerAccount({
    accountId: owner.id, emailVerified: owner.email_verified,
    email: owner.email, telegramUserId: owner.telegram_user_id,
  }, deps)) throw new PaymentDomainError('not_found');
  if (buyer?.status !== 'active') throw new PaymentDomainError('account_erasing');
  const session = (await db.query<{ account_id: string | null }>('SELECT account_id FROM device_session WHERE cookie_token_hash=$1 FOR NO KEY UPDATE', [hashSessionToken(cookie)])).rows[0];
  if (session?.account_id !== ownerId) throw new PaymentDomainError('not_found');
}

export function registerRefundReviewRoutes(app: FastifyInstance, deps: AdminDeps): void {
  app.addHook('onSend', async (request, reply, payload) => {
    if (request.routeOptions.url?.startsWith('/api/v1/admin/refund-reviews')) privatePayment(reply); return payload;
  });
  app.addHook('onRequest', async (request, reply) => {
    if (request.method === 'POST' && request.routeOptions.url?.startsWith('/api/v1/admin/refund-reviews/')) requirePaymentOrigin(request, reply, deps.appOrigin);
  });
  app.get<{ Querystring: Record<string, unknown> }>('/api/v1/admin/refund-reviews', async (request, reply) => {
    if (!await requireOwner(request, { pool: deps.pool, owners: deps })) return reply.code(404).send(fail('not_found', 'Маршрут не найден.'));
    try {
      const query = request.query;
      if (Object.keys(query).some(key => key !== 'limit' && key !== 'cursor')) throw new PaymentDomainError('invalid_query');
      const limit = query.limit === undefined ? 50 : typeof query.limit === 'string' && /^[1-9]\d{0,2}$/.test(query.limit) ? Number(query.limit) : 0;
      if (limit < 1 || limit > 100) throw new PaymentDomainError('invalid_query');
      const cursor = parseCursor(query.cursor);
      const rows = (await deps.pool.query<{
        payment_id: string; created_at: string; gross_minor: number; refunded_minor: number; refund_state: string;
        refund_version: string; fulfillment_state: string; original_accrual_minor: string; current_clawback_minor: string;
        expected_end: string | null; review_reason: string | null; receipt_registration: string;
      }>(`SELECT p.id AS payment_id,${timestamp('p.created_at')} AS created_at,p.gross_minor,p.refund_total_minor AS refunded_minor,
        p.refund_state,p.refund_version,p.fulfillment_state,coalesce(a.amount_minor,0)::text AS original_accrual_minor,
        coalesce(c.amount,0)::text AS current_clawback_minor,${timestamp('s.current_period_end')} AS expected_end,
        p.review_reason,coalesce(p.receipt_registration,'unknown') AS receipt_registration
        FROM payment p LEFT JOIN subscription s ON s.id=p.subscription_id
        LEFT JOIN commission_entry a ON a.payment_id=p.id AND a.kind='accrual'
        LEFT JOIN LATERAL(SELECT -sum(amount_minor::bigint) AS amount FROM commission_entry WHERE payment_id=p.id AND kind='clawback') c ON true
        WHERE p.refund_version IS NOT NULL AND p.refund_version IS DISTINCT FROM p.resolved_refund_version
          AND ($1::timestamptz IS NULL OR (p.created_at,p.id)<($1::timestamptz,$2::uuid))
        ORDER BY p.created_at DESC,p.id DESC LIMIT $3`, [cursor?.at ?? null, cursor?.id ?? null, limit+1])).rows;
      const entries = rows.slice(0,limit).map(row => {
        const original = Number(row.original_accrual_minor), clawback = Number(row.current_clawback_minor);
        if (![original,clawback].every(Number.isSafeInteger)) throw new PaymentDomainError('balance_out_of_range');
        return { ...row, original_accrual_minor: original, current_clawback_minor: clawback };
      });
      const last = entries.at(-1);
      return reply.send(ok({ entries, next_cursor: rows.length > limit && last ? Buffer.from(JSON.stringify({ at: last.created_at, id: last.payment_id })).toString('base64url') : null }));
    } catch (error) { return paymentHttpError(error, reply); }
  });
  app.post<{ Params: { paymentId: string } }>('/api/v1/admin/refund-reviews/:paymentId/resolve', { bodyLimit: 4096 }, async (request, reply) => {
    const owner = await requireOwner(request, { pool: deps.pool, owners: deps });
    if (!owner) return reply.code(404).send(fail('not_found', 'Маршрут не найден.'));
    try {
      try { requireUuid(request.params.paymentId); } catch { throw new PaymentDomainError('not_found'); }
      const resolution = parseResolution(request.body), requestHash = resolutionRequestHash(resolution);
      const hint = (await deps.pool.query<{ account_id: string }>('SELECT account_id FROM payment WHERE id=$1', [request.params.paymentId])).rows[0];
      if (!hint) throw new PaymentDomainError('not_found');
      const outcome = await withTransaction(deps.pool, async db => {
        await lockCurrentOwner(db, deps, owner.accountId, hint.account_id, request.cookies[SESSION_COOKIE_NAME] ?? '');
        await lockPaymentAccount(db, hint.account_id);
        const pointer = (await db.query<{ intent_id: string | null }>('SELECT intent_id FROM payment WHERE id=$1 AND account_id=$2', [request.params.paymentId, hint.account_id])).rows[0];
        if (!pointer?.intent_id) throw new PaymentDomainError('payment_reconciliation_required');
        const intent = await lockOwnedPaymentIntent(db, hint.account_id, pointer.intent_id);
        const payment = (await db.query<MoneyPayment>('SELECT * FROM payment WHERE id=$1 AND account_id=$2 FOR UPDATE', [request.params.paymentId, hint.account_id])).rows[0];
        if (!payment || payment.intent_id !== intent.id) throw new PaymentDomainError('not_found');
        await lockAffectedPartners(db, hint.account_id, payment.id);
        const prior = (await db.query<{ id: string; canonical_request_hash: string; target_clawback_minor: number }>('SELECT id,canonical_request_hash,target_clawback_minor FROM refund_resolution WHERE payment_id=$1 AND idempotency_key=$2', [payment.id,resolution.idempotencyKey])).rows[0];
        if (prior) {
          if (prior.canonical_request_hash !== requestHash) throw new PaymentDomainError('idempotency_conflict');
          return { created: false, resolution_id: prior.id, target_clawback_minor: prior.target_clawback_minor };
        }
        if (!payment.refund_version || payment.refund_version !== resolution.expectedRefundVersion) throw new PaymentDomainError('stale_review');
        const intentIdentity = identityFromRow(intent), paymentIdentity = identityFromRow(payment);
        if (intent.snapshot_version !== 1 || intent.snapshot_scrubbed_at !== null || !intentIdentity || !paymentIdentity
          || !samePaymentIdentity(intentIdentity,paymentIdentity) || intent.provider_payment_id !== payment.provider_payment_id
          || (payment.fee_minor === null) !== (payment.net_minor === null)
          || payment.fee_minor !== null && payment.net_minor !== payment.gross_minor-payment.fee_minor
          || payment.gross_minor !== intent.price_minor || payment.fulfillment_state === 'blocked'
          || !payment.environment || payment.refund_state === 'none' || payment.refund_state === null) throw new PaymentDomainError('payment_reconciliation_required');
        const subscription = payment.subscription_id ? (await db.query<{ id: string; start: string; end: string }>(`SELECT id,
          ${timestamp('current_period_start')} AS start,${timestamp('current_period_end')} AS end FROM subscription WHERE id=$1 AND account_id=$2 FOR UPDATE`, [payment.subscription_id,hint.account_id])).rows[0] : undefined;
        // Preserve is also optimistic: do not record a decision against an end
        // changed by a later funded purchase while the owner was reading.
        const expected = (await db.query<{ same: boolean }>('SELECT $1::timestamptz IS NOT DISTINCT FROM $2::timestamptz AS same', [subscription?.end ?? null,resolution.expectedEnd])).rows[0]!.same;
        if (!expected) throw new PaymentDomainError('stale_review');
        if (resolution.entitlementAction === 'set_end') {
          const funded = Number((await db.query<{ n: string }>("SELECT count(*)::text AS n FROM payment WHERE subscription_id=$1 AND fulfillment_state='granted'", [payment.subscription_id])).rows[0]!.n);
          requireSafeEntitlementEnd({ fulfillmentState: payment.fulfillment_state, fundedPaymentCount: funded,
            linkedSubscription: Boolean(subscription), periodStart: subscription?.start ?? '', currentEnd: subscription?.end ?? '',
            expectedEnd: resolution.expectedEnd!, newEnd: resolution.newEnd! });
        }
        let original = await accrual(db,payment.id), candidate = original?.amount_minor ?? 0;
        if (payment.fulfillment_state === 'unfulfilled' && payment.refund_state === 'partial' && resolution.entitlementAction === 'preserve') {
          const fixed = (await db.query<{ decision: string; partner_id: string | null }>('SELECT decision,partner_id FROM partner_first_paid_attribution WHERE account_id=$1',[hint.account_id])).rows[0];
          if (!fixed) throw new PaymentDomainError('payment_reconciliation_required');
          if (fixed.decision === 'fixed' && fixed.partner_id && payment.net_minor !== null && payment.net_minor > 0) {
            const partner = (await db.query<{ commission_rate_bp: number; account_id: string | null }>('SELECT commission_rate_bp,account_id FROM partner WHERE id=$1',[fixed.partner_id])).rows[0];
            if (partner && partner.account_id !== hint.account_id) candidate = Math.max(0,accrualAmountMinor(payment.net_minor,partner.commission_rate_bp));
          }
        }
        const already = await previousClawback(db,payment.id), delta = clawbackDelta(candidate,already,resolution.targetClawbackMinor);
        if (payment.fulfillment_state === 'unfulfilled' && payment.refund_state === 'partial' && resolution.entitlementAction === 'preserve') {
          await fulfillPayment(db,intent,payment,deps.holdDays,true);
          original = await accrual(db,payment.id);
          if ((original?.amount_minor ?? 0) !== candidate) throw new PaymentDomainError('stale_review');
        }
        if (resolution.entitlementAction === 'set_end') await db.query('UPDATE subscription SET current_period_end=$2::timestamptz WHERE id=$1',[payment.subscription_id,resolution.newEnd]);
        const record = (await db.query<{ id: string }>(`INSERT INTO refund_resolution(payment_id,refund_version,idempotency_key,canonical_request_hash,
          original_accrual_id,original_accrual_minor,previous_target_minor,target_clawback_minor,entitlement_action,expected_end,new_end,actor_account_id,evidence_ref)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`, [payment.id,payment.refund_version,resolution.idempotencyKey,
          requestHash,original?.id ?? null,candidate,already,resolution.targetClawbackMinor,resolution.entitlementAction,
          resolution.expectedEnd,resolution.newEnd,owner.accountId,resolution.evidenceRef])).rows[0]!;
        if (delta !== 0) {
          if (!original) throw new PaymentDomainError('invalid_clawback_target');
          await db.query(`INSERT INTO commission_entry(partner_id,payment_id,kind,amount_minor,available_at,resolution_id)
            VALUES($1,$2,'clawback',$3,clock_timestamp(),$4)`,[original.partner_id,payment.id,delta,record.id]);
        }
        await db.query(`UPDATE payment SET resolved_refund_version=$2,needs_review=(fee_minor IS NULL OR fulfillment_state='blocked'),
          review_reason=CASE WHEN fee_minor IS NULL THEN 'fee_missing' WHEN fulfillment_state='blocked' THEN review_reason ELSE NULL END
          WHERE id=$1 AND refund_version=$2`,[payment.id,payment.refund_version]);
        return { created: true, resolution_id: record.id, target_clawback_minor: resolution.targetClawbackMinor };
      });
      const { created,...data } = outcome;
      return reply.code(created ? 201 : 200).send(ok(data));
    } catch (error) { return paymentHttpError(error, reply); }
  });
}
