import { createHash } from 'node:crypto';
import { moscowDay, type DbPool } from '@n4/db';

export type ServiceEvent = 'pro_view' | 'checkout_started' | 'lenta_open' | 'lenta_stores_ready' | 'lenta_products_ready' | 'lenta_cart_ready' | 'lenta_cart_open';

/** Count a stage once per session/day, scan or payment intent, never arbitrary client metadata. */
export async function recordServiceEvent(pool: DbPool, type: ServiceEvent, sessionId: string, scanId: string | null = null, operationId?: string, paymentMode?: 'fake' | 'live'): Promise<void> {
  const key = createHash('sha256').update(`${type}:${sessionId}:${operationId ?? scanId ?? moscowDay()}`).digest('hex');
  await pool.query(
    `INSERT INTO service_event (event_key, type, device_session_id, account_id, recognition_id, partner_code_id, payment_mode)
     SELECT $1, $2, ds.id, ds.account_id, $4::uuid, a.partner_code_id, $5
     FROM device_session ds LEFT JOIN attribution a ON a.device_session_id = ds.id
     LEFT JOIN account ac ON ac.id = ds.account_id
     WHERE ds.id = $3 AND (ac.status IS NULL OR ac.status = 'active')
     ON CONFLICT (event_key) DO NOTHING`,
    [key, type, sessionId, scanId, paymentMode ?? null],
  );
}
