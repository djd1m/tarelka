import { withTransaction, type DbClient, type DbPool } from '../../pool.js';
import { hasControlCharacters, checkoutRequestFingerprint, requireIdempotencyKey, requireIdentity, requireMinor, requireUuid, samePaymentIdentity, validateFrozenPurchase } from './domain.js';
import { PaymentDomainError, type CreatePaymentIntentInput, type PaymentIdentity, type PaymentIntentReference } from './types.js';

export interface IntentRow {
  id: string; account_id: string; status: 'created' | 'succeeded' | 'failed'; price_minor: number;
  provider: string | null; environment: string | null; merchant_id: string | null; provider_payment_id: string | null;
  period_days: number | null; failure_reason: string | null; snapshot_version: number | null;
  snapshot_scrubbed_at: Date | null; request_fingerprint: string | null; provider_request_bytes: Buffer | null;
  provider_request_version: number | null; created_at: Date; first_dispatch_at: Date | null; next_attempt_generation: string;
}
export function identityFromRow(row: { provider: string | null; environment: string | null; merchant_id: string | null }): PaymentIdentity | null {
  if (row.provider === null || row.environment === null) return null;
  if (row.provider === 'fake' && row.environment === 'fake' && row.merchant_id === null) return { provider: 'fake', environment: 'fake', merchantId: null };
  if (row.provider === 'yookassa' && (row.environment === 'test' || row.environment === 'live') && row.merchant_id !== null) {
    const identity: PaymentIdentity = { provider: 'yookassa', environment: row.environment, merchantId: row.merchant_id };
    requireIdentity(identity); return identity;
  }
  throw new PaymentDomainError('payment_identity_conflict');
}
function reference(row: IntentRow): PaymentIntentReference {
  return { id: row.id, accountId: row.account_id, status: row.status, identity: identityFromRow(row), providerPaymentId: row.provider_payment_id,
    priceMinor: row.price_minor, periodDays: row.period_days, failureReason: row.failure_reason, scrubbed: row.snapshot_scrubbed_at !== null };
}
export async function lockPaymentAccount(client: DbClient, accountId: string): Promise<{ status: string; epoch: string }> {
  const row = (await client.query<{ status: string; epoch: string }>(
    'SELECT status,payment_dispatch_epoch::text AS epoch FROM account WHERE id=$1 FOR NO KEY UPDATE', [accountId])).rows[0];
  if (row === undefined) throw new PaymentDomainError('not_found');
  return row;
}
export async function lockOwnedPaymentIntent(client: DbClient, accountId: string, intentId: string): Promise<IntentRow> {
  const row = (await client.query<IntentRow>('SELECT * FROM payment_intent WHERE id=$1 AND account_id=$2 FOR UPDATE', [intentId, accountId])).rows[0];
  if (row === undefined) throw new PaymentDomainError('not_found');
  return row;
}
export async function createOrReusePaymentIntent(pool: DbPool, input: CreatePaymentIntentInput): Promise<{ kind: 'created' | 'reused'; intent: PaymentIntentReference }> {
  requireUuid(input.id); requireUuid(input.accountId); requireIdempotencyKey(input.idempotencyKey);
  requireIdentity(input.identity);
  const fingerprint = checkoutRequestFingerprint(input.purchase.receipt.email);
  return withTransaction(pool, async client => {
    const account = await lockPaymentAccount(client, input.accountId);
    if (account.status !== 'active') throw new PaymentDomainError('account_erasing');
    const existing = (await client.query<IntentRow>('SELECT * FROM payment_intent WHERE account_id=$1 AND idempotency_key=$2 FOR UPDATE', [input.accountId, input.idempotencyKey])).rows[0];
    if (existing !== undefined) {
      if (existing.snapshot_version === null || existing.request_fingerprint === null) throw new PaymentDomainError('payment_reconciliation_required');
      if (existing.request_fingerprint !== fingerprint) throw new PaymentDomainError('idempotency_conflict');
      const identity = identityFromRow(existing);
      if (identity === null || !samePaymentIdentity(identity, input.identity)) throw new PaymentDomainError('payment_identity_conflict');
      return { kind: 'reused', intent: reference(existing) };
    }
    // Current offer/profile/serializer are irrelevant to a same-key replay. Only a
    // new purchase validates/freezes them; its billing request was checked above.
    requireMinor(input.priceMinor, true); validateFrozenPurchase(input.purchase);
    const returnUrl = new URL(input.purchase.returnUrl);
    if (returnUrl.pathname !== '/pro/return' || returnUrl.searchParams.size !== 1 || returnUrl.searchParams.get('intent') !== input.id) throw new PaymentDomainError('invalid_return_url');
    const subscribed = await client.query(`SELECT 1 FROM subscription WHERE account_id=$1 AND status IN ('active','canceled') AND current_period_end>clock_timestamp() LIMIT 1`, [input.accountId]);
    if (subscribed.rowCount !== 0) throw new PaymentDomainError('already_subscribed');
    const open = (await client.query<IntentRow>(`SELECT * FROM payment_intent WHERE account_id=$1 AND status='created' ORDER BY created_at,id LIMIT 1`, [input.accountId])).rows[0];
    if (open !== undefined) throw new PaymentDomainError(open.snapshot_version === null ? 'payment_reconciliation_required' : 'intent_pending');
    const row = (await client.query<IntentRow>(`INSERT INTO payment_intent
      (id,account_id,idempotency_key,price_minor,snapshot_version,provider,environment,merchant_id,period_days,description,
       receipt_snapshot,return_url,provider_request_version,provider_request_bytes,request_fingerprint)
      VALUES($1,$2,$3,$4,1,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$14) RETURNING *`,
    [input.id, input.accountId, input.idempotencyKey, input.priceMinor, input.identity.provider, input.identity.environment, input.identity.merchantId,
      input.purchase.periodDays, input.purchase.description, JSON.stringify(input.purchase.receipt), input.purchase.returnUrl, input.purchase.providerRequestVersion,
      Buffer.from(input.purchase.providerRequestBytes), fingerprint])).rows[0];
    if (row === undefined) throw new Error('payment intent insert returned no row');
    return { kind: 'created', intent: reference(row) };
  });
}
/** Caller owns a TX, account then intent locks. This bind never writes receipt data. */
export async function bindPaymentProviderId(client: DbClient, input: { accountId: string; intentId: string; identity: PaymentIdentity; providerPaymentId: string }): Promise<'bound' | 'same'> {
  requireIdentity(input.identity);
  if (!input.providerPaymentId || Buffer.byteLength(input.providerPaymentId) > 128 || hasControlCharacters(input.providerPaymentId)) throw new PaymentDomainError('invalid_provider_payment_id');
  await lockPaymentAccount(client, input.accountId);
  const intent = await lockOwnedPaymentIntent(client, input.accountId, input.intentId);
  const identity = identityFromRow(intent);
  if (identity === null || !samePaymentIdentity(identity, input.identity)) throw new PaymentDomainError('payment_identity_conflict');
  if (intent.provider_payment_id !== null) {
    if (intent.provider_payment_id !== input.providerPaymentId) throw new PaymentDomainError('provider_payment_conflict');
    return 'same';
  }
  await client.query('UPDATE payment_intent SET provider_payment_id=$2 WHERE id=$1 AND provider_payment_id IS NULL', [input.intentId, input.providerPaymentId]);
  return 'bound';
}
/** Integration owner calls in erase_all TX after budget lock and account lock.
 * Account status transition remains owned by the account-deletion route.
 */
export async function scrubPaymentDispatchForErasure(client: DbClient, accountId: string): Promise<void> {
  await lockPaymentAccount(client, accountId);
  await client.query('UPDATE account SET payment_dispatch_epoch=payment_dispatch_epoch+1 WHERE id=$1', [accountId]);
  await client.query(`UPDATE payment_intent SET receipt_snapshot=receipt_snapshot-'email',provider_request_bytes=NULL,
    request_fingerprint=NULL,snapshot_scrubbed_at=clock_timestamp()
    WHERE account_id=$1 AND snapshot_version IS NOT NULL AND snapshot_scrubbed_at IS NULL`, [accountId]);
  await client.query(`UPDATE payment_dispatch_attempt a SET state='canceled',terminal_outcome='erased'
    FROM payment_intent i WHERE i.id=a.intent_id AND i.account_id=$1 AND a.state='queued'`, [accountId]);
}
