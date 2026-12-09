import type { FastifyReply, FastifyRequest } from 'fastify';
import { PaymentDomainError } from '@n4/db';
import { fail } from '@n4/shared';
import { PaymentProviderUnavailable, PaymentVerificationError } from '../payments/provider.js';

export function privatePayment(reply: FastifyReply): void {
  reply.header('Cache-Control', 'private, no-store'); reply.header('Referrer-Policy', 'no-referrer');
}
export function requirePaymentOrigin(request: FastifyRequest, reply: FastifyReply, origin: string): boolean {
  const site = request.headers['sec-fetch-site'];
  if (request.headers.origin !== origin || site !== undefined && site !== 'same-origin' && site !== 'none') {
    void reply.code(403).send(fail('origin_forbidden', 'Откройте оплату в приложении.')); return false;
  }
  return true;
}
export function closedBody(value: unknown, fields: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).length !== fields.length || Object.keys(value).some(key => !fields.includes(key))) throw new PaymentDomainError('invalid_body');
  return value as Record<string, unknown>;
}
export function paymentHttpError(error: unknown, reply: FastifyReply): FastifyReply {
  if (error instanceof PaymentDomainError) {
    const invalid = /^(invalid_|duplicate_refund_identity)/.test(error.code);
    const status = error.code === 'not_found' ? 404 : invalid ? 422 : error.code === 'fiscal_configuration_unavailable' ? 503 : 409;
    return reply.code(status).send(fail(error.code, invalid ? 'Проверьте введённые данные.' : 'Обновите состояние платежа и повторите действие.'));
  }
  if (error instanceof PaymentProviderUnavailable || error instanceof PaymentVerificationError) return reply.code(503).send(fail('payment_provider_unavailable', 'Не удалось подтвердить состояние платежа. Повторите проверку с тем же ключом.'));
  return reply.code(503).send(fail('dependency_unavailable', 'Платёжные данные временно недоступны.'));
}
