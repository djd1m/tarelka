/** Explicit server quota classification; scope alone cannot identify a free package. */
export type QuotaKind = 'free_trial' | 'pro_daily' | 'global_daily';

export function parseQuotaKind(value: unknown): QuotaKind | undefined {
  return value === 'free_trial' || value === 'pro_daily' || value === 'global_daily' ? value : undefined;
}
