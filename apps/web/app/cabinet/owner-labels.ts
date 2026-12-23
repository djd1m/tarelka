import type { OwnerOverview, OwnerPartnerRow } from './cabinet-request';

/** Use the same distinguishing suffix in the list, invite, picker and final confirmation. */
export function partnerLabels(partners: OwnerOverview['partners']) {
  const names = new Map<string, number>();
  for (const p of partners) names.set(p.display_name, (names.get(p.display_name) ?? 0) + 1);
  return (p: OwnerPartnerRow) => (names.get(p.display_name) ?? 0) > 1
    ? p.display_name + ' · ' + p.partner_id.slice(0, 8) : p.display_name;
}
