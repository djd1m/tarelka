import type { DbClient } from '@n4/db';
export interface FirstPaidDecision { readonly partner_id: string | null; readonly decision: 'fixed' | 'none' | 'legacy_unresolved' }
/** Caller holds account FOR NO KEY UPDATE before any subscription/payment row lock. INSERT-only, including none. */
export async function firstPaidDecision(db: DbClient, accountId: string, paymentId: string): Promise<FirstPaidDecision> {
  const existing = (await db.query<FirstPaidDecision>('SELECT partner_id,decision FROM partner_first_paid_attribution WHERE account_id=$1', [accountId])).rows[0];
  if (existing) return existing;
  const candidate = (await db.query<{ id: string; account_id: string | null; partner_code_id: string }>(`SELECT p.id,p.account_id,pc.id AS partner_code_id FROM attribution a
    JOIN device_session ds ON ds.id=a.device_session_id JOIN partner_code pc ON pc.id=a.partner_code_id
    JOIN partner p ON p.id=pc.partner_id WHERE ds.account_id=$1 AND a.status='activated'
    ORDER BY a.created_at,a.id LIMIT 1`, [accountId])).rows[0];
  const partnerId = candidate && candidate.account_id !== accountId ? candidate.id : null;
  await db.query(`INSERT INTO partner_first_paid_attribution(account_id,partner_id,first_payment_id,decision,origin,partner_code_id)
    VALUES($1,$2,$3,$4,'first_success',$5) ON CONFLICT DO NOTHING`, [accountId, partnerId, paymentId, partnerId ? 'fixed' : 'none', partnerId ? candidate!.partner_code_id : null]);
  return (await db.query<FirstPaidDecision>('SELECT partner_id,decision FROM partner_first_paid_attribution WHERE account_id=$1', [accountId])).rows[0]!;
}
