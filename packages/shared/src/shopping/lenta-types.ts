export interface LentaHub {
  readonly alias_id: number;
  readonly name: string;
  readonly address: string;
  readonly format: string;
  /** Расстояние в метрах из storefront_resolve_store; null, если не предоставлено. */
  readonly distance: number | null;
}

export interface LentaProduct {
  readonly id: number;
  readonly name: string;
  readonly url: string;
  readonly price: number;
  readonly price_regular: number | null;
  readonly price_type: 'regular' | 'card' | 'promo';
  readonly stock: number;
  readonly package_label: string;
  readonly is_weight: boolean;
  readonly weight_grams: number | null;
  readonly sale_limit: { readonly min: number; readonly max: number; readonly step: number };
}

export interface LentaSourceItem {
  readonly index: number;
  readonly label: string;
  readonly mass_g: number;
}

export interface LentaStoresResponse {
  readonly draft_id: string;
  readonly expires_at: string;
  readonly items: readonly LentaSourceItem[];
  readonly stores: readonly LentaHub[];
}

export interface LentaQuoteResponse {
  readonly quote_id: string;
  readonly expires_at: string;
  readonly store: LentaHub;
  readonly lines: ReadonlyArray<LentaSourceItem & { readonly products: readonly LentaProduct[]; readonly unavailable: boolean }>;
}

export interface LentaCartSelection {
  readonly item_index: number;
  readonly product_id: number;
  readonly quantity: number;
}

export interface LentaCartResponse {
  readonly url: string;
  readonly status: 'created' | 'existing';
}
