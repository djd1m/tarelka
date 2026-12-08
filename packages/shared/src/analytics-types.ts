export interface ServiceAnalytics {
  readonly range: { readonly from: string; readonly through: string; readonly timeZone: string };
  readonly usage: {
    readonly liveAttempts: number;
    readonly demoAttempts: number;
    readonly pricedAttempts: number;
    readonly unknownCostAttempts: number;
    readonly knownCostUsd: string | null;
    readonly inputTokens: string | null;
    readonly outputTokens: string | null;
    readonly fullyPricedScans: number;
    readonly costPerFullyPricedScanUsd: string | null;
    readonly byModel: readonly { readonly provider: string; readonly model: string; readonly attempts: number; readonly priced: number; readonly costUsd: string | null }[];
  };
  readonly funnel: {
    readonly proViewSessions: number;
    readonly checkoutAccounts: number;
    readonly convertedCheckoutAccounts: number;
    readonly checkoutToPaidPercent: number | null;
    readonly lentaOpenedScans: number;
    readonly lentaStoresScans: number;
    readonly lentaProductsScans: number;
    readonly lentaCartScans: number;
    readonly lentaCartOpenedScans: number;
  };
  readonly payments: {
    readonly firstPayments: number;
    readonly repeatPayments: number;
    readonly refunds: number;
    readonly demoPayments: number;
    readonly grossMinor: number;
    readonly netMinor: number;
  };
}
