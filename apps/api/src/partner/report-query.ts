import { createHash } from 'node:crypto';
import { withTransaction, type DbPool } from '@n4/db';
import type { DashboardWindow } from './dashboard-query.js';
import { safeMinor } from './earnings-cursor.js';

interface ReportFilter {
  readonly accountId: string;
  readonly window: DashboardWindow;
  readonly code: string | null;
}

interface ReportRow {
  referral_visits: number;
  transitions: number;
  installs: number;
  activations: number;
  shares: number;
  new_accounts: number;
  paying_accounts: number;
  renewed_accounts: number;
  first_payments: number;
  repeat_payments: number;
  unattributed_payments: number;
  refunds: number;
  accrued_minor: string;
  clawed_back_minor: string;
}

// Acquisition, payment and ledger clocks are independent. In particular a refund
// posted today can concern a payment well outside the period. Each aggregate
// returns exactly one row, even when there are no events.
const REPORT = `
  WITH codes AS (
    SELECT id FROM partner_code
    WHERE partner_id=$1 AND ($2::uuid IS NULL OR id=$2)
  ), events AS (
    SELECT count(*) FILTER (WHERE type='referral_visit')::int AS referral_visits,
           count(*) FILTER (WHERE type='card_view')::int AS transitions,
           count(*) FILTER (WHERE type='install')::int AS installs,
           count(*) FILTER (WHERE type='activation')::int AS activations,
           count(*) FILTER (WHERE type='share_click')::int AS shares
    FROM growth_event JOIN codes ON codes.id=growth_event.partner_code_id
    WHERE created_at BETWEEN $3 AND now()
  ), acquisitions AS (
    SELECT count(*)::int AS new_accounts
    FROM partner_acquisition JOIN codes ON codes.id=partner_acquisition.partner_code_id
    WHERE account_id<>$4 AND created_at BETWEEN $3 AND now()
  ), purchases AS (
    -- The first paid decision is immutable. A later referral, current session or
    -- sole remaining code cannot establish a missing historical payment code.
    SELECT p.id, p.account_id, p.paid_at, codes.id AS code_id,
           row_number() OVER (PARTITION BY p.account_id
             ORDER BY (p.id=d.first_payment_id) DESC, p.paid_at, p.id) AS ordinal
    FROM partner_first_paid_attribution d
    JOIN payment p ON p.account_id=d.account_id
    LEFT JOIN codes ON codes.id=d.partner_code_id
    WHERE d.partner_id=$1 AND d.decision='fixed' AND d.account_id<>$4
      AND ($2::uuid IS NULL OR codes.id IS NOT NULL)
      AND p.provider='yookassa' AND p.environment='live'
      AND p.fulfillment_state='granted' AND p.status IN ('succeeded','refunded','chargeback')
      AND p.paid_at<=now()
  ), payments AS (
    SELECT count(DISTINCT account_id)::int AS paying_accounts,
           count(DISTINCT account_id) FILTER (WHERE ordinal>1)::int AS renewed_accounts,
           count(*) FILTER (WHERE ordinal=1)::int AS first_payments,
           count(*) FILTER (WHERE ordinal>1)::int AS repeat_payments,
           count(*) FILTER (WHERE code_id IS NULL)::int AS unattributed_payments
    FROM purchases WHERE paid_at>=$3
  ), ledger AS (
    SELECT count(DISTINCT payment_id) FILTER (WHERE kind='clawback')::int AS refunds,
           coalesce(sum(amount_minor) FILTER (WHERE kind='accrual'),0) AS accrued_minor,
           -coalesce(sum(amount_minor) FILTER (WHERE kind='clawback'),0) AS clawed_back_minor
    FROM commission_entry c JOIN purchases p ON p.id=c.payment_id
    WHERE c.partner_id=$1 AND c.created_at BETWEEN $3 AND now()
  )
  SELECT * FROM events CROSS JOIN acquisitions CROSS JOIN payments CROSS JOIN ledger
`;

export function queryPartnerReport(pool: DbPool, filter: ReportFilter) {
  return withTransaction(pool, async (db) => {
    await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const actor = (await db.query<{ id: string; code_id: string | null; updated_at: Date }>(
      `SELECT p.id, pc.id AS code_id, now() AS updated_at
       FROM partner p JOIN account a ON a.id=p.account_id
       LEFT JOIN partner_code pc ON pc.partner_id=p.id AND pc.code=$2
       WHERE p.account_id=$1 AND a.status='active'`, [filter.accountId, filter.code],
    )).rows[0];
    if (!actor) return { outcome: 'not_partner' } as const;
    if (filter.code !== null && actor.code_id === null) return { outcome: 'not_found' } as const;

    const hours = filter.window === 'day' ? 24 : 168;
    const start = filter.window === 'all' ? '-infinity' : new Date(actor.updated_at.getTime() - hours * 3600000);
    const row = (await db.query<ReportRow>(REPORT, [actor.id, actor.code_id, start, filter.accountId])).rows[0]!;
    return {
      outcome: 'ok',
      data: {
        actor_key: createHash('sha256').update(`cabinet:${filter.accountId}:${actor.id}`).digest('hex'),
        window: filter.window,
        code: filter.code,
        updated_at: actor.updated_at.toISOString(),
        ...row,
        accrued_minor: safeMinor(row.accrued_minor),
        clawed_back_minor: safeMinor(row.clawed_back_minor),
      },
    } as const;
  });
}
