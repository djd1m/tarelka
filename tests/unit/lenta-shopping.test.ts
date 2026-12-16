import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LentaHub, LentaProduct, LentaQuoteResponse } from '@n4/shared';
import { LentaShoppingService } from '../../apps/api/src/shopping/lenta-shopping.js';
import { LentaUpstreamError } from '../../apps/api/src/shopping/lenta-mcp.js';

const hub: LentaHub = { alias_id: 1342, name: 'Лента', address: 'Адрес магазина', format: 'super', distance: 300 };
const product = (id = 1, overrides: Partial<LentaProduct> = {}): LentaProduct => ({ id, name: `Товар ${id}`, url: `https://lenta.com/product/${id}/`, price: 100, price_regular: 120, price_type: 'card', stock: 10, package_label: '400 г', is_weight: true, weight_grams: 400, sale_limit: { min: 1, max: 10, step: 1 }, ...overrides });
function fixture() {
  const scope = { scanId: randomUUID(), sessionId: randomUUID(), accountId: null };
  const scan = { status: 'done', items: [{ label_ru: 'Сыр', mass_g: 50, source_snapshot: { kcal_per_100g: 350 } }, { label_ru: 'Сало', mass_g: 25, source_snapshot: { kcal_per_100g: 800 } }] };
  let time = 1_000_000;
  const lenta = {
    resolveStores: vi.fn(async (_address: string, _signal?: AbortSignal) => [structuredClone(hub)]),
    searchProducts: vi.fn(async (query: string, _store: number, _signal?: AbortSignal) => [product(query === 'Сыр' ? 1 : 2)]),
    getProduct: vi.fn(async (id: number, _store: number, _signal?: AbortSignal) => product(id)),
    createCartLink: vi.fn(async (_items: readonly { id: number; quantity: number }[], _signal?: AbortSignal) => 'https://lenta.com/basket/?share_id=public'),
  };
  const loadScan = vi.fn(async (_scope: { scanId: string; sessionId: string; accountId: string | null }) => scan);
  const service = new LentaShoppingService({ lenta, loadScan, now: () => time });
  const stores = (indices: number[] = [0, 1]) => service.stores(scope, { address: 'Москва, адрес пользователя 123', selected_indices: indices, transfer_confirmed: true });
  const quote = async (indices: number[] = [0, 1]) => { const draft = await stores(indices); return service.products(scope, { draft_id: draft.draft_id, store_id: hub.alias_id }); };
  const cart = (quote: LentaQuoteResponse) => ({ quote_id: quote.quote_id, operation_id: randomUUID(), confirmed: true, items: quote.lines.map((l) => ({ item_index: l.index, product_id: l.products[0]!.id, quantity: 1 })), skipped_indices: [] as number[] });
  return { service, scope, scan, lenta, loadScan, stores, quote, cart, advance: (ms: number) => { time += ms; } };
}
afterEach(() => vi.useRealTimers());

describe('Lenta shopping state and trust boundaries', () => {
  it('resolves only the explicit address, retains only selected source names and allowed hub aliases', async () => {
    const f = fixture(); f.lenta.resolveStores.mockResolvedValue([hub, { ...hub, alias_id: 99, format: 'zoo' }, { ...hub, alias_id: 100, format: 'alco' }, hub]);
    const d = await f.stores([1]);
    expect(d.items).toEqual([{ index: 1, label: 'Сало', mass_g: 25 }]);
    expect(d.stores).toEqual([hub]);
    expect(f.lenta.resolveStores.mock.calls[0]![0]).toBe('Москва, адрес пользователя 123');
    const state = f.service as unknown as { drafts: Map<string, unknown> };
    const saved = JSON.stringify([...state.drafts.values()]);
    expect(saved).not.toContain('адрес пользователя'); expect(saved).not.toContain('source_snapshot'); expect(saved).not.toContain('kcal_per_100g');
    expect(f.lenta.searchProducts).not.toHaveBeenCalled();
  });

  it.each([{ transfer_confirmed: false }, { selected_indices: [] }, { selected_indices: [0, 0] }, { selected_indices: [9] }, { address: 'a' }, { address: 'x'.repeat(301) }])('rejects invalid selection/address/ack before MCP: %j', async (extra) => {
    const f = fixture();
    await expect(f.service.stores(f.scope, { address: 'Москва 123', selected_indices: [0], transfer_confirmed: true, ...extra })).rejects.toMatchObject({ statusCode: 422 });
    expect(f.lenta.resolveStores).not.toHaveBeenCalled();
  });

  it('enforces cooldown, pending-store exclusion, three drafts per session and expiry', async () => {
    const f = fixture(); const draft = await f.stores();
    await expect(f.stores()).rejects.toMatchObject({ code: 'shopping_busy' });
    f.advance(5000); await f.stores(); f.advance(5000); await f.stores(); f.advance(5000);
    await expect(f.stores()).rejects.toMatchObject({ code: 'shopping_busy' });
    f.advance(15 * 60_000);
    await expect(f.service.products(f.scope, { draft_id: draft.draft_id, store_id: hub.alias_id })).rejects.toMatchObject({ code: 'stale_draft' });
    await expect(f.stores()).resolves.toHaveProperty('draft_id');
  });

  it('rejects a foreign draft and arbitrary store id without a catalogue call', async () => {
    const f = fixture(); const d = await f.stores();
    await expect(f.service.products({ ...f.scope, sessionId: randomUUID() }, { draft_id: d.draft_id, store_id: hub.alias_id })).rejects.toMatchObject({ statusCode: 404 });
    await expect(f.service.products(f.scope, { draft_id: d.draft_id, store_id: 999 })).rejects.toMatchObject({ statusCode: 422 });
    expect(f.lenta.searchProducts).not.toHaveBeenCalled();
  });

  it('creates independent immutable quotes using server names and an explicitly selected alias', async () => {
    const f = fixture(); const d = await f.stores();
    const a = await f.service.products(f.scope, { draft_id: d.draft_id, store_id: hub.alias_id, query: 'forged' });
    const b = await f.service.products(f.scope, { draft_id: d.draft_id, store_id: hub.alias_id });
    expect(a.quote_id).not.toBe(b.quote_id);
    expect(f.lenta.searchProducts.mock.calls.map((c) => c.slice(0, 2))).toEqual([['Сыр', 1342], ['Сало', 1342], ['Сыр', 1342], ['Сало', 1342]]);
    (a.lines[0]!.products[0] as { price: number }).price = 9999;
    await expect(f.service.cartLink(f.scope, f.cart(a))).resolves.toHaveProperty('status', 'created');
  });

  it('distinguishes empty catalogue results from all upstream failures; partial failures remain unavailable', async () => {
    const f = fixture(); f.lenta.searchProducts.mockResolvedValue([]);
    const q = await f.quote(); expect(q.lines.every((l) => l.unavailable)).toBe(true);
    f.lenta.searchProducts.mockRejectedValue(new Error('private upstream diagnostics'));
    const d = await f.stores().catch(() => undefined); expect(d).toBeUndefined(); // cooldown remains active
    f.advance(5000);
    await expect(f.quote()).rejects.toBeInstanceOf(LentaUpstreamError);
    f.lenta.searchProducts.mockImplementation(async (query) => { if (query === 'Сыр') throw new Error('address secret'); return [product(2)]; });
    f.advance(5000); const partial = await f.quote(); expect(partial.lines.map((l) => l.unavailable)).toEqual([true, false]);
  });

  it.each(['mass', 'label', 'snapshot'] as const)('rejects stale drafts after %s changes', async (kind) => {
    const f = fixture(); const d = await f.stores();
    if (kind === 'mass') f.scan.items[0]!.mass_g = 100;
    if (kind === 'label') f.scan.items[0]!.label_ru = 'Молоко';
    if (kind === 'snapshot') f.scan.items[0]!.source_snapshot.kcal_per_100g = 360;
    await expect(f.service.products(f.scope, { draft_id: d.draft_id, store_id: hub.alias_id })).rejects.toMatchObject({ code: 'stale_draft' });
    expect(f.lenta.searchProducts).not.toHaveBeenCalled();
  });

  it.each([0, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, 11])('rejects invalid quantity %s before details/create', async (quantity) => {
    const f = fixture(); const q = await f.quote([0]); const body = f.cart(q); body.items[0]!.quantity = quantity;
    await expect(f.service.cartLink(f.scope, body)).rejects.toMatchObject({ code: 'invalid_quantity' });
    expect(f.lenta.getProduct).not.toHaveBeenCalled(); expect(f.lenta.createCartLink).not.toHaveBeenCalled();
  });

  it('uses explicit integer quanta and min/max/step, never grams from the recognition', async () => {
    const f = fixture(); const weighted = product(1, { stock: 12, sale_limit: { min: 2, max: 12, step: 2 }, weight_grams: 400 });
    f.lenta.searchProducts.mockResolvedValue([weighted]); f.lenta.getProduct.mockResolvedValue(weighted);
    const q = await f.quote([0]); const body = f.cart(q); body.items[0]!.quantity = 3;
    await expect(f.service.cartLink(f.scope, body)).rejects.toMatchObject({ code: 'invalid_quantity' });
    body.items[0]!.quantity = 2;
    await f.service.cartLink(f.scope, body);
    expect(f.lenta.createCartLink.mock.calls[0]![0]).toEqual([{ id: 1, quantity: 2 }]);
    expect(JSON.stringify(f.lenta.createCartLink.mock.calls[0]![0])).not.toContain('mass_g');
  });

  it('validates a complete, nonoverlapping selected/skipped partition and offered SKU membership', async () => {
    const f = fixture(); const q = await f.quote(); const body = f.cart(q);
    body.items.pop();
    await expect(f.service.cartLink(f.scope, body)).rejects.toMatchObject({ code: 'invalid_request' });
    body.skipped_indices = [0, 1];
    await expect(f.service.cartLink(f.scope, body)).rejects.toMatchObject({ code: 'invalid_request' });
    body.skipped_indices = [1]; body.items[0]!.product_id = 999;
    await expect(f.service.cartLink(f.scope, body)).rejects.toMatchObject({ code: 'invalid_request' });
    body.items[0]!.product_id = 1;
    await expect(f.service.cartLink(f.scope, body)).resolves.toHaveProperty('status', 'created');
  });

  it('aggregates duplicate SKU quantities and rejects summed stock/limit overflow', async () => {
    const f = fixture(); f.lenta.searchProducts.mockResolvedValue([product(1)]);
    const q = await f.quote(); const body = f.cart(q); body.items.forEach((s) => { s.quantity = 6; });
    await expect(f.service.cartLink(f.scope, body)).rejects.toMatchObject({ code: 'invalid_quantity' });
    body.items.forEach((s) => { s.quantity = 2; }); await f.service.cartLink(f.scope, body);
    expect(f.lenta.getProduct).toHaveBeenCalledTimes(1);
    expect(f.lenta.createCartLink.mock.calls[0]![0]).toEqual([{ id: 1, quantity: 4 }]);
  });

  it.each([
    { price: 101 }, { price_regular: 130 }, { price_type: 'regular' as const }, { package_label: 'другая фасовка' },
    { is_weight: false }, { weight_grams: 500 }, { sale_limit: { min: 1, max: 8, step: 1 } }, { stock: 0 },
  ])('requires re-review when current terms/stock change: %j', async (change) => {
    const f = fixture(); const q = await f.quote([0]); f.lenta.getProduct.mockResolvedValue(product(1, change));
    await expect(f.service.cartLink(f.scope, f.cart(q))).rejects.toMatchObject({ code: 'quote_changed' });
    expect(f.lenta.createCartLink).not.toHaveBeenCalled();
    f.lenta.getProduct.mockResolvedValue(product(1));
    await expect(f.service.cartLink(f.scope, f.cart(q))).resolves.toHaveProperty('status', 'created');
  });

  it('re-reads the scan AFTER deferred details and refuses a correction before dispatch', async () => {
    const f = fixture(); const q = await f.quote([0]); let release!: (p: LentaProduct) => void;
    f.lenta.getProduct.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    const pending = f.service.cartLink(f.scope, f.cart(q)); const result = expect(pending).rejects.toMatchObject({ code: 'stale_draft' });
    await vi.waitFor(() => expect(f.lenta.getProduct).toHaveBeenCalledOnce());
    f.scan.items[0]!.mass_g = 200; release(product(1)); await result;
    expect(f.lenta.createCartLink).not.toHaveBeenCalled();
  });

  it('aborts pending details and never starts queued SKUs after an early quote change', async () => {
    const f = fixture();
    f.scan.items = Array.from({ length: 6 }, (_, index) => ({ label_ru: `Позиция ${index + 1}`, mass_g: 50, source_snapshot: { kcal_per_100g: 200 } }));
    f.lenta.searchProducts.mockImplementation(async (query) => [product(Number(query.split(' ')[1]))]);
    const q = await f.quote([0, 1, 2, 3, 4, 5]);
    const release = new Map<number, (p: LentaProduct) => void>();
    f.lenta.getProduct.mockImplementation((id) => new Promise((resolve) => { release.set(id, resolve); }));
    const pending = f.service.cartLink(f.scope, f.cart(q));
    const result = expect(pending).rejects.toMatchObject({ code: 'quote_changed' });
    await vi.waitFor(() => expect(f.lenta.getProduct).toHaveBeenCalledTimes(3));
    release.get(1)!(product(1, { price: 101 }));
    await result;
    expect(f.lenta.getProduct.mock.calls.every((call) => call[2]?.aborted)).toBe(true);
    // Even an upstream that resolves after cancellation must not start queued work.
    release.get(2)!(product(2)); release.get(3)!(product(3));
    await Promise.resolve(); await Promise.resolve();
    expect(f.lenta.getProduct.mock.calls.map((call) => call[0])).toEqual([1, 2, 3]);
    expect(f.lenta.createCartLink).not.toHaveBeenCalled();
  });

  it('rechecks quote expiry after deferred details', async () => {
    const f = fixture(); const q = await f.quote([0]); let release!: (p: LentaProduct) => void;
    f.lenta.getProduct.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    const pending = f.service.cartLink(f.scope, f.cart(q)); const result = expect(pending).rejects.toMatchObject({ code: 'stale_draft' });
    await vi.waitFor(() => expect(f.lenta.getProduct).toHaveBeenCalledOnce());
    f.advance(15 * 60_000); release(product(1)); await result; expect(f.lenta.createCartLink).not.toHaveBeenCalled();
  });

  it('allows one creating flow, caches exact replay, rejects conflicting operation or selection', async () => {
    const f = fixture(); const q = await f.quote([0]); const body = f.cart(q); let release!: (url: string) => void;
    f.lenta.createCartLink.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    const pending = f.service.cartLink(f.scope, body);
    await vi.waitFor(() => expect(f.lenta.createCartLink).toHaveBeenCalledOnce());
    await expect(f.service.cartLink(f.scope, body)).rejects.toMatchObject({ code: 'in_progress' });
    release('https://lenta.com/basket/?share_id=public'); await pending;
    await expect(f.service.cartLink(f.scope, body)).resolves.toEqual({ url: 'https://lenta.com/basket/?share_id=public', status: 'existing' });
    await expect(f.service.cartLink(f.scope, { ...body, operation_id: randomUUID() })).rejects.toMatchObject({ code: 'quote_changed' });
    expect(f.lenta.createCartLink).toHaveBeenCalledTimes(1);
  });

  it.each(['https://evil.invalid/basket/', 'http://lenta.com/basket/', 'https://u:p@lenta.com/basket/', 'https://lenta.com:8443/basket/'])('rejects unsafe returned cart URL %s without fetching/retrying it', async (url) => {
    const f = fixture(); const q = await f.quote([0]); const body = f.cart(q); f.lenta.createCartLink.mockResolvedValue(url);
    await expect(f.service.cartLink(f.scope, body)).rejects.toMatchObject({ code: 'outcome_unknown' });
    await expect(f.service.cartLink(f.scope, body)).rejects.toMatchObject({ code: 'outcome_unknown' });
    expect(f.lenta.createCartLink).toHaveBeenCalledTimes(1);
  });

  it('never retries create after an ambiguous error, and keeps raw errors private', async () => {
    const f = fixture(); const q = await f.quote([0]); const body = f.cart(q); f.lenta.createCartLink.mockRejectedValue(new Error('private address / token'));
    const error = await f.service.cartLink(f.scope, body).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'outcome_unknown' }); expect(String(error)).not.toContain('private address');
    await expect(f.service.cartLink(f.scope, body)).rejects.toMatchObject({ code: 'outcome_unknown' });
    expect(f.lenta.createCartLink).toHaveBeenCalledTimes(1);
  });

  it('bounds a hanging mutation to the overall deadline and marks the outcome uncertain', async () => {
    const f = fixture(); const q = await f.quote([0]); const body = f.cart(q);
    f.lenta.createCartLink.mockImplementation(() => new Promise(() => undefined));
    vi.useFakeTimers(); const pending = f.service.cartLink(f.scope, body);
    const result = expect(pending).rejects.toMatchObject({ code: 'outcome_unknown' });
    await vi.advanceTimersByTimeAsync(30_001); await result;
    expect(f.lenta.createCartLink.mock.calls[0]![1]?.aborted).toBe(true);
    await expect(f.service.cartLink(f.scope, body)).rejects.toMatchObject({ code: 'outcome_unknown' });
    expect(f.lenta.createCartLink).toHaveBeenCalledTimes(1);
  });

  it('caps global draft/quote entries before making an extra upstream call', async () => {
    const f = fixture();
    for (let n = 0; n < 1000; n++) await f.service.stores({ scanId: randomUUID(), sessionId: randomUUID(), accountId: null }, { address: 'Москва 123', selected_indices: [0], transfer_confirmed: true });
    await expect(f.stores()).rejects.toMatchObject({ code: 'shopping_busy' });
    expect(f.lenta.resolveStores).toHaveBeenCalledTimes(1000);
  });
});
