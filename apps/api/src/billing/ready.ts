import { requireIdentity } from '@n4/db';
import { PaymentDomainError } from '@n4/db';
import type { PaymentProvider, ReadyPaymentProvider } from '../payments/provider.js';

/** Old mocks/ports without proven identity cannot acquire a financial identity. */
export function requireReadyPayments(provider: PaymentProvider): ReadyPaymentProvider {
  const ready = provider as Partial<ReadyPaymentProvider>;
  if (!ready.identity || !ready.receiptProfile || !['fake', 'test', 'live'].includes(ready.mode ?? '')
    || typeof ready.prepareDispatch !== 'function' || typeof ready.createAdmittedPayment !== 'function'
    || typeof ready.getRefund !== 'function') throw new PaymentDomainError('fiscal_configuration_unavailable');
  requireIdentity(ready.identity);
  if (ready.identity.provider !== provider.name || ready.mode !== ready.identity.environment) throw new PaymentDomainError('payment_identity_conflict');
  return provider as ReadyPaymentProvider;
}
