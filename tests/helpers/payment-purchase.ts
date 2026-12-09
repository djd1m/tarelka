import { randomUUID } from 'node:crypto';
import { createOrReusePaymentIntent, type DbPool } from '@n4/db';
import type { FakePaymentProvider } from '../../apps/api/src/payments/fake.js';
import { serializePaymentPurchase } from '../../apps/api/src/payments/purchase.js';

/** A newly created known purchase, deliberately NOT applied: webhook races exercise
 * their first monetary write. Historical NULL-provenance rows stay historical. */
export async function seedKnownPaymentPurchase(pool: DbPool, payments: FakePaymentProvider, accountId: string,
  priceMinor = 100000, remoteAmountMinor = priceMinor) {
  const id = randomUUID(), purchase = serializePaymentPurchase({ orderId: id, amountMinor: priceMinor,
    periodDays: 30, description: 'Synthetic fixture', appOrigin: 'https://tarelka.test',
    receiptEmail: 'fixture@example.test', profile: payments.receiptProfile });
  await createOrReusePaymentIntent(pool, { id, accountId, idempotencyKey: randomUUID(), priceMinor,
    identity: payments.identity, purchase });
  const remote = await payments.createPayment({ orderId: id, amountMinor: remoteAmountMinor,
    returnUrl: purchase.returnUrl, description: purchase.description });
  return { id, remote };
}
