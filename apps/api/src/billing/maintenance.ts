import type { DbPool } from '@n4/db';
import type { Logger } from '@n4/shared';
import type { PaymentProvider } from '../payments/provider.js';
import { reconcileKnownPaymentIntents } from './reconcile.js';

export const MIN_PAYMENT_MAINTENANCE_INTERVAL_MS = 15 * 60 * 1000;
export interface KnownPaymentMaintenanceDeps {
  readonly pool: DbPool;
  readonly payments: PaymentProvider;
  readonly holdDays: number;
  readonly logger: Logger;
}
export interface KnownPaymentMaintenanceOptions {
  readonly intervalMs?: number;
  readonly limit?: number;
  readonly concurrency?: number;
}
export interface KnownPaymentMaintenance {
  /** Stop future ticks, then drain the existing GET/application pass before pool.end. */
  stop(): Promise<void>;
}

/** Maintenance observes existing provider IDs. Expired subscriptions alone never
 * create an intent/payment or trigger a provider POST; repayment stays explicit.
 */
export function startKnownPaymentMaintenance(
  deps: KnownPaymentMaintenanceDeps, options: KnownPaymentMaintenanceOptions = {},
): KnownPaymentMaintenance {
  const intervalMs = options.intervalMs ?? MIN_PAYMENT_MAINTENANCE_INTERVAL_MS;
  const limit = options.limit ?? 20, concurrency = options.concurrency ?? 4;
  if (!Number.isSafeInteger(intervalMs) || intervalMs < MIN_PAYMENT_MAINTENANCE_INTERVAL_MS || intervalMs > 2147483647
    || !Number.isInteger(limit) || limit < 1 || limit > 20
    || !Number.isInteger(concurrency) || concurrency < 1 || concurrency > 4) throw new Error('invalid_payment_maintenance_bounds');
  let stopped = false, inFlight: Promise<void> | undefined;
  const tick = (): void => {
    if (stopped || inFlight) return;
    inFlight = (async () => {
      try {
        const result = await reconcileKnownPaymentIntents(deps,{limit,concurrency});
        if (result.checked || result.unavailable) deps.logger.info('payment_reconcile_pass', {
          handled: result.checked, outcome: result.unavailable ? 'partially_unavailable' : 'ok',
        });
      } catch {
        // No provider body/contact/URL/credentials or arbitrary error text in logs.
        deps.logger.warn('payment_reconcile_pass_failed',{reason:'dependency_unavailable'});
      }
    })().finally(() => { inFlight = undefined; });
  };
  const timer = setInterval(tick,intervalMs);
  timer.unref();
  return {
    async stop(): Promise<void> {
      stopped = true;
      clearInterval(timer);
      await inFlight;
    },
  };
}
