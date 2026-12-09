import { performance } from 'node:perf_hooks';
import type { DispatchDeadline, PaymentIdentity } from '@n4/db';
import { createPaymentDispatchGate, remainingPaymentBudget, type PaymentDispatchToken } from './dispatch.js';
import { PaymentProviderUnavailable, PaymentVerificationError } from './provider.js';
import { validateFrozenPaymentRequest } from './purchase.js';

export const MAX_PAYMENT_RESPONSE_BYTES = 65536;
const API_ORIGIN = 'https://api.yookassa.ru/v3';

/** Fixed origin; one monotonic budget covers invocation, headers and ALL body reads. */
async function performPaymentJson(input: {
  readonly path: string; readonly authorization: string; readonly fetchImpl: typeof fetch;
  readonly bytes?: Uint8Array; readonly idempotenceKey?: string; readonly deadline?: DispatchDeadline;
}): Promise<Record<string, unknown>> {
  if (!/^\/(?:payments|refunds)(?:\/[0-9a-f-]{36})?$/.test(input.path)
    || input.bytes !== undefined && input.path !== '/payments') throw new PaymentProviderUnavailable('request_path_invalid');
  const start = performance.now();
  const deadline = input.deadline ?? { startedAtMonotonicMs: start, deadlineMonotonicMs: Math.floor(start + 5000) };
  const controller = new AbortController();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let body: ReadableStream<Uint8Array> | null | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = (): void => {
    controller.abort();
    if (reader) void reader.cancel().catch(() => undefined);
    else if (body) void body.cancel().catch(() => undefined);
  };
  const expired = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => { cancel(); reject(new PaymentProviderUnavailable('request_deadline')); }, remainingPaymentBudget(deadline));
  });
  try {
    const run = async (): Promise<Record<string, unknown>> => {
      remainingPaymentBudget(deadline);
      const headers: Record<string, string> = { accept: 'application/json', authorization: input.authorization };
      if (input.bytes !== undefined) headers['content-type'] = 'application/json';
      if (input.idempotenceKey !== undefined) headers['idempotence-key'] = input.idempotenceKey;
      const response = await input.fetchImpl(`${API_ORIGIN}${input.path}`, {
        method: input.bytes === undefined ? 'GET' : 'POST', headers, redirect: 'error', signal: controller.signal,
        ...(input.bytes === undefined ? {} : { body: Buffer.from(input.bytes) }),
      });
      body = response.body;
      remainingPaymentBudget(deadline);
      if (response.redirected || !response.ok || response.status < 200 || response.status > 299) throw new PaymentProviderUnavailable('provider_http_unavailable');
      if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) throw new PaymentProviderUnavailable('provider_not_json');
      const declared = response.headers.get('content-length');
      if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > MAX_PAYMENT_RESPONSE_BYTES)) throw new PaymentProviderUnavailable('provider_body_limit');
      if (!response.body) throw new PaymentProviderUnavailable('provider_empty_body');
      reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        remainingPaymentBudget(deadline);
        const chunk = await reader.read();
        remainingPaymentBudget(deadline);
        if (chunk.done) break;
        if (!(chunk.value instanceof Uint8Array)) throw new PaymentProviderUnavailable('provider_body_invalid');
        if (chunk.value.byteLength > MAX_PAYMENT_RESPONSE_BYTES - total) throw new PaymentProviderUnavailable('provider_body_limit');
        total += chunk.value.byteLength; chunks.push(Uint8Array.from(chunk.value));
      }
      const bytes = new Uint8Array(total);
      let at = 0;
      for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.byteLength; }
      const raw: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      remainingPaymentBudget(deadline);
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new PaymentProviderUnavailable('provider_not_object');
      return raw as Record<string, unknown>;
    };
    return await Promise.race([run().catch(error => { cancel(); throw error; }), expired]);
  } catch (error) {
    cancel();
    if (error instanceof PaymentProviderUnavailable) throw error;
    throw new PaymentProviderUnavailable('provider_network_or_body_invalid');
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    try { reader?.releaseLock(); } catch { /* an aborted pending read may still own the lock */ }
  }
}

/** Public read port deliberately cannot forward bytes or authorize a POST. */
export function requestPaymentJson(input: {
  readonly path: string; readonly authorization: string; readonly fetchImpl: typeof fetch; readonly deadline?: DispatchDeadline;
}): Promise<Record<string, unknown>> {
  return performPaymentJson({ path: input.path, authorization: input.authorization, fetchImpl: input.fetchImpl, deadline: input.deadline });
}

/** Only this closure can reach the private POST transport, by consuming a newly
 * admitted capability. There is no exported raw-body POST helper or token mint.
 */
export function createAdmittedPaymentTransport(input: {
  readonly identity: PaymentIdentity; readonly authorization: string; readonly fetchImpl: typeof fetch; readonly budgetMs?: number;
}) {
  if (input.identity.provider !== 'yookassa') throw new PaymentVerificationError('payment_identity_conflict');
  const gate = createPaymentDispatchGate(input.identity, input.budgetMs);
  return {
    prepareDispatch: gate.prepare,
    async create(token: PaymentDispatchToken) {
      const admission = gate.consume(token);
      const expected = validateFrozenPaymentRequest(admission.providerRequestBytes, admission.claim.intentId);
      const raw = await performPaymentJson({ path: '/payments', authorization: input.authorization, fetchImpl: input.fetchImpl,
        bytes: admission.providerRequestBytes, idempotenceKey: admission.claim.intentId, deadline: admission.deadline });
      return { raw, expected };
    },
  };
}
