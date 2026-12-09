import { performance } from 'node:perf_hooks';
import { admitPaymentDispatch, samePaymentIdentity, type CommittedDispatchAdmission, type DbPool,
  type DispatchClaim, type DispatchDeadline, type PaymentIdentity } from '@n4/db';
import { PaymentVerificationError, PaymentProviderUnavailable } from './provider.js';

declare const opaqueDispatch: unique symbol;
/** A process-local capability. JSON/structuredClone/cached rows cannot recreate it. */
export interface PaymentDispatchToken { readonly [opaqueDispatch]: true }
class LocalDispatchToken implements PaymentDispatchToken {
  declare readonly [opaqueDispatch]: true;
  toJSON(): never { throw new PaymentVerificationError('dispatch_token_not_serializable'); }
}

export function remainingPaymentBudget(deadline: DispatchDeadline): number {
  const now = performance.now();
  if (!Number.isFinite(deadline.startedAtMonotonicMs) || !Number.isFinite(deadline.deadlineMonotonicMs)
    || deadline.startedAtMonotonicMs > now || deadline.deadlineMonotonicMs <= deadline.startedAtMonotonicMs
    || deadline.deadlineMonotonicMs - deadline.startedAtMonotonicMs > 5000) throw new PaymentVerificationError('dispatch_budget_invalid');
  const remaining = Math.floor(deadline.deadlineMonotonicMs - now);
  if (remaining < 1) throw new PaymentProviderUnavailable('dispatch_budget_expired');
  return remaining;
}

/** The only minting path invokes the actual NEW database admission transaction. */
export function createPaymentDispatchGate(identity: PaymentIdentity, budgetMs = 5000): {
  prepare(pool: DbPool, claim: DispatchClaim): Promise<PaymentDispatchToken>;
  consume(token: PaymentDispatchToken): CommittedDispatchAdmission;
} {
  if (!Number.isInteger(budgetMs) || budgetMs < 1 || budgetMs > 5000) throw new PaymentVerificationError('dispatch_budget_invalid');
  const issued = new WeakMap<object, CommittedDispatchAdmission>();
  const timers = new WeakMap<object, ReturnType<typeof setTimeout>>();
  const expired = new WeakSet<object>();
  return {
    async prepare(pool, claim) {
      const start = performance.now();
      // Round inward: floating point arithmetic can make the exact5000ms
      // limit appear slightly larger and reject a valid admission.
      const deadline = Object.freeze({ startedAtMonotonicMs: start, deadlineMonotonicMs: Math.floor(start + budgetMs) });
      const admitted = await admitPaymentDispatch(pool, { claim, identity, deadline });
      remainingPaymentBudget(deadline);
      if (!samePaymentIdentity(admitted.identity, identity) || admitted.deadline !== deadline
        && (admitted.deadline.startedAtMonotonicMs !== deadline.startedAtMonotonicMs
          || admitted.deadline.deadlineMonotonicMs !== deadline.deadlineMonotonicMs)) {
        throw new PaymentVerificationError('dispatch_admission_invalid');
      }
      const token: PaymentDispatchToken = Object.freeze(new LocalDispatchToken());
      issued.set(token, { ...admitted, deadline, providerRequestBytes: Uint8Array.from(admitted.providerRequestBytes) });
      const timer = setTimeout(() => { issued.delete(token); timers.delete(token); expired.add(token); }, remainingPaymentBudget(deadline));
      timer.unref(); timers.set(token, timer);
      return token;
    },
    consume(token) {
      if (token !== null && typeof token === 'object' && expired.has(token)) {
        expired.delete(token); throw new PaymentProviderUnavailable('dispatch_budget_expired');
      }
      const material = token !== null && typeof token === 'object' ? issued.get(token) : undefined;
      if (material === undefined) throw new PaymentVerificationError('dispatch_token_invalid_or_consumed');
      issued.delete(token); // Consume BEFORE validation/await/transport, including failed attempts.
      const timer = timers.get(token); if (timer !== undefined) clearTimeout(timer);
      timers.delete(token);
      remainingPaymentBudget(material.deadline);
      return material;
    },
  };
}
