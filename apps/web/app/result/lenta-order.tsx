'use client';

import { useEffect, useRef, useState } from 'react';
import { recordClientEvent } from '../analytics-client';
import type { LentaCartResponse, LentaCartSelection, LentaHub, LentaProduct, LentaQuoteResponse, LentaSourceItem, LentaStoresResponse } from '@n4/shared';

type SourceItem = { readonly label_ru: string; readonly mass_g: number };
type Choice = { readonly kind: 'product'; readonly productId: number; readonly quantity: string } | { readonly kind: 'skip' };
export interface LentaOrderState {
  readonly step: 'address' | 'stores' | 'products' | 'review' | 'link';
  readonly address: string;
  readonly selected: readonly number[];
  readonly transferConfirmed: boolean;
  readonly draft: LentaStoresResponse | null;
  readonly storeId: number | null;
  readonly emptyStoreIds: readonly number[];
  readonly quote: LentaQuoteResponse | null;
  readonly choices: Readonly<Record<number, Choice | undefined>>;
  readonly pending: 'stores' | 'products' | 'cart' | null;
  readonly error: string | null;
  readonly cartAttempted: boolean;
  readonly url: string | null;
  readonly copied: boolean;
}
type Action =
  | { readonly type: 'address' | 'quantity'; readonly value: string; readonly index?: number }
  | { readonly type: 'toggle-item' | 'skip'; readonly index: number }
  | { readonly type: 'transfer'; readonly value: boolean }
  | { readonly type: 'store' | 'try-store'; readonly id: number }
  | { readonly type: 'product'; readonly index: number; readonly id: number }
  | { readonly type: 'find-stores' | 'find-products' | 'review' | 'edit-products' | 'edit-store' | 'restart' | 'create' | 'copy' | 'close' | 'cart-open' };

export function initialLentaOrderState(items: readonly SourceItem[]): LentaOrderState {
  return { step: 'address', address: '', selected: items.map((_, index) => index), transferConfirmed: false, draft: null, storeId: null, emptyStoreIds: [], quote: null, choices: {}, pending: null, error: null, cartAttempted: false, url: null, copied: false };
}

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const id = (value: unknown): value is number => finite(value) && Number.isSafeInteger(value) && value > 0;
const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 2000;
const timestamp = (value: unknown): value is string => text(value) && Number.isFinite(Date.parse(value));
function isHub(value: unknown): value is LentaHub {
  return record(value) && id(value.alias_id) && text(value.name) && text(value.address) && text(value.format) && (value.distance === null || (finite(value.distance) && value.distance >= 0));
}
function isSourceItem(value: unknown): value is LentaSourceItem {
  return record(value) && finite(value.index) && Number.isSafeInteger(value.index) && value.index >= 0 && text(value.label) && finite(value.mass_g) && value.mass_g > 0;
}
function isProduct(value: unknown): value is LentaProduct {
  if (!record(value) || !record(value.sale_limit)) return false;
  const limit = value.sale_limit;
  return id(value.id) && text(value.name) && text(value.url) && finite(value.price) && value.price >= 0 && (value.price_regular === null || (finite(value.price_regular) && value.price_regular >= 0))
    && ['regular', 'card', 'promo'].includes(String(value.price_type)) && finite(value.stock) && value.stock >= 0 && typeof value.package_label === 'string' && value.package_label.length <= 200 && typeof value.is_weight === 'boolean'
    && (value.weight_grams === null || (finite(value.weight_grams) && value.weight_grams > 0)) && finite(limit.min) && limit.min >= 0 && finite(limit.max) && limit.max >= limit.min && finite(limit.step) && limit.step > 0;
}
export function readLentaStores(value: unknown): LentaStoresResponse {
  if (!record(value) || !text(value.draft_id) || !timestamp(value.expires_at) || !Array.isArray(value.items) || value.items.length > 12 || !value.items.every(isSourceItem) || !Array.isArray(value.stores) || value.stores.length > 100 || !value.stores.every(isHub)) throw new LentaOrderError('invalid_response');
  return { draft_id: value.draft_id, expires_at: value.expires_at, items: value.items, stores: value.stores };
}
export function readLentaQuote(value: unknown): LentaQuoteResponse {
  if (!record(value) || !text(value.quote_id) || !timestamp(value.expires_at) || !isHub(value.store) || !Array.isArray(value.lines) || value.lines.length === 0 || value.lines.length > 12) throw new LentaOrderError('invalid_response');
  const lines: LentaQuoteResponse['lines'][number][] = [];
  for (const line of value.lines) {
    if (!isSourceItem(line) || !record(line) || !Array.isArray(line.products) || line.products.length > 3 || !line.products.every(isProduct) || typeof line.unavailable !== 'boolean') throw new LentaOrderError('invalid_response');
    lines.push({ index: line.index, label: line.label, mass_g: line.mass_g, products: line.products, unavailable: line.unavailable });
  }
  if (new Set(lines.map((line) => line.index)).size !== lines.length) throw new LentaOrderError('invalid_response');
  return { quote_id: value.quote_id, expires_at: value.expires_at, store: value.store, lines };
}
export function isSafeLentaUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'lenta.com' && url.username === '' && url.password === '' && url.port === '';
  } catch { return false; }
}
export function readLentaCart(value: unknown): LentaCartResponse {
  if (!record(value) || !text(value.url) || !isSafeLentaUrl(value.url) || (value.status !== 'created' && value.status !== 'existing')) throw new LentaOrderError('invalid_response');
  return { url: value.url, status: value.status };
}
const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  unauthenticated: 'Сессия истекла. Обновите страницу результата.',
  not_found: 'Скан или подбор недоступен. Вернитесь к результату и начните заново.',
  not_done: 'Распознавание ещё не завершено. Вернитесь к результату.',
  stale_draft: 'Состав скана изменился или подбор устарел. Подберите товары заново.',
  quote_changed: 'Цена, фасовка или наличие изменились. Подберите товары заново.',
  in_progress: 'Создание ссылки уже выполняется. Повторно запрос не отправляем.',
  outcome_unknown: 'Лента могла создать ссылку, но ответ не получен. Этот запрос повторно не отправляем.',
  invalid_quantity: 'Проверьте количество, ограничения и наличие товаров.',
  invalid_request: 'Проверьте выбранные позиции и адрес.',
  shopping_busy: 'Слишком много запросов. Подождите немного и попробуйте снова.',
  lenta_unavailable: 'Лента сейчас не отвечает. Попробуйте позже.',
  invalid_response: 'Не удалось прочитать ответ сервиса. Попробуйте начать подбор заново.',
  network: 'Нет соединения. Проверьте сеть и попробуйте снова.',
};
export class LentaOrderError extends Error {
  constructor(readonly code: string) { super(ERROR_MESSAGES[code] ?? ERROR_MESSAGES.lenta_unavailable); }
}

/** Only same-origin API requests; unknown upstream error messages are never rendered. */
export async function postLenta<T>(scanId: string, route: 'stores' | 'products' | 'cart-link', body: unknown, parse: (value: unknown) => T, signal: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<T> {
  let response: Response;
  try {
    response = await fetchImpl(`/api/v1/scans/${encodeURIComponent(scanId)}/lenta/${route}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  } catch { throw new LentaOrderError(route === 'cart-link' ? 'outcome_unknown' : 'network'); }
  const envelope: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const code = record(envelope) && record(envelope.error) && typeof envelope.error.code === 'string' ? envelope.error.code : 'lenta_unavailable';
    throw new LentaOrderError(Object.hasOwn(ERROR_MESSAGES, code) ? code : 'lenta_unavailable');
  }
  if (!record(envelope)) throw new LentaOrderError(route === 'cart-link' ? 'outcome_unknown' : 'invalid_response');
  try { return parse(envelope.data); } catch { throw new LentaOrderError(route === 'cart-link' ? 'outcome_unknown' : 'invalid_response'); }
}

function quantityAllowed(product: LentaProduct, quantity: number): boolean {
  const { min, max, step } = product.sale_limit;
  return Number.isSafeInteger(quantity) && quantity > 0 && quantity >= min && quantity <= Math.min(max, product.stock) && quantity % step === 0;
}
export function buildLentaSelection(quote: LentaQuoteResponse, choices: LentaOrderState['choices']): { readonly items: LentaCartSelection[]; readonly skipped_indices: number[] } | null {
  const items: LentaCartSelection[] = [], skipped_indices: number[] = [];
  const totals = new Map<number, { product: LentaProduct; quantity: number }>();
  for (const line of quote.lines) {
    const choice = choices[line.index];
    if (!choice) return null;
    if (choice.kind === 'skip') { skipped_indices.push(line.index); continue; }
    const product = line.products.find((candidate) => candidate.id === choice.productId);
    const quantity = Number(choice.quantity);
    if (!product || !quantityAllowed(product, quantity)) return null;
    items.push({ item_index: line.index, product_id: product.id, quantity });
    const total = totals.get(product.id);
    totals.set(product.id, { product, quantity: (total?.quantity ?? 0) + quantity });
  }
  if (items.length === 0 || [...totals.values()].some(({ product, quantity }) => !quantityAllowed(product, quantity))) return null;
  return { items, skipped_indices };
}
const money = (value: number): string => new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 2 }).format(value);
const productPackage = (product: LentaProduct): string => product.package_label.trim() || (product.weight_grams !== null ? `${product.weight_grams} г за единицу` : product.is_weight ? 'Единица продажи' : '1 шт.');
const storeTitle = (store: LentaHub): string => ({ super: 'Супермаркет Лента', hyper: 'Гипермаркет Лента', econom: 'Лента Эконом' })[store.format as 'super' | 'hyper' | 'econom'] ?? 'Магазин Лента';
function storeDistance(store: LentaHub): string | null {
  if (store.distance === null) return null;
  if (store.distance === 0) return 'рядом';
  return store.distance >= 1000 ? `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(store.distance / 1000)} км` : `${Math.max(1, Math.round(store.distance))} м`;
}
function storesByDistance(draft: LentaStoresResponse | null): LentaHub[] {
  return [...(draft?.stores ?? [])].sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity) || a.alias_id - b.alias_id);
}
function noMatches(quote: LentaQuoteResponse): boolean {
  return quote.lines.every(line => line.products.length === 0);
}
function otherStores(state: LentaOrderState): LentaHub[] {
  return storesByDistance(state.draft).filter(store =>
    store.alias_id !== state.quote?.store.alias_id && !state.emptyStoreIds.includes(store.alias_id));
}
function needsNewSearch(state: LentaOrderState): boolean {
  return !state.draft || !state.quote || Math.min(Date.parse(state.draft.expires_at), Date.parse(state.quote.expires_at)) <= Date.now();
}

function quoteTotal(quote: LentaQuoteResponse, choices: LentaOrderState['choices']): number {
  return quote.lines.reduce((sum, line) => {
    const choice = choices[line.index];
    const product = choice?.kind === 'product' ? line.products.find((p) => p.id === choice.productId) : undefined;
    return sum + (product && choice?.kind === 'product' ? product.price * Number(choice.quantity) : 0);
  }, 0);
}

export function LentaOrderView({ items, state, onAction }: { readonly items: readonly SourceItem[]; readonly state: LentaOrderState; readonly onAction: (action: Action) => void }) {
  const busy = state.pending !== null;
  const quote = state.quote;
  const selection = quote ? buildLentaSelection(quote, state.choices) : null;
  const expired = quote !== null && Date.parse(quote.expires_at) <= Date.now();
  const empty = state.step === 'products' && quote !== null && noMatches(quote);
  const stale = empty && needsNewSearch(state);
  const alternatives = empty && !stale ? otherStores(state) : [];
  const emptyTitle = stale ? 'Подбор устарел' : alternatives.length ? 'Попробуйте другой магазин' : 'Товары не нашлись';
  const selectedStore = state.draft?.stores.find((store) => store.alias_id === state.storeId);
  return (
    <section className="lenta-order" aria-label="заказ в Ленте" aria-busy={busy}>
      <header className="lenta-order__header">
        <p className="lenta-order__eyebrow">Тарелка × Лента</p>
        <button type="button" className="btn btn--ghost" onClick={() => onAction({ type: 'close' })}>К результату</button>
      </header>
      <h2 tabIndex={-1}>{({ address: 'Что купить и где искать?', stores: 'Выберите магазин', products: empty ? emptyTitle : 'Выберите товары', review: 'Всё верно?', link: 'Ссылка на корзину готова' })[state.step]}</h2>
      {state.error !== null ? <p className="lenta-order__error" role="alert" tabIndex={-1}>{state.error}</p> : null}
      {busy ? <p className="lenta-order__notice" role="status">{state.pending === 'cart' ? 'Создаём ссылку…' : 'Ищем в Ленте…'} Это может занять до 40 секунд.</p> : null}
      {items.length === 0 ? <p>В этом результате нет продуктов для подбора. Вернитесь к результату скана.</p> : null}
      {state.step === 'address' && items.length > 0 ? <form onSubmit={(event) => { event.preventDefault(); onAction({ type: 'find-stores' }); }}>
        <fieldset disabled={busy} className="lenta-order__fieldset">
          <legend>Выберите позиции для покупки</legend>
          {items.map((item, index) => <label className="lenta-order__check" key={index}><input type="checkbox" checked={state.selected.includes(index)} onChange={() => onAction({ type: 'toggle-item', index })} /><span>{item.label_ru}<small>На тарелке: {item.mass_g} г</small></span></label>)}
          <label className="lenta-order__address">Адрес для поиска магазина<input type="text" autoComplete="off" maxLength={500} required value={state.address} onChange={(event) => onAction({ type: 'address', value: event.target.value })} placeholder="Город, улица, дом" /></label>
          <p className="lenta-order__notice">По адресу найдём доступные магазины. Магазин и товары выберете вы. Адрес используем только для этого подбора.</p>
          <label className="lenta-order__check lenta-order__transfer"><input type="checkbox" checked={state.transferConfirmed} onChange={(event) => onAction({ type: 'transfer', value: event.target.checked })} /><span>Разрешаю передать Ленте введённый адрес и выбранные названия для подбора товаров.</span></label>
          <p className="lenta-order__notice">Фотография, данные аккаунта и калорийность не передаются. <a href="/legal/privacy" target="_blank" rel="noopener noreferrer">Политика конфиденциальности</a></p>
          <button type="submit" className="btn btn--primary btn--wide" disabled={busy || !state.transferConfirmed || state.address.trim().length < 5 || state.selected.length === 0 || state.selected.length > 12}>Найти магазины</button>
        </fieldset>
      </form> : null}
      {state.step === 'stores' ? <div className="lenta-order__stack">
        <p>Магазины по вашему адресу. Сначала ближайшие, если Лента передала расстояние.</p>
        {state.draft?.stores.length === 0 ? <p role="status">По этому адресу доступных магазинов не найдено. Попробуйте другой адрес.</p> : null}
        <fieldset disabled={busy} className="lenta-order__fieldset"><legend>Магазин для подбора</legend>{storesByDistance(state.draft).map((store) => <label className="lenta-order__option" key={store.alias_id}><input type="radio" name="lenta-store" checked={state.storeId === store.alias_id} onChange={() => onAction({ type: 'store', id: store.alias_id })} /><span><strong>{storeTitle(store)}</strong><small>{store.address}</small>{storeDistance(store) !== null ? <small>{storeDistance(store)}</small> : null}</span></label>)}</fieldset>
        <button type="button" className="btn btn--primary btn--wide" disabled={busy || !selectedStore} onClick={() => onAction({ type: 'find-products' })}>Подобрать товары</button>
        <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => onAction({ type: 'restart' })}>Изменить адрес или список</button>
      </div> : null}
      {empty && quote ? <div className="lenta-order__stack">
        {stale ? <p>Обновите список магазинов. Адрес и выбранные продукты сохранятся.</p> : <>
          <p className="lenta-order__notice">Не удалось подобрать товары в магазине по адресу {quote.store.address}.</p>
          {alternatives.length > 0 ? <>
            <p>Выберите магазин, чтобы повторить поиск по вашему списку.</p>
            {alternatives.map(store => (
              <button type="button" className="lenta-order__alternative" key={store.alias_id} disabled={busy}
                onClick={() => onAction({ type: 'try-store', id: store.alias_id })}>
                <span><strong>{storeTitle(store)}</strong>
                  {storeDistance(store) !== null ? <small>{storeDistance(store)}</small> : null}
                </span>
                <span>{store.address}</span>
                <svg aria-hidden="true" viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor"
                  strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>
              </button>
            ))}
          </> : <p>Других магазинов для поиска нет. Попробуйте изменить адрес или список продуктов.</p>}
        </>}
        <button type="button" className={alternatives.length ? 'btn btn--ghost' : 'btn btn--primary btn--wide'}
          disabled={busy} onClick={() => onAction({ type: 'restart' })}>
          {stale ? 'Обновить подбор' : 'Изменить адрес или список'}
        </button>
      </div> : null}
      {state.step === 'products' && quote && !empty ? <div className="lenta-order__stack">
        <p className="lenta-order__store"><strong>{storeTitle(quote.store)}</strong><span>{quote.store.address}</span>{storeDistance(quote.store) !== null ? <span>{storeDistance(quote.store)}</span> : null}</p>
        <p>Выберите конкретный товар для каждой позиции или пропустите её.</p>
        {quote.lines.map((line) => <fieldset disabled={busy} key={line.index} className="lenta-order__fieldset lenta-order__line"><legend>{line.label}</legend>
          <p className="lenta-order__notice">На тарелке: {line.mass_g} г. Для покупки укажите количество фасовок.</p>
          {line.unavailable || line.products.length === 0 ? <p role="status">Подходящих доступных товаров не найдено. Можно пропустить позицию или изменить подбор.</p> : null}
          {line.products.map((product) => {
            const choice = state.choices[line.index]; const picked = choice?.kind === 'product' && choice.productId === product.id;
            return <div key={product.id} className="lenta-order__product"><label className="lenta-order__option"><input type="radio" name={`lenta-line-${line.index}`} disabled={product.stock <= 0} checked={picked} onChange={() => onAction({ type: 'product', index: line.index, id: product.id })} /><span><strong>{product.name}</strong><small>{productPackage(product)}</small><span className="lenta-order__price">{money(product.price)}{product.price_regular !== null && product.price_regular > product.price ? <del>{money(product.price_regular)}</del> : null}</span><small>{product.price_type === 'card' ? 'Цена по карте «Ленты»' : product.price_type === 'promo' ? 'Акционная цена' : 'Обычная цена'} · {product.stock > 0 ? 'Есть в наличии' : 'Нет в наличии'}</small></span></label>
              {picked && choice?.kind === 'product' ? <label className="lenta-order__quantity">Количество {product.is_weight ? 'фасовок / единиц продажи' : 'упаковок / штук'}<input type="number" inputMode="numeric" min={Math.max(1, product.sale_limit.min)} max={Math.min(product.sale_limit.max, product.stock)} step={product.sale_limit.step} value={choice.quantity} onChange={(event) => onAction({ type: 'quantity', index: line.index, value: event.target.value })} aria-invalid={!quantityAllowed(product, Number(choice.quantity))} /><small>От {Math.max(1, product.sale_limit.min)} до {Math.min(product.sale_limit.max, product.stock)}, шаг {product.sale_limit.step}. {product.weight_grams !== null ? `Одна единица: ${product.weight_grams} г.` : ''}</small>{!quantityAllowed(product, Number(choice.quantity)) ? <small className="lenta-order__error">Укажите допустимое целое количество.</small> : null}</label> : null}
            </div>;
          })}
          <label className="lenta-order__check"><input type="radio" name={`lenta-line-${line.index}`} checked={state.choices[line.index]?.kind === 'skip'} onChange={() => onAction({ type: 'skip', index: line.index })} /><span>Не добавлять эту позицию</span></label>
        </fieldset>)}
        <p className="lenta-order__notice">Масса съеденной порции не равна количеству для покупки. Повторяющиеся товары учитываются вместе при проверке наличия.</p>
        {!selection ? <p className="lenta-order__notice">Выберите хотя бы один товар, проверьте количество и явно пропустите остальные позиции.</p> : null}
        {expired ? <p className="lenta-order__error" role="alert">Подбор устарел. Обновите товары.</p> : null}
        <button type="button" className="btn btn--primary btn--wide" disabled={busy || !selection || expired} onClick={() => onAction({ type: 'review' })}>Проверить корзину</button>
        <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => onAction({ type: 'edit-store' })}>Изменить магазин</button>
      </div> : null}
      {state.step === 'review' && quote ? <div className="lenta-order__stack">
        <p className="lenta-order__store"><strong>{storeTitle(quote.store)}</strong><span>{quote.store.address}</span>{storeDistance(quote.store) !== null ? <span>{storeDistance(quote.store)}</span> : null}</p>
        <ul className="lenta-order__review">{quote.lines.map((line) => {
          const choice = state.choices[line.index]; const product = choice?.kind === 'product' ? line.products.find((p) => p.id === choice.productId) : undefined;
          return <li key={line.index}><strong>{line.label}</strong>{product && choice?.kind === 'product' ? <><span>{product.name}</span><span>{productPackage(product)} × {choice.quantity} · {money(product.price * Number(choice.quantity))}</span>{product.price_type === 'card' ? <small>Цена по карте «Ленты»</small> : null}</> : <span>Не добавляем</span>}</li>;
        })}</ul>
        {selection ? <p className="lenta-order__total">Ориентировочная сумма <strong>{money(quoteTotal(quote, state.choices))}</strong></p> : null}
        <p className="lenta-order__disclosure">Список товаров будет доступен любому, у кого есть ссылка. Адрес и фото в ссылку не включаем.</p>
        <p className="lenta-order__notice">Лента уточнит адрес, наличие и итоговую стоимость. Создание ссылки не оформляет заказ и не списывает деньги.</p>
        {expired ? <p className="lenta-order__error" role="alert">Подбор устарел. Начните заново.</p> : null}
        <button type="button" className="btn btn--primary btn--wide" disabled={busy || !selection || expired || state.cartAttempted} onClick={() => onAction({ type: 'create' })}>{state.cartAttempted ? 'Запрос уже отправлен' : 'Создать ссылку'}</button>
        {state.cartAttempted && !busy ? <button type="button" className="btn btn--ghost" onClick={() => onAction({ type: 'restart' })}>Начать новый подбор</button> : <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => onAction({ type: 'edit-products' })}>Изменить товары</button>}
      </div> : null}
      {state.step === 'link' && state.url && isSafeLentaUrl(state.url) ? <div className="lenta-order__stack">
        <p>Выбранные товары собраны в отдельный список с предложением добавить их в корзину.</p>
        <a className="btn btn--primary btn--wide" href={state.url} target="_blank" rel="noopener noreferrer" onClick={() => onAction({ type: 'cart-open' })}>Открыть корзину в Ленте</a>
        <button type="button" className="btn btn--accent btn--wide" onClick={() => onAction({ type: 'copy' })}>{state.copied ? 'Ссылка скопирована' : 'Скопировать ссылку'}</button>
        <a className="lenta-order__url" href={state.url} target="_blank" rel="noopener noreferrer" onClick={() => onAction({ type: 'cart-open' })}>{state.url}</a>
        <p className="lenta-order__notice">Список доступен по ссылке. Адрес, наличие и цена будут проверены в Ленте перед оформлением.</p>
      </div> : null}
    </section>
  );
}

const REQUEST_TIMEOUT_MS = 40_000;
export function LentaOrderPanel({ scanId, items, onClose }: { readonly scanId: string; readonly items: readonly SourceItem[]; readonly onClose: () => void }) {
  useEffect(() => { recordClientEvent('lenta_open', scanId); }, [scanId]);
  const [state, setState] = useState<LentaOrderState>(() => initialLentaOrderState(items));
  const active = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const cartSent = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => () => { generation.current += 1; active.current?.abort(); }, []);
  useEffect(() => { root.current?.querySelector('h2')?.focus(); }, [state.step, state.quote?.quote_id]);
  useEffect(() => { if (state.error) root.current?.querySelector<HTMLElement>('[role="alert"]')?.focus(); }, [state.error]);

  const invalidate = (): void => { generation.current += 1; active.current?.abort(); active.current = null; cartSent.current = false; };
  const restart = (): void => { invalidate(); setState({ ...initialLentaOrderState(items), address: state.address, selected: state.selected }); };
  const run = async <T,>(kind: 'stores' | 'products' | 'cart', route: 'stores' | 'products' | 'cart-link', body: unknown, parse: (value: unknown) => T, success: (current: LentaOrderState, result: T) => LentaOrderState): Promise<void> => {
    if (active.current) return;
    const controller = new AbortController(); active.current = controller; const requestGeneration = ++generation.current;
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    setState((current) => ({ ...current, pending: kind, error: null, cartAttempted: kind === 'cart' || current.cartAttempted }));
    try {
      const result = await postLenta(scanId, route, body, parse, controller.signal);
      if (requestGeneration === generation.current) setState((current) => success({ ...current, pending: null }, result));
    } catch (error) {
      if (requestGeneration !== generation.current) return;
      if (kind === 'products' && state.quote && noMatches(state.quote) && error instanceof LentaOrderError &&
          (error.code === 'stale_draft' || error.code === 'not_found')) {
        setState(current => ({ ...current, pending: null, draft: null, error: null }));
      } else {
        setState(current => ({ ...current, pending: null, error: error instanceof LentaOrderError ? error.message : ERROR_MESSAGES.lenta_unavailable ?? 'Подбор недоступен.' }));
      }
    } finally { clearTimeout(timeout); if (active.current === controller) active.current = null; }
  };
  const act = (action: Action): void => {
    if (action.type === 'cart-open') { recordClientEvent('lenta_cart_open', scanId); return; }
    if (action.type === 'close') { invalidate(); onClose(); return; }
    if (action.type === 'restart') { restart(); return; }
    if (state.pending !== null || active.current) return;
    switch (action.type) {
      case 'address': invalidate(); setState((current) => ({ ...current, address: action.value, transferConfirmed: false, draft: null, quote: null, storeId: null, choices: {}, url: null })); break;
      case 'toggle-item': invalidate(); setState((current) => ({ ...current, selected: current.selected.includes(action.index) ? current.selected.filter((index) => index !== action.index) : [...current.selected, action.index].sort((a, b) => a - b), transferConfirmed: false, draft: null, quote: null, choices: {}, url: null })); break;
      case 'transfer': setState((current) => ({ ...current, transferConfirmed: action.value })); break;
      case 'store': setState((current) => ({ ...current, storeId: action.id, quote: null, choices: {}, url: null, cartAttempted: false })); cartSent.current = false; break;
      case 'product': {
        const product = state.quote?.lines.find((line) => line.index === action.index)?.products.find((p) => p.id === action.id);
        if (product && product.stock > 0) setState((current) => ({ ...current, choices: { ...current.choices, [action.index]: { kind: 'product', productId: action.id, quantity: String(Math.max(1, Math.ceil(product.sale_limit.min))) } }, url: null }));
        break;
      }
      case 'quantity': if (action.index !== undefined) { const choice = state.choices[action.index]; if (choice?.kind === 'product') setState((current) => ({ ...current, choices: { ...current.choices, [action.index as number]: { ...choice, quantity: action.value } }, url: null })); } break;
      case 'skip': setState((current) => ({ ...current, choices: { ...current.choices, [action.index]: { kind: 'skip' } }, url: null })); break;
      case 'find-stores':
        if (!state.transferConfirmed || state.address.trim().length < 5 || state.selected.length === 0 || state.selected.length > 12) return;
        void run('stores', 'stores', { address: state.address.trim(), selected_indices: state.selected, transfer_confirmed: true }, readLentaStores, (current, draft) => ({ ...current, step: 'stores', draft, storeId: null, emptyStoreIds: [], quote: null, choices: {}, url: null })); break;
      case 'try-store':
      case 'find-products': {
        if (action.type === 'try-store') {
          if (state.step !== 'products' || !state.quote || !noMatches(state.quote)) return;
          if (needsNewSearch(state)) { restart(); return; }
          if (!otherStores(state).some(store => store.alias_id === action.id)) return;
        }
        const storeId = action.type === 'try-store' ? action.id : state.storeId;
        if (!state.draft || storeId === null || !state.draft.stores.some(store => store.alias_id === storeId)) return;
        void run('products', 'products', { draft_id: state.draft.draft_id, store_id: storeId }, value => {
          const quote = readLentaQuote(value);
          if (quote.store.alias_id !== storeId) throw new LentaOrderError('invalid_response');
          return quote;
        }, (current, quote) => ({
          ...current, step: 'products', storeId, quote, choices: {}, url: null, cartAttempted: false,
          emptyStoreIds: noMatches(quote) && !current.emptyStoreIds.includes(storeId)
            ? [...current.emptyStoreIds, storeId] : current.emptyStoreIds,
        }));
        break;
      }
      case 'review': if (state.quote && buildLentaSelection(state.quote, state.choices)) setState((current) => ({ ...current, step: 'review', error: null })); break;
      case 'edit-products': if (!state.cartAttempted) setState((current) => ({ ...current, step: 'products', error: null })); break;
      case 'edit-store': invalidate(); setState((current) => ({ ...current, step: 'stores', quote: null, storeId: null, choices: {}, url: null, error: null, cartAttempted: false })); break;
      case 'create': {
        if (!state.quote || cartSent.current) return;
        if (Date.parse(state.quote.expires_at) <= Date.now()) { setState((current) => ({ ...current, error: ERROR_MESSAGES.stale_draft ?? 'Подбор устарел.' })); return; }
        const selection = buildLentaSelection(state.quote, state.choices); if (!selection) return;
        let operationId: string;
        try { operationId = crypto.randomUUID(); } catch { setState((current) => ({ ...current, error: 'Не удалось подготовить запрос. Обновите страницу в современном браузере.' })); return; }
        cartSent.current = true;
        void run('cart', 'cart-link', { quote_id: state.quote.quote_id, operation_id: operationId, confirmed: true, ...selection }, readLentaCart, (current, result) => ({ ...current, step: 'link', url: result.url, copied: false })); break;
      }
      case 'copy':
        if (state.url && isSafeLentaUrl(state.url)) void (async () => {
          try {
            if (!navigator.clipboard) throw new Error('clipboard_unavailable');
            await navigator.clipboard.writeText(state.url as string);
            setState((current) => ({ ...current, copied: true }));
          } catch { setState((current) => ({ ...current, error: 'Не удалось скопировать ссылку. Нажмите и удерживайте её, чтобы скопировать вручную.' })); }
        })();
        break;
    }
  };
  return <div ref={root}><LentaOrderView items={items} state={state} onAction={act} /></div>;
}
