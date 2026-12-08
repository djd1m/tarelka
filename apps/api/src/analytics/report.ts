import type { DbPool } from '@n4/db';
import type { ServiceAnalytics } from '@n4/shared';

export function analyticsRange(from: unknown, through: unknown, now = new Date()): { from: string; through: string } | null {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' }).format(now);
  const end = through ?? today;
  const start = from ?? new Date(Date.parse(`${today}T00:00:00Z`) - 29 * 86400000).toISOString().slice(0, 10);
  const valid = (value: unknown): value is string => typeof value === 'string' && value >= '2000-01-01' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  if (!valid(start) || !valid(end)) return null;
  const days = (Date.parse(end) - Date.parse(start)) / 86400000;
  return days >= 0 && days < 93 ? { from: start, through: end } : null;
}

export async function serviceAnalytics(pool: DbPool, range: { from: string; through: string }): Promise<ServiceAnalytics> {
  const result = await pool.query<{ report: Omit<ServiceAnalytics, 'range'> }>(`
    WITH bounds AS (
      SELECT $1::date::timestamp AT TIME ZONE 'Europe/Moscow' AS lo,
             ($2::date + 1)::timestamp AT TIME ZONE 'Europe/Moscow' AS hi
    ), calls AS (
      SELECT m.* FROM model_usage_attempt m, bounds WHERE m.created_at >= lo AND m.created_at < hi
    ), live AS (SELECT * FROM calls WHERE provider <> 'fake'),
    priced_scans AS (
      SELECT m.recognition_id, sum(m.cost_usd) cost FROM model_usage_attempt m
      JOIN recognition r ON r.id = m.recognition_id CROSS JOIN bounds
      WHERE m.provider <> 'fake' AND r.created_at >= lo AND r.created_at < hi AND r.status <> 'queued'
      GROUP BY m.recognition_id HAVING bool_and(m.cost_usd IS NOT NULL)
    ), model_groups AS (
      SELECT provider, coalesce(model_name, model_role) model, count(*)::int attempts,
             count(cost_usd)::int priced, sum(cost_usd)::text AS "costUsd"
      FROM live GROUP BY provider, coalesce(model_name, model_role)
    ), events AS (
      SELECT e.* FROM service_event e, bounds WHERE e.created_at >= lo AND e.created_at < hi
    ), all_checkouts AS (
      SELECT account_id, min(created_at) AS started_at FROM events
      WHERE type = 'checkout_started' AND payment_mode = 'live' AND account_id IS NOT NULL GROUP BY account_id
    ), ranked_payments AS (
      SELECT p.*, row_number() OVER (PARTITION BY account_id ORDER BY paid_at, id) AS ordinal
      FROM payment p WHERE provider <> 'fake' AND NOT needs_review
        AND status IN ('succeeded', 'refunded', 'chargeback')
    ), checkouts AS (
      SELECT c.* FROM all_checkouts c WHERE NOT EXISTS (
        SELECT 1 FROM ranked_payments p WHERE p.account_id = c.account_id AND p.paid_at < c.started_at
      )
    ), paid AS (
      SELECT p.* FROM ranked_payments p, bounds WHERE paid_at >= lo AND paid_at < hi AND status = 'succeeded'
    ), conversions AS (
      SELECT count(*)::int n FROM checkouts c WHERE EXISTS (
        SELECT 1 FROM paid p WHERE p.account_id = c.account_id AND p.ordinal = 1 AND p.paid_at >= c.started_at
      )
    )
    SELECT jsonb_build_object(
      'usage', jsonb_build_object(
        'liveAttempts', (SELECT count(*)::int FROM live),
        'demoAttempts', (SELECT count(*)::int FROM calls WHERE provider = 'fake'),
        'pricedAttempts', (SELECT count(cost_usd)::int FROM live),
        'unknownCostAttempts', (SELECT count(*)::int FROM live WHERE cost_usd IS NULL),
        'knownCostUsd', (SELECT sum(cost_usd)::text FROM live),
        'inputTokens', (SELECT sum(input_tokens)::text FROM live),
        'outputTokens', (SELECT sum(output_tokens)::text FROM live),
        'fullyPricedScans', (SELECT count(*)::int FROM priced_scans),
        'costPerFullyPricedScanUsd', (SELECT avg(cost)::text FROM priced_scans),
        'byModel', coalesce((SELECT jsonb_agg(to_jsonb(g) ORDER BY provider, model) FROM model_groups g), '[]'::jsonb)
      ),
      'funnel', jsonb_build_object(
        'proViewSessions', (SELECT count(DISTINCT device_session_id)::int FROM events WHERE type = 'pro_view'),
        'checkoutAccounts', (SELECT count(*)::int FROM checkouts),
        'convertedCheckoutAccounts', (SELECT n FROM conversions),
        'checkoutToPaidPercent', (SELECT 100.0 * n / nullif((SELECT count(*) FROM checkouts), 0) FROM conversions),
        'lentaOpenedScans', (SELECT count(DISTINCT recognition_id)::int FROM events WHERE type = 'lenta_open'),
        'lentaStoresScans', (SELECT count(DISTINCT recognition_id)::int FROM events WHERE type = 'lenta_stores_ready'),
        'lentaProductsScans', (SELECT count(DISTINCT recognition_id)::int FROM events WHERE type = 'lenta_products_ready'),
        'lentaCartScans', (SELECT count(DISTINCT recognition_id)::int FROM events WHERE type = 'lenta_cart_ready'),
        'lentaCartOpenedScans', (SELECT count(DISTINCT recognition_id)::int FROM events WHERE type = 'lenta_cart_open')
      ),
      'payments', jsonb_build_object(
        'firstPayments', (SELECT count(*)::int FROM paid WHERE ordinal = 1),
        'repeatPayments', (SELECT count(*)::int FROM paid WHERE ordinal > 1),
        'refunds', (SELECT count(*)::int FROM ranked_payments p, bounds WHERE paid_at >= lo AND paid_at < hi AND status IN ('refunded', 'chargeback')),
        'demoPayments', (SELECT count(*)::int FROM payment p, bounds WHERE paid_at >= lo AND paid_at < hi AND provider = 'fake'),
        'grossMinor', (SELECT coalesce(sum(gross_minor), 0) FROM paid),
        'netMinor', (SELECT coalesce(sum(net_minor), 0) FROM paid)
      )
    ) AS report`, [range.from, range.through]);
  return { range: { ...range, timeZone: 'Europe/Moscow' }, ...result.rows[0]!.report };
}
