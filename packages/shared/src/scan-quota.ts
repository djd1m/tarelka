export type ScanQuotaKind = 'free_trial' | 'pro_daily' | 'global_daily';
export interface ScanQuotaDetails {
  readonly quota_kind: ScanQuotaKind;
  readonly scope: 'user' | 'global' | 'escalation';
  readonly limit: number;
  readonly used?: number;
  readonly remaining?: number;
  readonly reset_at?: string;
  readonly historical_coverage?: 'complete' | 'partial';
}
