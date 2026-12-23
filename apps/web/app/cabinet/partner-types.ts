import type { CabinetOutcome, DashboardWindow, Earnings } from './cabinet-request';

export type HistoryKind = 'all' | 'accrual' | 'clawback' | 'payout';

export interface PartnerReport {
  readonly actor_key: string;
  readonly window: DashboardWindow;
  readonly code: string | null;
  readonly updated_at: string;
  readonly referral_visits: number;
  readonly transitions: number;
  readonly installs: number;
  readonly activations: number;
  readonly shares: number;
  readonly new_accounts: number;
  readonly paying_accounts: number;
  readonly renewed_accounts: number;
  readonly first_payments: number;
  readonly repeat_payments: number;
  readonly refunds: number;
  readonly accrued_minor: number;
  readonly clawed_back_minor: number;
  readonly unattributed_payments: number;
}

export interface PartnerDashboardProps {
  earnings: Earnings;
  report: CabinetOutcome<PartnerReport> | { kind: 'loading' };
  window: DashboardWindow;
  code: string | null;
  onWindow: (window: DashboardWindow) => void;
  onCode: (code: string | null) => void;
  onRetry: () => void;
  historyLoading: boolean;
  historyError: string;
  onMore: (cursor: string) => void;
  onRefresh: () => void;
  priceMinor: number;
  historyKind: HistoryKind;
  onHistoryKind: (kind: HistoryKind) => void;
}
