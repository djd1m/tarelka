import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createOrReusePaymentIntent, finishPaymentDispatch, lockPaymentAccount,
  normalizeBillingEmail, PaymentDomainError, queuePaymentDispatch, requireIdempotencyKey, withTransaction,
  type DbPool, type DispatchClaim, type CheckoutResult } from '@n4/db';
import { fail, ok, type Logger } from '@n4/shared';
import { requireSession } from './scans.js';
import type { PaymentProvider, RemotePayment } from '../payments/provider.js';
import { serializePaymentPurchase } from '../payments/purchase.js';
import { requireReadyPayments } from '../billing/ready.js';
import { applyVerifiedPayment, remoteReceipt } from '../billing/application.js';
import { ownedPaymentStatus } from '../billing/status.js';
import { closedBody, paymentHttpError, privatePayment, requirePaymentOrigin } from '../billing/http.js';

export interface SubscriptionRoutesDeps {
  readonly pool: DbPool; readonly payments: PaymentProvider; readonly priceMinor: number;
  readonly periodDays: number; readonly holdDays: number; readonly appOrigin: string; readonly logger: Logger;
}
function safeRedirect(raw: string | null): string | null {
  if (!raw || raw.length > 2048) return null;
  try { const url = new URL(raw); return url.protocol === 'https:' && !url.username && !url.password ? url.href : null; } catch { return null; }
}
export function registerSubscriptionRoutes(app: FastifyInstance, deps: SubscriptionRoutesDeps): void {
  app.addHook('onSend', async (request, reply, payload) => {
    if (request.routeOptions.url?.startsWith('/api/v1/subscription')) privatePayment(reply);
    return payload;
  });
  app.addHook('onRequest', async (request, reply) => {
    if (request.method === 'POST' && request.routeOptions.url?.startsWith('/api/v1/subscription/')) requirePaymentOrigin(request, reply, deps.appOrigin);
  });
  app.post('/api/v1/subscription/checkout', { bodyLimit: 4096 }, async (request, reply) => {
    let claim: DispatchClaim | undefined;
    try {
      const session = await requireSession(request, deps.pool);
      if (!session?.accountId) return reply.code(401).send(fail('account_required', 'Для оплаты войдите в аккаунт.'));
      if (session.accountStatus !== 'active') throw new PaymentDomainError('account_erasing');
      const body = closedBody(request.body, ['idempotency_key', 'receipt_email']);
      if (typeof body.idempotency_key !== 'string') throw new PaymentDomainError('invalid_idempotency_key');
      requireIdempotencyKey(body.idempotency_key);
      const email = normalizeBillingEmail(body.receipt_email), payments = requireReadyPayments(deps.payments), id = randomUUID();
      const purchase = serializePaymentPurchase({ orderId: id, amountMinor: deps.priceMinor, periodDays: deps.periodDays,
        description: `Подписка «Тарелка» Pro на ${deps.periodDays} дней`, appOrigin: deps.appOrigin, receiptEmail: email, profile: payments.receiptProfile });
      const { intent } = await createOrReusePaymentIntent(deps.pool, { id, accountId: session.accountId,
        idempotencyKey: body.idempotency_key, priceMinor: deps.priceMinor, identity: payments.identity, purchase });
      let remote: RemotePayment;
      if (intent.providerPaymentId !== null) remote = await payments.getPayment(intent.providerPaymentId);
      else {
        claim = await queuePaymentDispatch(deps.pool, { accountId: session.accountId, intentId: intent.id, identity: payments.identity });
        const token = await payments.prepareDispatch(deps.pool, claim);
        remote = await payments.createAdmittedPayment(token);
      }
      if (remote.orderId !== intent.id) throw new PaymentDomainError('payment_identity_conflict');
      await applyVerifiedPayment({ pool: deps.pool, identity: payments.identity, holdDays: deps.holdDays }, remote);
      if (claim) await finishPaymentDispatch(deps.pool, claim, remote.status === 'canceled' ? 'canceled' : 'succeeded').catch(() => undefined);
      const status = await ownedPaymentStatus(deps.pool, session.accountId, intent.id, payments.mode);
      const fields = { intent_id: status.intent_id, mode: status.mode, fulfillment_state: status.fulfillment_state,
        refund_state: status.refund_state, receipt_registration: status.receipt_registration, current_period_end: status.current_period_end };
      const redirect = safeRedirect(remote.confirmationUrl);
      const result: CheckoutResult = status.payment_state === 'pending' && redirect !== null
        ? { ...fields, payment_state: 'pending', redirect_url: redirect, receipt_registration: remoteReceipt(remote.receiptRegistration) }
        : { ...fields, payment_state: status.payment_state === 'pending' || status.payment_state === 'created' ? 'unconfirmed' : status.payment_state, redirect_url: null };
      return reply.code(result.payment_state === 'pending' ? 201 : 200).send(ok(result));
    } catch (error) {
      if (claim) await finishPaymentDispatch(deps.pool, claim, 'unknown').catch(() => undefined);
      return paymentHttpError(error, reply);
    }
  });
  app.get<{ Params: { id: string } }>('/api/v1/subscription/intents/:id', async (request, reply) => {
    try {
      const session = await requireSession(request, deps.pool);
      if (!session?.accountId) return reply.code(401).send(fail('account_required', 'Войдите в аккаунт.'));
      return reply.send(ok(await ownedPaymentStatus(deps.pool, session.accountId, request.params.id, requireReadyPayments(deps.payments).mode)));
    } catch (error) { return paymentHttpError(error, reply); }
  });
  app.get('/api/v1/subscription', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const session = await requireSession(request, deps.pool), payments = requireReadyPayments(deps.payments);
      if (!session) return reply.code(401).send(fail('unauthenticated', 'Сессия отсутствует.'));
      const row = session.accountId ? (await deps.pool.query<{ status: string; current_period_end: Date; price_minor: number; canceled_at: Date | null; paid_access: boolean; ended: boolean }>(`SELECT status::text,current_period_end,price_minor,canceled_at,
        status IN ('active','canceled') AND current_period_end>clock_timestamp() AS paid_access,current_period_end<=clock_timestamp() AS ended
        FROM subscription WHERE account_id=$1 ORDER BY current_period_end DESC,id DESC LIMIT 1`, [session.accountId])).rows[0] : undefined;
      return reply.send(ok({ status: row?.ended ? 'expired' : row?.status ?? 'none',
        current_period_end: row?.current_period_end.toISOString() ?? null, price_minor: deps.priceMinor,
        canceled_at: row?.canceled_at?.toISOString() ?? null, mode: payments.mode,
        paid_access: session.accountStatus === 'active' && row?.paid_access === true, manual_renewal: true }));
    } catch (error) { return paymentHttpError(error, reply); }
  });
  app.post('/api/v1/subscription/cancel', { bodyLimit: 4096 }, async (request, reply) => {
    try {
      const session = await requireSession(request, deps.pool);
      if (!session?.accountId) throw new PaymentDomainError('not_found');
      const row = await withTransaction(deps.pool, async db => {
        const account = await lockPaymentAccount(db, session.accountId!);
        if (account.status !== 'active') throw new PaymentDomainError('account_erasing');
        return (await db.query<{ id: string; status: string; current_period_end: Date; canceled_at: Date }>(`UPDATE subscription
          SET status='canceled',canceled_at=clock_timestamp() WHERE account_id=$1 AND status IN ('active','past_due')
          RETURNING id,status::text,current_period_end,canceled_at`, [session.accountId])).rows[0];
      });
      if (!row) throw new PaymentDomainError('not_found');
      return reply.send(ok({ status: row.status, current_period_end: row.current_period_end.toISOString(), canceled_at: row.canceled_at.toISOString(), manual_renewal: true }));
    } catch (error) { return paymentHttpError(error, reply); }
  });
}
