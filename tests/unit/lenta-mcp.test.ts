import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLentaMcpClient, LentaUpstreamError } from '../../apps/api/src/shopping/lenta-mcp.js';

type Request = { id?: number; method: string; params?: { name?: string; arguments?: Record<string, unknown> } };
const basket = 'https://lenta.com/basket/?share_id=9164eb4b-26c4-481d-af76-177093170454&utm_source=link';
const product = {
  id: 427418, name: 'Сало МИКОЯН с чесноком', price: 304, priceRegular: 304, stock: 43,
  package: '', url: 'https://lenta.com/product/salo-427418/', isWeight: true,
  weightGrams: 400, saleLimit: { min: 1, max: 43, step: 1, stepGrams: 1 },
  nutrition: 'Эти данные не должны попасть в shopping DTO',
};
function fixture(handler: (name: string, args: Record<string, unknown>) => unknown = () => ({ hubs: [] }), mode: 'json' | 'sse' = 'json') {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const transport = vi.fn(async (input: string | URL | RequestInfo, init?: RequestInit) => {
    expect(input).toBe('https://mcp.lenta.com/mcp');
    expect(init?.redirect).toBe('error');
    expect(new Headers(init?.headers).get('authorization')).toBeNull();
    const request = JSON.parse(String(init?.body)) as Request;
    if (request.method === 'notifications/initialized') return new Response(null, { status: 202 });
    let result: unknown;
    if (request.method === 'initialize') result = { protocolVersion: '2025-03-26', capabilities: { tools: {} } };
    else {
      const name = request.params?.name ?? '';
      const args = request.params?.arguments ?? {};
      calls.push({ name, args });
      result = { content: [{ type: 'text', text: JSON.stringify({ ok: true, data: handler(name, args) }) }] };
    }
    const body = JSON.stringify({ jsonrpc: '2.0', id: request.id, result });
    return mode === 'sse' ? new Response(': heartbeat\n\nevent: message\ndata: ' + body + '\n\n', { headers: { 'content-type': 'text/event-stream' } }) : new Response(body, { headers: { 'content-type': 'application/json' } });
  });
  return { client: createLentaMcpClient({ fetchImpl: transport as typeof fetch }), calls, transport };
}
afterEach(() => vi.useRealTimers());

describe('публичный MCP Ленты: протокол и границы данных', () => {
  it.each(['json', 'sse'] as const)('принимает %s, использует aliasId, исключает zoo/alco и сортирует магазины по расстоянию', async mode => {
    const { client, calls } = fixture(() => ({ hubs: [
      { id: 999, aliasId: 417, name: 'Гипермаркет', address: 'Москва, Каширское шоссе, 14', format: 'hyper', distance: 4496 },
      { id: 885, aliasId: 1342, name: 'Супермаркет', address: 'Москва, Обручева, 55А', format: 'super', distance: 0 },
      { aliasId: 4552, format: 'alco' }, { aliasId: 2812, format: 'zoo' },
    ] }), mode);
    expect((await client.resolveStores('Москва, Обручева, 55А')).map(s => s.alias_id)).toEqual([1342, 417]);
    expect(calls).toEqual([{ name: 'storefront_resolve_store', args: { address: 'Москва, Обручева, 55А' } }]);
  });

  it('подтверждает SKU по details, передаёт только query/store/channel/page, не питательные данные', async () => {
    const { client, calls } = fixture(name => name === 'storefront_products_search'
      ? { storeId: 1342, channel: 'lo', items: [{ id: 427418 }] }
      : { storeId: 1342, channel: 'lo', item: product });
    const [found] = await client.searchProducts('сало', 1342);
    expect(found).toMatchObject({ id: 427418, price: 304, is_weight: true, weight_grams: 400, sale_limit: { min: 1, max: 43, step: 1 } });
    expect(found).not.toHaveProperty('nutrition');
    expect(calls).toEqual([
      { name: 'storefront_products_search', args: { query: 'сало', storeId: 1342, channel: 'lo', page: 1 } },
      { name: 'storefront_product_details', args: { id: 427418, storeId: 1342, channel: 'lo' } },
    ]);
  });

  it('не превращает stepGrams=1 в граммы и отправляет только id/quantity', async () => {
    const { client, calls } = fixture(name => name === 'storefront_product_details' ? { storeId: 1342, channel: 'lo', item: product } : { link: basket });
    await client.getProduct(427418, 1342);
    expect(await client.createCartLink([{ id: 427418, quantity: 1 }])).toBe(basket);
    expect(calls[1]).toEqual({ name: 'storefront_cart_link_create', args: { items: [{ id: 427418, quantity: 1 }] } });
    expect(calls.some(c => /profile|payment|order/i.test(c.name))).toBe(false);
  });

  it('ограничивает поисковый fanout тремя уникальными SKU', async () => {
    const { client, calls } = fixture((name, args) => name === 'storefront_products_search'
      ? { storeId: 1342, channel: 'lo', items: Array.from({ length: 10 }, (_, n) => ({ id: n + 1 })) }
      : { storeId: 1342, channel: 'lo', item: { ...product, id: args.id } });
    expect(await client.searchProducts('сыр', 1342)).toHaveLength(3);
    expect(calls.filter(c => c.name === 'storefront_product_details')).toHaveLength(3);
  });

  it('поддерживает настоящий контракт фасованного сыра: isWeight и saleLimit отсутствуют', async () => {
    const piece = { id: 299121, name: 'Сыр ЛАМБЕР 50%, без змж, 230г', package: '230г', price: 299.99, priceRegular: 379.99, priceType: 'promo', stock: 15, url: 'https://lenta.com/product/syr-299121/' };
    const { client } = fixture(() => ({ storeId: 1342, channel: 'lo', item: piece }));
    expect(await client.getProduct(299121, 1342)).toMatchObject({ is_weight: false, package_label: '230г', weight_grams: null, sale_limit: { min: 1, max: 15, step: 1 } });
  });

  it.each([
    { isWeight: 'true' }, { stock: '43' }, { saleLimit: { min: 1, max: 43, step: 0 } },
    { saleLimit: undefined }, { weightGrams: null }, { price: -1 }, { price: Infinity },
    { priceType: 'card', priceRegular: undefined }, { priceType: 'unknown' }, { id: 100 },
  ])('не выдаёт предложение с повреждёнными полями %j', async patch => {
    const { client } = fixture(() => ({ storeId: 1342, channel: 'lo', item: { ...product, ...patch } }));
    await expect(client.getProduct(427418, 1342)).rejects.toBeInstanceOf(LentaUpstreamError);
  });

  it('не принимает детали из другого магазина', async () => {
    const { client } = fixture(() => ({ storeId: 417, channel: 'lo', item: product }));
    await expect(client.getProduct(427418, 1342)).rejects.toBeInstanceOf(LentaUpstreamError);
  });

  it.each([
    'http://lenta.com/basket/?share_id=9164eb4b-26c4-481d-af76-177093170454',
    'https://lenta.com.evil.example/basket/?share_id=9164eb4b-26c4-481d-af76-177093170454',
    'https://user:pass@lenta.com/basket/?share_id=9164eb4b-26c4-481d-af76-177093170454',
    'https://lenta.com:444/basket/?share_id=9164eb4b-26c4-481d-af76-177093170454',
    'https://lenta.com/product/anything/', 'https://lenta.com/basket/?share_id=bad', 'javascript:alert(1)',
  ])('отклоняет постороннюю или повреждённую ссылку: %s', async link => {
    const { client } = fixture(() => ({ link }));
    await expect(client.createCartLink([{ id: 1, quantity: 1 }])).rejects.toBeInstanceOf(LentaUpstreamError);
  });

  it('запрещает дробное и неположительное количество до вызова MCP', async () => {
    const { client, calls } = fixture(() => ({ link: basket }));
    for (const quantity of [0, -1, 0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      await expect(client.createCartLink([{ id: 1, quantity }])).rejects.toBeInstanceOf(LentaUpstreamError);
    }
    expect(calls).toEqual([]);
  });

  it('маскирует HTTP/JSON-RPC/MCP errors вместо утечки текста upstream', async () => {
    for (const errorResult of [
      { jsonrpc: '2.0', error: { code: 1, message: 'SECRET address' } },
      { result: { isError: true, content: [{ type: 'text', text: 'SECRET address' }] } },
      { result: { content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'SECRET address' }) }] } },
    ]) {
      const base = fixture();
      const fetchImpl = vi.fn(async (url: string | URL | RequestInfo, init?: RequestInit) => {
        const request = JSON.parse(String(init?.body)) as Request;
        if (request.method !== 'tools/call') return base.transport(url, init);
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: request.id, ...errorResult }));
      });
      const client = createLentaMcpClient({ fetchImpl: fetchImpl as typeof fetch });
      await expect(client.resolveStores('example')).rejects.toThrow('Лента сейчас не отвечает');
    }
  });

  it('ограничивает размер тела до JSON parsing', async () => {
    const client = createLentaMcpClient({ fetchImpl: (async () => new Response('x'.repeat(1_048_577))) as typeof fetch });
    await expect(client.resolveStores('example')).rejects.toBeInstanceOf(LentaUpstreamError);
  });

  it('не повторяет создание ссылки при сетевой ошибке', async () => {
    const base = fixture();
    const fetchImpl = vi.fn(async (url: string | URL | RequestInfo, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as Request;
      if (request.method === 'tools/call') throw new Error('SECRET');
      return base.transport(url, init);
    });
    const client = createLentaMcpClient({ fetchImpl: fetchImpl as typeof fetch });
    await expect(client.createCartLink([{ id: 1, quantity: 1 }])).rejects.toBeInstanceOf(LentaUpstreamError);
    expect(fetchImpl.mock.calls.filter(([, init]) => JSON.parse(String(init?.body)).method === 'tools/call')).toHaveLength(1);
  });

  it('останавливает зависшее чтение ответа по внешнему deadline', async () => {
    const base = fixture();
    const fetchImpl = vi.fn(async (url: string | URL | RequestInfo, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as Request;
      if (request.method === 'tools/call') return new Response(new ReadableStream({ start() {} }));
      return base.transport(url, init);
    });
    const client = createLentaMcpClient({ fetchImpl: fetchImpl as typeof fetch });
    const controller = new AbortController();
    const pending = client.resolveStores('example', controller.signal);
    const rejected = expect(pending).rejects.toBeInstanceOf(LentaUpstreamError);
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(3));
    controller.abort();
    await rejected;
  });
});
