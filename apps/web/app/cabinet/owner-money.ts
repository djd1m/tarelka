import { formatRub, type OwnerOverview, type OwnerPartnerRow } from './cabinet-request';

export function money(minor: number | undefined): string {
  return minor !== undefined && Number.isSafeInteger(minor) ? formatRub(minor).replace(',00 ₽', ' ₽') : '—';
}

// A negative balance belongs to that partner. It cannot offset another partner's payout.
export function payable(row: OwnerPartnerRow): number | undefined {
  const value = row.payable_minor;
  return value !== undefined && Number.isSafeInteger(value) ? Math.max(0, value) : undefined;
}

export function totalPayable(partners: OwnerOverview['partners']): number | undefined {
  let total = 0;
  for (const row of partners) {
    const value = payable(row);
    if (value === undefined) return undefined;
    total += value;
    if (!Number.isSafeInteger(total)) return undefined;
  }
  return total;
}
