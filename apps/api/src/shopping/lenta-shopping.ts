import { createHash, randomUUID } from 'node:crypto';
import type { LentaCartResponse, LentaCartSelection, LentaHub, LentaProduct, LentaQuoteResponse, LentaSourceItem, LentaStoresResponse } from '@n4/shared';
import { LentaUpstreamError, type LentaGateway } from './lenta-mcp.js';

const TTL_MS = 15 * 60_000;
const DEADLINE_MS = 30_000;
const MAX_ENTRIES = 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FOOD_FORMATS = new Set(['super', 'hyper', 'econom', 'mm', 'dy']);
// A scan can belong to an account across devices. A shopping flow stays private to this login and device.
interface Scope { readonly sessionId: string; readonly accountId: string | null; readonly scanId: string }
interface Scan { readonly status: string; readonly items: unknown }
interface Snapshot { readonly revision: string; readonly items: readonly LentaSourceItem[] }
interface Draft extends Scope, Snapshot { readonly id: string; readonly expiresAt: number; readonly stores: readonly LentaHub[] }
interface Quote extends Scope, Snapshot {
  readonly id: string;
  readonly expiresAt: number;
  readonly response: LentaQuoteResponse;
  state: 'ready' | 'creating' | 'completed' | 'uncertain';
  operation?: { readonly id: string; readonly fingerprint: string };
  url?: string;
}
interface Options {
  readonly lenta: LentaGateway;
  readonly loadScan: (scope: Scope) => Promise<Scan | null>;
  readonly now?: () => number;
}

export class LentaShoppingError extends Error {
  constructor(readonly statusCode: number, readonly code: string, message: string) { super(message); }
}
function invalid(message = 'Проверьте выбранные позиции и данные запроса.'): never { throw new LentaShoppingError(422, 'invalid_request', message); }
function stale(): never { throw new LentaShoppingError(409, 'stale_draft', 'Подбор устарел. Начните выбор магазина заново.'); }
function changed(): never { throw new LentaShoppingError(409, 'quote_changed', 'Товары или условия изменились. Обновите подбор и проверьте его заново.'); }
function busy(): never { throw new LentaShoppingError(429, 'shopping_busy', 'Слишком много подборов. Подождите и попробуйте позже.'); }
function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}
function indices(value: unknown, allowEmpty = false): number[] {
  if (!Array.isArray(value) || value.length > 12 || (!allowEmpty && value.length === 0)) invalid();
  if (!value.every((n: unknown) => Number.isSafeInteger(n) && Number(n) >= 0) || new Set(value).size !== value.length) invalid();
  return [...value] as number[];
}
function sameScope(left: Scope, right: Scope): boolean {
  return left.scanId === right.scanId && left.sessionId === right.sessionId && left.accountId === right.accountId;
}
function safeUrl(value: string): boolean {
  try { const u = new URL(value); return u.protocol === 'https:' && u.hostname === 'lenta.com' && !u.port && !u.username && !u.password; } catch { return false; }
}
function equalTerms(a: LentaProduct, b: LentaProduct): boolean {
  return a.id === b.id && a.name === b.name && a.url === b.url && a.price === b.price && a.price_regular === b.price_regular && a.price_type === b.price_type &&
    a.package_label === b.package_label && a.is_weight === b.is_weight && a.weight_grams === b.weight_grams &&
    a.sale_limit.min === b.sale_limit.min && a.sale_limit.max === b.sale_limit.max && a.sale_limit.step === b.sale_limit.step;
}
function validQuantity(quantity: number, product: LentaProduct): boolean {
  const { min, max, step } = product.sale_limit;
  return Number.isSafeInteger(quantity) && quantity > 0 && [min, max, step].every((n) => Number.isSafeInteger(n) && n > 0) &&
    min <= max && Number.isFinite(product.stock) && quantity >= min && quantity <= max && quantity <= product.stock && quantity % step === 0;
}
async function parallel<T, R>(values: readonly T[], fn: (value: T) => Promise<R>, recheck: () => Promise<void>): Promise<R[]> {
  const result = new Array<R>(values.length); let cursor = 0;
  const width = Math.min(3, values.length);
  await Promise.all(Array.from({ length: width }, async () => {
    for (;;) {
      const index = cursor++;
      if (index >= values.length) return;
      // The first batch uses the initial snapshot. A queued lookup follows an external await.
      if (index >= width) await recheck();
      result[index] = await fn(values[index]!);
    }
  }));
  return result;
}
async function budget<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([fn(controller.signal), new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new LentaUpstreamError()); }, DEADLINE_MS);
    })]);
  } finally { controller.abort(); if (timer !== undefined) clearTimeout(timer); }
}
function active(signal: AbortSignal): void { if (signal.aborted) throw new LentaUpstreamError(); }

/** Ephemeral state belongs to one API process. No address or nutrition snapshots are retained. */
export class LentaShoppingService {
  private readonly drafts = new Map<string, Draft>();
  private readonly quotes = new Map<string, Quote>();
  private readonly cooldown = new Map<string, number>();
  private readonly resolving = new Set<string>();
  private reservations = 0;
  private readonly now: () => number;
  constructor(private readonly options: Options) { this.now = options.now ?? Date.now; }

  private prune(): void {
    const now = this.now();
    for (const [id, d] of this.drafts) if (d.expiresAt <= now) this.drafts.delete(id);
    for (const [id, q] of this.quotes) if (q.expiresAt <= now && q.state !== 'creating') this.quotes.delete(id);
    for (const [id, at] of this.cooldown) if (now - at >= 5000) this.cooldown.delete(id);
  }
  private reserve(): void {
    this.prune();
    if (this.drafts.size + this.quotes.size + this.reservations >= MAX_ENTRIES) busy();
    this.reservations++;
  }
  private async snapshot(scope: Scope): Promise<Snapshot> {
    const scan = await this.options.loadScan(scope);
    if (scan === null) throw new LentaShoppingError(404, 'not_found', 'Скан не найден.');
    if (scan.status !== 'done') throw new LentaShoppingError(409, 'not_done', 'Дождитесь завершения распознавания.');
    if (!Array.isArray(scan.items) || scan.items.length === 0 || scan.items.length > 12) invalid('В скане нет подходящего списка продуктов.');
    const items = scan.items.map((raw: unknown, index: number): LentaSourceItem => {
      const item = object(raw);
      if (typeof item.label_ru !== 'string' || !item.label_ru.trim() || item.label_ru.length > 200 || typeof item.mass_g !== 'number' || !Number.isFinite(item.mass_g) || item.mass_g <= 0) invalid('В скане есть некорректная позиция.');
      return { index, label: item.label_ru.trim(), mass_g: item.mass_g };
    });
    return { items, revision: createHash('sha256').update(JSON.stringify(scan.items)).digest('hex') };
  }
  private entry<T extends Scope & { expiresAt: number }>(map: Map<string, T>, id: unknown, scope: Scope): T {
    if (typeof id !== 'string' || !UUID.test(id)) invalid();
    this.prune(); const entry = map.get(id);
    if (!entry || entry.expiresAt <= this.now()) stale();
    if (!sameScope(entry, scope)) throw new LentaShoppingError(404, 'not_found', 'Подбор не найден.');
    return entry;
  }
  private fresh(entry: Snapshot, snapshot: Snapshot): void { if (entry.revision !== snapshot.revision) stale(); }

  async stores(scope: Scope, raw: unknown): Promise<LentaStoresResponse> {
    const snapshot = await this.snapshot(scope); const body = object(raw);
    if (body.transfer_confirmed !== true || typeof body.address !== 'string') invalid('Подтвердите передачу адреса и выбранных названий Ленте.');
    const address = body.address.trim();
    if (address.length < 5 || address.length > 300 || [...address].some((character) => character.charCodeAt(0) < 32)) invalid('Введите адрес длиной от 5 до 300 символов.');
    const selected = indices(body.selected_indices);
    if (selected.some((index) => !snapshot.items[index])) invalid();
    this.prune();
    if (this.resolving.has(scope.sessionId) || this.cooldown.has(scope.sessionId) || this.cooldown.size >= MAX_ENTRIES) busy();
    if ([...this.drafts.values()].filter((d) => d.sessionId === scope.sessionId).length >= 3) busy();
    this.reserve(); this.resolving.add(scope.sessionId); this.cooldown.set(scope.sessionId, this.now());
    try {
      const stores = await budget(async (signal) => {
        const found = await this.options.lenta.resolveStores(address, signal); active(signal);
        this.fresh(snapshot, await this.snapshot(scope)); active(signal);
        const seen = new Set<number>();
        return found.filter((hub) => FOOD_FORMATS.has(hub.format) && Number.isSafeInteger(hub.alias_id) && hub.alias_id > 0 && !seen.has(hub.alias_id) && !!seen.add(hub.alias_id)).slice(0, 10).map((hub) => ({ ...hub }));
      });
      const draft: Draft = { ...scope, id: randomUUID(), revision: snapshot.revision, items: selected.map((index) => snapshot.items[index]!), stores, expiresAt: this.now() + TTL_MS };
      this.drafts.set(draft.id, draft);
      return { draft_id: draft.id, expires_at: new Date(draft.expiresAt).toISOString(), items: draft.items, stores: draft.stores };
    } catch (error) { if (error instanceof LentaShoppingError) throw error; throw new LentaUpstreamError(); }
    finally { this.reservations--; this.resolving.delete(scope.sessionId); }
  }

  async products(scope: Scope, raw: unknown): Promise<LentaQuoteResponse> {
    const snapshot = await this.snapshot(scope); const body = object(raw);
    const draft = this.entry(this.drafts, body.draft_id, scope); this.fresh(draft, snapshot);
    if (!Number.isSafeInteger(body.store_id)) invalid();
    const store = draft.stores.find((hub) => hub.alias_id === body.store_id);
    if (!store) invalid('Выберите магазин из предложенного списка.');
    this.reserve();
    try {
      const lines = await budget(async (signal) => {
        let failed = 0;
        const lines = await parallel(draft.items, async (item) => {
          active(signal);
          try {
            const products = await this.options.lenta.searchProducts(item.label, store.alias_id, signal); active(signal);
            return { ...item, products: products.slice(0, 3).map((p) => structuredClone(p)), unavailable: products.length === 0 };
          } catch { failed++; return { ...item, products: [], unavailable: true }; }
        }, async () => this.fresh(draft, await this.snapshot(scope)));
        active(signal);
        if (failed === draft.items.length) throw new LentaUpstreamError();
        this.fresh(draft, await this.snapshot(scope)); active(signal);
        if (draft.expiresAt <= this.now()) stale();
        return lines;
      });
      const id = randomUUID(); const expiresAt = Math.min(draft.expiresAt, this.now() + TTL_MS);
      const response: LentaQuoteResponse = { quote_id: id, expires_at: new Date(expiresAt).toISOString(), store: structuredClone(store), lines };
      this.quotes.set(id, { ...scope, id, revision: draft.revision, items: draft.items, expiresAt, response: structuredClone(response), state: 'ready' });
      return response;
    } catch (error) { if (error instanceof LentaShoppingError) throw error; throw new LentaUpstreamError(); }
    finally { this.reservations--; }
  }

  async cartLink(scope: Scope, raw: unknown): Promise<LentaCartResponse> {
    const snapshot = await this.snapshot(scope); const body = object(raw);
    const quote = this.entry(this.quotes, body.quote_id, scope); this.fresh(quote, snapshot);
    if (body.confirmed !== true || typeof body.operation_id !== 'string' || !UUID.test(body.operation_id)) invalid('Подтвердите конкретные товары и количество.');
    if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 12) invalid('Выберите хотя бы один товар.');
    const selected: LentaCartSelection[] = body.items.map((value: unknown) => {
      const row = object(value);
      if (!Number.isSafeInteger(row.item_index) || !Number.isSafeInteger(row.product_id) || Number(row.product_id) <= 0) invalid();
      if (!Number.isSafeInteger(row.quantity) || Number(row.quantity) <= 0) throw new LentaShoppingError(422, 'invalid_quantity', 'Количество должно быть положительным целым числом квантов Ленты.');
      return { item_index: Number(row.item_index), product_id: Number(row.product_id), quantity: Number(row.quantity) };
    });
    const chosenIndices = indices(selected.map((s) => s.item_index)); const skipped = indices(body.skipped_indices, true);
    const expected = new Set(quote.items.map((item) => item.index));
    const actual = [...chosenIndices, ...skipped];
    if (actual.length !== expected.size || new Set(actual).size !== expected.size || actual.some((index) => !expected.has(index))) invalid('Подтвердите выбор или пропуск каждой позиции.');
    const groups = new Map<number, { product: LentaProduct; quantity: number }>();
    for (const selection of selected) {
      const line = quote.response.lines.find((l) => l.index === selection.item_index);
      const product = line?.products.find((p) => p.id === selection.product_id);
      if (!product) invalid('Выберите товар из предложений этого подбора.');
      if (!validQuantity(selection.quantity, product)) throw new LentaShoppingError(422, 'invalid_quantity', 'Количество не соответствует фасовке, шагу или остатку товара.');
      const group = groups.get(product.id);
      if (group && !equalTerms(group.product, product)) changed();
      const quantity = (group?.quantity ?? 0) + selection.quantity;
      if (!validQuantity(quantity, product)) throw new LentaShoppingError(422, 'invalid_quantity', 'Суммарное количество товара превышает допустимый остаток или лимит.');
      groups.set(product.id, { product, quantity });
    }
    const fingerprint = createHash('sha256').update(JSON.stringify({ items: [...selected].sort((a, b) => a.item_index - b.item_index), skipped: [...skipped].sort((a, b) => a - b) })).digest('hex');
    if (quote.operation && (quote.operation.id !== body.operation_id || quote.operation.fingerprint !== fingerprint)) changed();
    if (quote.state === 'completed') return { url: quote.url!, status: 'existing' };
    if (quote.state === 'uncertain') throw new LentaShoppingError(409, 'outcome_unknown', 'Ответ Ленты потерян. Этот запрос не будет отправлен повторно.');
    if (quote.state === 'creating') throw new LentaShoppingError(409, 'in_progress', 'Ссылка уже создаётся. Дождитесь ответа.');
    quote.state = 'creating'; quote.operation = { id: body.operation_id, fingerprint };
    let dispatched = false;
    let url: string;
    try {
      url = await budget(async (signal) => {
        const fresh = await parallel([...groups.values()], async (group) => {
          active(signal); const product = await this.options.lenta.getProduct(group.product.id, quote.response.store.alias_id, signal); active(signal);
          if (!equalTerms(group.product, product) || !validQuantity(group.quantity, product)) changed();
          return { id: product.id, quantity: group.quantity };
        }, async () => this.fresh(quote, await this.snapshot(scope)));
        active(signal);
        // Final database read is AFTER all awaited details and directly before dispatch.
        this.fresh(quote, await this.snapshot(scope)); active(signal);
        if (quote.expiresAt <= this.now()) stale();
        const operation = quote.operation;
        if (quote.state !== 'creating' || !operation || operation.id !== body.operation_id || operation.fingerprint !== fingerprint) changed();
        dispatched = true;
        const result = await this.options.lenta.createCartLink(fresh, signal); active(signal);
        if (!safeUrl(result)) throw new LentaUpstreamError();
        return result;
      });
    } catch (error) {
      if (dispatched) {
        quote.state = 'uncertain';
        throw new LentaShoppingError(409, 'outcome_unknown', 'Ответ Ленты потерян. Этот запрос не будет отправлен повторно.');
      }
      quote.state = 'ready'; quote.operation = undefined;
      if (error instanceof LentaShoppingError) throw error;
      throw new LentaUpstreamError();
    }
    // Keep a successful operation idempotent, but never deliver its link to a changed login.
    quote.state = 'completed'; quote.url = url;
    this.fresh(quote, await this.snapshot(scope));
    return { url, status: 'created' };
  }
}
