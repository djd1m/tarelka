import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { LentaProduct, LentaQuoteResponse } from '@n4/shared';
import { buildLentaSelection, initialLentaOrderState, isSafeLentaUrl, LentaOrderPanel, LentaOrderView, postLenta, readLentaCart, readLentaQuote, readLentaStores, type LentaOrderState } from '../../apps/web/app/result/lenta-order';
import { ScanResultScreen, type ScanResultResponse } from '../../apps/web/app/result/result-screen';

const ITEMS = [{ label_ru: 'Сало', mass_g: 45 }, { label_ru: 'Хлебцы', mass_g: 20 }];
const STORE = { alias_id: 1342, name: 'ТК1342', address: 'Адрес магазина из ответа', format: 'super', distance: 1 };
const PRODUCT: LentaProduct = { id: 427418, name: 'Сало солёное', url: 'https://lenta.com/product/427418/', price: 304, price_regular: 320, price_type: 'card', stock: 5, package_label: '400 г', is_weight: true, weight_grams: 400, sale_limit: { min: 1, max: 5, step: 1 } };
const QUOTE: LentaQuoteResponse = { quote_id: 'quote-1', expires_at: '2099-12-02T18:00:00Z', store: STORE, lines: [{ index: 0, label: 'Сало', mass_g: 45, products: [PRODUCT], unavailable: false }, { index: 1, label: 'Хлебцы', mass_g: 20, products: [], unavailable: true }] };
const CHOICES: LentaOrderState['choices'] = { 0: { kind: 'product', productId: PRODUCT.id, quantity: '1' }, 1: { kind: 'skip' } };
function view(overrides: Partial<LentaOrderState> = {}): string {
  return renderToStaticMarkup(<LentaOrderView items={ITEMS} state={{ ...initialLentaOrderState(ITEMS), ...overrides }} onAction={() => {}} />);
}
function scan(overrides: Partial<ScanResultResponse> = {}): ScanResultResponse {
  return { scan_id: 'scan-1', status: 'done', items: [{ label_ru: 'сало', mass_g: 45, unmatched: true, food_item_id: null, source_snapshot: null, kcal: null, protein: null, fat: null, carb: null }], kcal_total: null, macros: { protein: 0, fat: 0, carb: 0 }, db_kcal_total: null, model_estimate_kcal: null, discrepancy_ratio: null, conflict_flag: false, conflict_choice: null, photo_url: null, ...overrides };
}

describe('shopping CTA and mobile flow surfaces', () => {
  it('keeps diary primary and share/order equal secondary, including an unmatched USDA label', () => {
    const html = renderToStaticMarkup(<ScanResultScreen scan={scan()} actions={{ onGoToDiary: () => {}, onShare: () => {} }} />);
    expect(html).toMatch(/btn--primary btn--wide result__cta-primary[^>]*>в дневник/);
    expect(html).toMatch(/btn--accent btn--wide[^>]*>поделиться/);
    expect(html).toMatch(/id="lenta-order-trigger" class="btn btn--accent btn--wide"[^>]*>заказать/);
    expect(html).not.toContain('Адрес для поиска магазина');
  });

  it.each([{ status: 'queued' }, { status: 'failed' }, { items: [] }])('does not offer shopping for an unfinished or empty result: %j', (overrides) => {
    expect(renderToStaticMarkup(<ScanResultScreen scan={scan(overrides)} />)).not.toContain('lenta-order-trigger');
  });

  it('opening the panel renders an explicit address/transfer decision without fetching', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      const html = renderToStaticMarkup(<LentaOrderPanel scanId="scan-1" items={ITEMS} onClose={() => {}} />);
      expect(html).toContain('Адрес для поиска магазина');
      expect(html).toContain('Разрешаю передать Ленте введённый адрес и выбранные названия');
      expect(html).toContain('Фотография, данные аккаунта и калорийность не передаются');
      expect(html).toMatch(/type="submit"[^>]*disabled=""/);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally { fetchSpy.mockRestore(); }
  });

  it('distinguishes no source items from no stores and from an actual failure', () => {
    const empty = renderToStaticMarkup(<LentaOrderPanel scanId="scan-1" items={[]} onClose={() => {}} />);
    expect(empty).toContain('нет продуктов для подбора');
    expect(empty).not.toContain('Найти магазины');
    expect(view({ step: 'stores', draft: { draft_id: 'd', expires_at: QUOTE.expires_at, items: [], stores: [] } })).toContain('доступных магазинов не найдено');
    expect(view({ error: 'Лента сейчас не отвечает.' })).toMatch(/role="alert"[^>]*>Лента сейчас не отвечает/);
  });

  it('does not silently select a store or SKU; unavailable lines require explicit skips', () => {
    const stores = view({ step: 'stores', draft: { draft_id: 'd', expires_at: QUOTE.expires_at, items: [], stores: [STORE] } });
    expect(stores).not.toMatch(/type="radio"[^>]*checked/);
    const products = view({ step: 'products', quote: QUOTE });
    expect(products).not.toMatch(/type="radio"[^>]*checked/);
    expect(products).toContain('400 г');
    expect(products).toContain('Цена по карте «Ленты»');
    expect(products).toContain('Подходящих доступных товаров не найдено');
    expect(products).toContain('Не добавлять эту позицию');
    expect(products).toContain('Масса съеденной порции не равна количеству для покупки');
  });

  it.each([
    ['super', 0, 'Супермаркет Лента', 'рядом'],
    ['hyper', 4496, 'Гипермаркет Лента', '4,5 км'],
    ['econom', 950, 'Лента Эконом', '950 м'],
    ['mm', null, 'Магазин Лента', null],
  ] as const)('shows a real store format and distance in metres: %s', (format, distance, title, distanceText) => {
    const html = view({ step: 'stores', draft: { draft_id: 'd', expires_at: QUOTE.expires_at, items: [], stores: [{ ...STORE, format, distance }] } });
    expect(html).toContain(title);
    expect(html).toContain(STORE.address);
    expect(html).not.toContain('ТК1342');
    if (distanceText) expect(html).toContain(distanceText);
  });

  describe('switching stores when no products matched', () => {
    const near = { ...STORE, alias_id: 23, address: 'Ближняя улица, 9', distance: 620 };
    const far = { ...STORE, alias_id: 84, address: 'Дальняя улица, 5', distance: 2700, format: 'hyper' };
    const draft = { draft_id: 'sample', expires_at: QUOTE.expires_at, stores: [far, STORE, near], items: [] };
    const quote = { ...QUOTE, lines: QUOTE.lines.map(line => ({ ...line, products: [], unavailable: true })) };

    it('offers real alternatives nearest first instead of disabled checkout and skip controls', () => {
      const html = view({ step: 'products', draft, quote });
      expect(html).toContain('Попробуйте другой магазин');
      expect(html).toContain(STORE.address);
      expect(html).toContain(near.address);
      expect(html).toContain(far.address);
      expect(html.indexOf(near.address)).toBeLessThan(html.indexOf(far.address));
      expect(html).toContain('620 м');
      expect(html).toContain('2,7 км');
      expect(html.match(/lenta-order__alternative"/g)).toHaveLength(2);
      expect(html).not.toMatch(/Проверить корзину|Не добавлять эту позицию|Выберите хотя бы один товар/);
    });

    it('does not send the user back to earlier empty stores', () => {
      const html = view({ step: 'products', draft, quote, emptyStoreIds: [near.alias_id] });
      expect(html).toContain(far.address);
      expect(html).not.toContain(near.address);
    });

    it('keeps a path to the address and ingredients when no more stores are available', () => {
      for (const stores of [[STORE], [near, STORE, far]]) {
        const html = view({ step: 'products', draft: { ...draft, stores }, quote, emptyStoreIds: [near.alias_id, far.alias_id] });
        expect(html).toContain('Изменить адрес или список');
        expect(html).not.toMatch(/Попробуйте другой магазин|lenta-order__alternative|Проверить корзину/);
      }
    });

    it('does not offer stale stores or show a false empty state on partial matches', () => {
      const expired = view({ step: 'products', draft, quote: { ...quote, expires_at: '2000-01-01T00:00:00Z' } });
      expect(expired).toContain('Подбор устарел');
      expect(expired).toContain('Обновить подбор');
      expect(expired).not.toContain(near.address);
      const partial = view({ step: 'products', draft, quote: QUOTE });
      expect(partial).toContain('Проверить корзину');
      expect(partial).not.toContain('Попробуйте другой магазин');
    });
  });

  it('accepts empty upstream package labels and displays the actual unit weight', () => {
    const quote = readLentaQuote({ ...QUOTE, lines: [{ ...QUOTE.lines[0]!, products: [{ ...PRODUCT, package_label: '' }] }] });
    const html = view({ step: 'products', quote });
    expect(html).toContain('400 г за единицу');
    expect(html).not.toContain('undefined');
  });

  it('review shows selected quantity, skips, public-link notice and final Lenta repricing', () => {
    const html = view({ step: 'review', quote: QUOTE, choices: CHOICES });
    expect(html).toContain('400 г × 1');
    expect(html).toContain('Не добавляем');
    expect(html).toContain('Список товаров будет доступен любому, у кого есть ссылка');
    expect(html).toContain('Лента уточнит адрес, наличие и итоговую стоимость');
    expect(html).toContain('не оформляет заказ и не списывает деньги');
    expect(html).not.toMatch(/<button[^>]*disabled[^>]*>Создать ссылку/);
  });

  it('expired quotes and already dispatched creates cannot be submitted again', () => {
    const expired = view({ step: 'review', quote: { ...QUOTE, expires_at: '2000-01-01T00:00:00Z' }, choices: CHOICES });
    expect(expired).toMatch(/<button[^>]*disabled[^>]*>Создать ссылку/);
    const uncertain = view({ step: 'review', quote: QUOTE, choices: CHOICES, cartAttempted: true, error: 'Лента могла создать ссылку, но ответ не получен.' });
    expect(uncertain).toMatch(/<button[^>]*disabled[^>]*>Запрос уже отправлен/);
    expect(uncertain).toContain('Начать новый подбор');
  });

  it('opens only a safe ordinary Lenta link, with a copy fallback', () => {
    const html = view({ step: 'link', url: 'https://lenta.com/basket/?share_id=abc' });
    expect(html).toContain('target="_blank" rel="noopener noreferrer"');
    expect(html).toContain('Скопировать ссылку');
    expect(view({ step: 'link', url: 'https://lenta.com.evil.example/' })).not.toContain('Открыть корзину');
    expect(view({ step: 'products', quote: { ...QUOTE, lines: [{ ...QUOTE.lines[0]!, label: '<img src=x onerror=alert(1)>' }] } })).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
});

describe('selection quantities preserve the storefront contract', () => {
  it('uses explicit purchase quanta rather than source mass, and includes explicit skipped indices', () => {
    expect(buildLentaSelection(QUOTE, CHOICES)).toEqual({ items: [{ item_index: 0, product_id: 427418, quantity: 1 }], skipped_indices: [1] });
    expect(buildLentaSelection(QUOTE, { 0: CHOICES[0] })).toBeNull();
    expect(buildLentaSelection(QUOTE, { 0: { kind: 'skip' }, 1: { kind: 'skip' } })).toBeNull();
  });

  it.each(['', '0', '-1', '1.5', 'Infinity', '6'])('rejects invalid quantity %j', (quantity) => {
    expect(buildLentaSelection(QUOTE, { ...CHOICES, 0: { kind: 'product', productId: PRODUCT.id, quantity } })).toBeNull();
  });

  it('checks min/max/step from zero, stock and aggregate quantities for duplicate SKUs', () => {
    const stepped: LentaQuoteResponse = { ...QUOTE, lines: [{ ...QUOTE.lines[0]!, products: [{ ...PRODUCT, sale_limit: { min: 2, max: 4, step: 2 } }] }] };
    expect(buildLentaSelection(stepped, { 0: { kind: 'product', productId: PRODUCT.id, quantity: '3' } })).toBeNull();
    expect(buildLentaSelection(stepped, { 0: { kind: 'product', productId: PRODUCT.id, quantity: '2' } })?.items[0]?.quantity).toBe(2);
    const duplicate: LentaQuoteResponse = { ...QUOTE, lines: [{ ...QUOTE.lines[0]! }, { ...QUOTE.lines[0]!, index: 1 }] };
    expect(buildLentaSelection(duplicate, { 0: { kind: 'product', productId: PRODUCT.id, quantity: '3' }, 1: { kind: 'product', productId: PRODUCT.id, quantity: '3' } })).toBeNull();
  });
});

describe('same-origin transport and external response handling', () => {
  it('posts the reviewed transfer only to the scan-scoped API and uses session credentials', async () => {
    const data = { draft_id: 'd', expires_at: QUOTE.expires_at, items: [], stores: [STORE] };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ data })));
    const body = { address: 'Город, улица, дом', selected_indices: [0], transfer_confirmed: true };
    expect(await postLenta('scan/1', 'stores', body, readLentaStores, new AbortController().signal, fetchImpl)).toEqual(data);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('/api/v1/scans/scan%2F1/lenta/stores');
    expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  });

  it('sanitizes backend errors and never displays upstream addresses or diagnostic messages', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ error: { code: 'lenta_unavailable', message: 'SECRET_ADDRESS_AND_UPSTREAM_DIAGNOSTIC' } }), { status: 503 }));
    await expect(postLenta('scan', 'stores', {}, readLentaStores, new AbortController().signal, fetchImpl)).rejects.toThrow('Лента сейчас не отвечает');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('a lost or malformed create response is uncertain, without any retry', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new Error('network failure'));
    await expect(postLenta('scan', 'cart-link', {}, readLentaCart, new AbortController().signal, fetchImpl)).rejects.toMatchObject({ code: 'outcome_unknown' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const malformed = vi.fn<typeof fetch>().mockResolvedValue(new Response('{"data":{"url":"https://evil.example/","status":"created"}}'));
    await expect(postLenta('scan', 'cart-link', {}, readLentaCart, new AbortController().signal, malformed)).rejects.toMatchObject({ code: 'outcome_unknown' });
    expect(malformed).toHaveBeenCalledTimes(1);
  });

  it('rejects malformed or oversized shopping responses', () => {
    expect(() => readLentaQuote({ ...QUOTE, lines: [...QUOTE.lines, QUOTE.lines[0]] })).toThrow();
    expect(() => readLentaQuote({ ...QUOTE, lines: [{ ...QUOTE.lines[0], products: [{ ...PRODUCT, stock: '5' }] }] })).toThrow();
    expect(() => readLentaStores({ draft_id: 'd', expires_at: 'invalid', items: [], stores: [] })).toThrow();
  });

  it.each(['http://lenta.com/basket/', 'https://lenta.com.evil.example/', 'https://evil.example/?next=lenta.com', 'https://user@lenta.com/basket/', 'https://lenta.com:444/basket/', 'javascript:alert(1)'])('rejects unsafe cart URL %s', (url) => {
    expect(isSafeLentaUrl(url)).toBe(false);
    expect(() => readLentaCart({ status: 'created', url })).toThrow();
  });
});
