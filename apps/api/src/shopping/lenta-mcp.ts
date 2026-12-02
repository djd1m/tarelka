import type { LentaHub, LentaProduct } from '@n4/shared';

export interface LentaGateway {
  resolveStores(address: string, signal?: AbortSignal): Promise<LentaHub[]>;
  searchProducts(query: string, storeId: number, signal?: AbortSignal): Promise<LentaProduct[]>;
  getProduct(productId: number, storeId: number, signal?: AbortSignal): Promise<LentaProduct>;
  createCartLink(items: readonly { readonly id: number; readonly quantity: number }[], signal?: AbortSignal): Promise<string>;
}

export class LentaUpstreamError extends Error {
  constructor() {
    super('Лента сейчас не отвечает. Попробуйте позже.');
    this.name = 'LentaUpstreamError';
  }
}

const ENDPOINT = 'https://mcp.lenta.com/mcp';
const PROTOCOL = '2025-03-26';
const MAX_BODY_BYTES = 1_048_576;
const CALL_TIMEOUT_MS = 12_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GROCERY_FORMATS = new Set(['super', 'hyper', 'econom', 'mm', 'dy']);
type JsonObject = Record<string, unknown>;
type ToolName = 'storefront_resolve_store' | 'storefront_products_search' | 'storefront_product_details' | 'storefront_cart_link_create';

function object(value: unknown): JsonObject {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new LentaUpstreamError();
  return value as JsonObject;
}
function text(value: unknown, limit = 500): string {
  if (typeof value !== 'string' || value.trim() === '' || value.length > limit) throw new LentaUpstreamError();
  return value.trim();
}
function number(value: unknown, max = 10_000_000): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max) throw new LentaUpstreamError();
  return value;
}
function integer(value: unknown, allowZero = false): number {
  const n = number(value, Number.MAX_SAFE_INTEGER);
  if (!Number.isSafeInteger(n) || (!allowZero && n === 0)) throw new LentaUpstreamError();
  return n;
}
function lentaUrl(value: unknown, basket = false): string {
  try {
    const url = new URL(text(value, 2048));
    if (url.protocol !== 'https:' || url.hostname !== 'lenta.com' || url.username || url.password || (url.port !== '' && url.port !== '443')) throw new LentaUpstreamError();
    if (basket) {
      if (!/^\/basket\/?$/.test(url.pathname) || !UUID.test(url.searchParams.get('share_id') ?? '')) throw new LentaUpstreamError();
    } else if (!url.pathname.startsWith('/product/')) throw new LentaUpstreamError();
    return url.href;
  } catch { throw new LentaUpstreamError(); }
}
function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(new LentaUpstreamError());
    if (signal.aborted) { reject(new LentaUpstreamError()); return; }
    signal.addEventListener('abort', abort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort)).catch(() => {});
  });
}
async function boundedBody(response: Response, signal: AbortSignal): Promise<string> {
  if (Number(response.headers.get('content-length')) > MAX_BODY_BYTES) throw new LentaUpstreamError();
  const reader = response.body?.getReader();
  if (!reader) throw new LentaUpstreamError();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const next = await abortable(reader.read(), signal);
      if (next.done) break;
      length += next.value.byteLength;
      if (length > MAX_BODY_BYTES) throw new LentaUpstreamError();
      chunks.push(next.value);
    }
  } catch {
    void reader.cancel().catch(() => {});
    throw new LentaUpstreamError();
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks).toString('utf8');
}
function envelope(body: string, contentType: string, id: number): JsonObject {
  try {
    const candidates: unknown[] = [];
    if (contentType.includes('text/event-stream')) {
      for (const event of body.replace(/\r\n/g, '\n').split('\n\n')) {
        const data = event.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
        if (data && data !== '[DONE]') candidates.push(JSON.parse(data) as unknown);
      }
    } else candidates.push(JSON.parse(body) as unknown);
    const found = candidates.map(object).find(value => value.id === id);
    if (!found || found.jsonrpc !== '2.0' || found.error !== undefined) throw new LentaUpstreamError();
    return object(found.result);
  } catch { throw new LentaUpstreamError(); }
}
function toolData(result: JsonObject): JsonObject {
  try {
    if (result.isError === true) throw new LentaUpstreamError();
    let payload: JsonObject;
    if (result.structuredContent !== undefined) payload = object(result.structuredContent);
    else {
      if (!Array.isArray(result.content) || result.content.length > 10) throw new LentaUpstreamError();
      const blocks = result.content.map(object).filter(block => block.type === 'text');
      if (blocks.length !== 1) throw new LentaUpstreamError();
      payload = object(JSON.parse(text(blocks[0]?.text, MAX_BODY_BYTES)) as unknown);
    }
    if (payload.ok !== true) throw new LentaUpstreamError();
    return object(payload.data);
  } catch { throw new LentaUpstreamError(); }
}
function productFrom(value: unknown, expectedId: number): LentaProduct {
  const p = object(value);
  const id = integer(p.id);
  // The actual MCP omits isWeight/saleLimit for packaged goods; true identifies bulk goods.
  if (id !== expectedId || (p.isWeight !== undefined && typeof p.isWeight !== 'boolean')) throw new LentaUpstreamError();
  if (p.isWeight === undefined && (p.saleLimit !== undefined || p.weightGrams !== undefined)) throw new LentaUpstreamError();
  const isWeight = p.isWeight === true;
  const stock = integer(p.stock, true);
  const limit = p.saleLimit === undefined ? null : object(p.saleLimit);
  if (isWeight && limit === null) throw new LentaUpstreamError();
  const min = limit ? integer(limit.min) : 1;
  const max = limit ? integer(limit.max, true) : stock;
  const step = limit ? integer(limit.step) : 1;
  if (stock > 0 && (min > max || min % step !== 0)) throw new LentaUpstreamError();
  const price = number(p.price);
  const regular = p.priceRegular === undefined || p.priceRegular === null ? null : number(p.priceRegular);
  const priceType = p.priceType === undefined ? 'regular' : p.priceType;
  if (priceType !== 'regular' && priceType !== 'card' && priceType !== 'promo') throw new LentaUpstreamError();
  if (priceType === 'card' && regular === null) throw new LentaUpstreamError();
  const weight = p.weightGrams === undefined || p.weightGrams === null ? null : number(p.weightGrams, 100_000);
  if (isWeight && (weight === null || weight <= 0)) throw new LentaUpstreamError();
  if (p.package !== undefined && typeof p.package !== 'string') throw new LentaUpstreamError();
  return {
    id, name: text(p.name), url: lentaUrl(p.url), price, price_regular: regular, price_type: priceType,
    stock, package_label: (p.package as string | undefined)?.slice(0, 200) ?? '', is_weight: isWeight,
    weight_grams: weight, sale_limit: { min, max, step },
  };
}

/** Публичные витринные tools. Не читает профиль, ключи или окружение процесса. */
export function createLentaMcpClient(options: { readonly fetchImpl?: typeof fetch } = {}): LentaGateway {
  const doFetch = options.fetchImpl ?? fetch;
  let requestId = 0;
  let sessionId: string | null = null;
  let ready = false;
  let initializing: Promise<void> | null = null;

  async function rpc(method: string, params: unknown, signal?: AbortSignal, notification = false): Promise<JsonObject> {
    const deadline = AbortSignal.timeout(CALL_TIMEOUT_MS);
    const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
    const id = ++requestId;
    try {
      if (combined.aborted) throw new LentaUpstreamError();
      const response = await abortable(doFetch(ENDPOINT, {
        method: 'POST', redirect: 'error', signal: combined,
        headers: {
          'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
          'MCP-Protocol-Version': PROTOCOL, ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
        },
        body: JSON.stringify({ jsonrpc: '2.0', ...(notification ? {} : { id }), method, ...(params === undefined ? {} : { params }) }),
      }), combined);
      if (!response.ok) throw new LentaUpstreamError();
      if (notification) { await response.body?.cancel(); return {}; }
      const result = envelope(await boundedBody(response, combined), response.headers.get('content-type') ?? '', id);
      if (method === 'initialize') {
        const issued = response.headers.get('mcp-session-id');
        if (issued && (issued.length > 512 || /[\r\n]/.test(issued))) throw new LentaUpstreamError();
        sessionId = issued;
      }
      return result;
    } catch { throw new LentaUpstreamError(); }
  }
  async function initialize(signal?: AbortSignal): Promise<void> {
    if (ready) return;
    if (!initializing) {
      initializing = (async () => {
        const result = await rpc('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'tarelka-shopping', version: '1.0.0' } }, signal);
        if (result.protocolVersion !== PROTOCOL) throw new LentaUpstreamError();
        object(result.capabilities);
        await rpc('notifications/initialized', undefined, signal, true);
        ready = true;
      })().catch(error => { initializing = null; throw error; });
    }
    const active = initializing;
    if (signal) await abortable(active, signal);
    else await active;
  }
  async function tool(name: ToolName, args: JsonObject, signal?: AbortSignal): Promise<JsonObject> {
    // After earlier catalog calls, create dispatch has no intervening initialize await.
    if (!ready) await initialize(signal);
    return toolData(await rpc('tools/call', { name, arguments: args }, signal));
  }
  async function details(id: number, storeId: number, signal?: AbortSignal): Promise<LentaProduct> {
    integer(id); integer(storeId);
    const data = await tool('storefront_product_details', { id, storeId, channel: 'lo' }, signal);
    if (data.storeId !== storeId || data.channel !== 'lo') throw new LentaUpstreamError();
    return productFrom(data.item, id);
  }
  return {
    async resolveStores(address, signal) {
      const data = await tool('storefront_resolve_store', { address: text(address, 300) }, signal);
      if (!Array.isArray(data.hubs) || data.hubs.length > 100) throw new LentaUpstreamError();
      const hubs: LentaHub[] = [];
      for (const value of data.hubs) {
        const hub = object(value);
        if (typeof hub.format !== 'string' || !GROCERY_FORMATS.has(hub.format)) continue;
        hubs.push({ alias_id: integer(hub.aliasId), name: text(hub.name, 200), address: text(hub.address, 500), format: hub.format, distance: hub.distance === undefined || hub.distance === null ? null : number(hub.distance, 100_000_000) });
      }
      return hubs.sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity)).filter((hub, index, list) => list.findIndex(other => other.alias_id === hub.alias_id) === index);
    },
    async searchProducts(query, storeId, signal) {
      integer(storeId);
      const data = await tool('storefront_products_search', { query: text(query, 200), storeId, channel: 'lo', page: 1 }, signal);
      if (data.storeId !== storeId || data.channel !== 'lo' || !Array.isArray(data.items) || data.items.length > 100) throw new LentaUpstreamError();
      const ids = [...new Set(data.items.slice(0, 10).map(value => integer(object(value).id)))].slice(0, 3);
      const found: LentaProduct[] = [];
      // Outer shopping flow bounds parallel ingredient searches to three.
      for (const id of ids) {
        const item = await details(id, storeId, signal);
        if (item.stock > 0 && item.sale_limit.min <= item.stock) found.push(item);
      }
      return found;
    },
    getProduct: details,
    async createCartLink(items, signal) {
      if (items.length < 1 || items.length > 100) throw new LentaUpstreamError();
      const clean = items.map(item => ({ id: integer(item.id), quantity: integer(item.quantity) }));
      const data = await tool('storefront_cart_link_create', { items: clean }, signal);
      return lentaUrl(data.link, true);
    },
  };
}
