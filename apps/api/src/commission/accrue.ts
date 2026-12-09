// Начисление и обратное списание (`02_pseudocode.md` шаги 3-4, ADR-011…013).
//
// Работает ВНУТРИ транзакции вызывающего: платёж и обязательство перед партнёром ложатся
// одним коммитом. Частично применённое событие показало бы выручку без обязательства либо
// обязательство без выручки, и расхождение обнаружилось бы при сверке, а не при записи.

import type { DbClient } from '@n4/db';
import { accrualAmountMinor, maturesAt, DEFAULT_COMMISSION_RATE_BP } from '@n4/shared';

export interface AccrueInput {
  readonly paymentId: string;
  readonly accountId: string;
  readonly subscriptionId: string;
  readonly netMinor: number;
  readonly paidAt: Date;
  readonly holdDays: number;
}

export type AccrueResult =
  | { readonly kind: 'accrued'; readonly partnerId: string; readonly amountMinor: number }
  | { readonly kind: 'skipped'; readonly reason: 'no_attribution' | 'self_referral' | 'non_positive_net' | 'already_accrued' };

interface PartnerRow {
  readonly partner_id: string;
  readonly partner_account_id: string | null;
  readonly commission_rate_bp: number;
}

export async function accrueCommission(client: DbClient, input: AccrueInput): Promise<AccrueResult> {
  if (input.netMinor <= 0) return { kind: 'skipped', reason: 'non_positive_net' };

  // Account-wide decision is the authority, never today's attribution/new subscription row.
  const fixed = await client.query<PartnerRow>(
    `SELECT p.id AS partner_id,p.account_id AS partner_account_id,p.commission_rate_bp
     FROM partner_first_paid_attribution d JOIN partner p ON p.id=d.partner_id
     JOIN subscription s ON s.id=$2 AND s.account_id=d.account_id
     WHERE d.account_id=$1 AND d.decision='fixed'
       AND (s.commission_partner_id IS NULL OR s.commission_partner_id=d.partner_id)`,
    [input.accountId, input.subscriptionId]);
  const partner = fixed.rows[0];
  if (partner === undefined) return { kind: 'skipped', reason: 'no_attribution' };
  await client.query(`UPDATE subscription SET commission_partner_id=$2
    WHERE id=$1 AND commission_partner_id IS NULL`, [input.subscriptionId, partner.partner_id]);

  // Самореферал проверяется ПОВТОРНО здесь: при атрибуции он уже отбивался, но тогда за
  // него ничего не платили. Деньги делают попытку осмысленной.
  if (partner.partner_account_id !== null && partner.partner_account_id === input.accountId) {
    return { kind: 'skipped', reason: 'self_referral' };
  }

  const rateBp = Number.isInteger(partner.commission_rate_bp) ? partner.commission_rate_bp : DEFAULT_COMMISSION_RATE_BP;
  const amountMinor = accrualAmountMinor(input.netMinor, rateBp);
  if (amountMinor <= 0) return { kind: 'skipped', reason: 'non_positive_net' };

  // Двойное начисление на один платёж невозможно на уровне БАЗЫ (частичный уникальный
  // индекс), а не только на уровне кода: одновременные доставки одного события не увидят
  // друг друга в коде, но увидят в индексе.
  const inserted = await client.query<{ id: string }>(
    `INSERT INTO commission_entry (partner_id, payment_id, kind, amount_minor, available_at)
     VALUES ($1, $2, 'accrual', $3, $4)
     ON CONFLICT DO NOTHING RETURNING id`,
    [partner.partner_id, input.paymentId, amountMinor, maturesAt(input.paidAt, input.holdDays)],
  );
  if (inserted.rows[0] === undefined) return { kind: 'skipped', reason: 'already_accrued' };
  return { kind: 'accrued', partnerId: partner.partner_id, amountMinor };
}

// Refund adjustments are owner-reviewed cumulative deltas in billing/review.ts.
