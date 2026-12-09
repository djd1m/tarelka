// A provider callback is a signal to re-fetch authoritative facts. No network
// takes place inside the application transaction; all evidence commits together.
import type { FastifyInstance } from 'fastify';
import type { DbPool } from '@n4/db';
import { PaymentDomainError } from '@n4/db';
import { fail, ok, type Logger } from '@n4/shared';
import { PaymentProviderUnavailable, PaymentVerificationError, type PaymentProvider } from '../payments/provider.js';
import { clientAddressFrom } from '../session/ip-prefix.js';
import { deliverNotification, type TelegramSender } from '../notifications/notify.js';
import { applyVerifiedPayment } from '../billing/application.js';
import { requireReadyPayments } from '../billing/ready.js';
import { privatePayment } from '../billing/http.js';

export interface PaymentsWebhookDeps {
  readonly pool: DbPool; readonly payments: PaymentProvider; readonly priceMinor: number;
  readonly holdDays: number; readonly periodDays: number; readonly logger: Logger;
  readonly notificationSender?: TelegramSender;
}
export function registerPaymentsWebhookRoute(app: FastifyInstance, deps: PaymentsWebhookDeps): void {
  void app.register(async scope => {
    scope.addHook('onSend',async (_request,reply,payload)=>{privatePayment(reply);return payload;});
    scope.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: 65536 }, (_request, body, done) => done(null, body));
    scope.post<{ Params: { provider: string } }>('/api/v1/webhooks/payments/:provider', { bodyLimit: 65536 }, async (request, reply) => {
      privatePayment(reply);
      if (request.params.provider !== deps.payments.name) return reply.code(404).send(fail('not_found', 'Маршрут не найден.'));
      if (!Buffer.isBuffer(request.body) || request.body.byteLength === 0) return reply.code(400).send(fail('empty_body', 'Тело уведомления пусто.'));
      try {
        const payments = requireReadyPayments(deps.payments);
        const verified = await payments.verifyNotification({ rawBody: request.body,
          headers: request.headers as Record<string, string | undefined>,
          sourceIp: clientAddressFrom(request.headers['x-forwarded-for'], request.ip) });
        if (verified.kind === 'ignored') return reply.send(ok({ applied: false, reason: 'ignored_event' }));
        if (verified.payment.status !== 'succeeded' || !verified.payment.paid) throw new PaymentVerificationError('callback_original_not_paid');
        const outcome = await applyVerifiedPayment({ pool: deps.pool, identity: payments.identity, holdDays: deps.holdDays },
          verified.payment, verified.kind === 'refund_succeeded' ? verified.refund : undefined);
        if (outcome.notificationId) await deliverNotification(deps.pool, { sender: deps.notificationSender ?? null, logger: deps.logger }, outcome.notificationId);
        return reply.send(ok({applied:outcome.applied,reason:outcome.reason}));
      } catch (error) {
        if (error instanceof PaymentVerificationError || error instanceof PaymentDomainError && ['refund_over_total','refund_verification_conflict','payment_identity_conflict','invalid_refund'].includes(error.code)) {
          deps.logger.warn('payments_webhook_rejected', { reason: 'verification_failed' });
          return reply.code(400).send(fail('verification_failed', 'Уведомление не прошло проверку.'));
        }
        if (error instanceof PaymentDomainError && error.code === 'payment_reconciliation_required') return reply.send(ok({ applied: false, reason: 'needs_review' }));
        deps.logger.warn('payments_webhook_failed', { reason: error instanceof PaymentProviderUnavailable ? 'provider_unavailable' : 'dependency_unavailable' });
        return reply.code(503).send(fail('dependency_unavailable', 'Не удалось подтвердить или сохранить платёж.'));
      }
    });
  });
}
