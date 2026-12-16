import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbPool } from '@n4/db';
import { createLogger, type LentaProduct, type LentaQuoteResponse, type LentaStoresResponse } from '@n4/shared';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildServer } from '../../apps/api/src/server.js';
import { generateSessionToken, hashSessionToken, SESSION_COOKIE_NAME } from '../../apps/api/src/session/create-device-session.js';
import { migratedPool, truncateAll } from '../helpers/db.js';
import { testApiConfig } from '../helpers/config.js';

let pool: DbPool;
let app: FastifyInstance;
let logs: string[];
const hub = { alias_id: 1342, name: 'Лента', address: 'Адрес магазина', format: 'super', distance: 300 };
const ADDRESS = 'Приватный адрес пользователя, Москва 123';
const product = (id: number, extra: Partial<LentaProduct> = {}): LentaProduct => ({ id, name: `Товар ${id}`, url: `https://lenta.com/product/${id}/`, price: 304, price_regular: 350, price_type: 'card', stock: 43, package_label: '400 г', is_weight: true, weight_grams: 400, sale_limit: { min: 1, max: 43, step: 1 }, ...extra });
function gateway() {
  return {
    resolveStores: vi.fn(async (_address: string, _signal?: AbortSignal) => [structuredClone(hub)]),
    searchProducts: vi.fn(async (query: string, _store: number, _signal?: AbortSignal) => [product(query === 'Сыр' ? 1 : 2)]),
    getProduct: vi.fn(async (id: number, _store: number, _signal?: AbortSignal) => product(id)),
    createCartLink: vi.fn(async (_items: readonly { id: number; quantity: number }[], _signal?: AbortSignal) => 'https://lenta.com/basket/?share_id=public'),
    userProfile: vi.fn(() => { throw new Error('Profile must never be requested'); }),
  };
}
let lenta: ReturnType<typeof gateway>;

beforeAll(async () => { pool = await migratedPool('n4-tests-lenta-shopping'); }, 60_000);
beforeEach(async () => {
  await truncateAll(pool); logs = []; lenta = gateway();
  app = buildServer({ pool, lenta, config: testApiConfig({ rateLimits: { mutatePerMinute: 1000, readPerMinute: 1000 } }), logger: createLogger({ service: 'api-test', sink: (line) => { logs.push(line); } }) });
  await app.ready();
});
afterEach(async () => { await app.close(); });
afterAll(async () => { await pool.end(); });

async function session(accountId?: string) {
  const token = generateSessionToken();
  const result = await pool.query<{ id: string }>(`INSERT INTO device_session(cookie_token_hash,ip_prefix,anonymous_diary_expires_at,account_id) VALUES($1,'203.0.113.0/24',now()+interval '7 days',$2) RETURNING id`, [hashSessionToken(token), accountId ?? null]);
  return { id: result.rows[0]!.id, cookie: `${SESSION_COOKIE_NAME}=${token}` };
}
async function account() {
  const result = await pool.query<{ id: string }>(`INSERT INTO account(telegram_user_id,status) VALUES($1,'active') RETURNING id`, [`test-${randomUUID()}`]);
  return result.rows[0]!.id;
}
async function scan(owner: { id: string }, status = 'done') {
  const item = (label: string, mass: number) => ({ label_ru: label, mass_g: mass, original_mass_g: mass, candidates: [], food_item_id: randomUUID(), unmatched: false,
    source_snapshot: { source: 'USDA-FDC', source_id: 'test-food', name_en: 'test', kcal_per_100g: 200, protein_per_100g: 10, fat_per_100g: 8, carb_per_100g: 20, portion_g: mass, import_snapshot_date: '2026-04-30' }, kcal: mass * 2, protein: mass / 10, fat: mass * .08, carb: mass / 5 });
  const result = await pool.query<{ id: string }>(
    `INSERT INTO recognition(device_session_id,account_id,status,items,confidence,db_kcal_total,finished_at)
     SELECT id,account_id,$2::recognition_status,$3::jsonb,0.9,150,now() FROM device_session WHERE id=$1 RETURNING id`,
    [owner.id, status, JSON.stringify([item('Сыр', 50), item('Сало', 25)])],
  );
  return result.rows[0]!.id;
}
function post(id: string, action: string, cookie: string | undefined, payload: unknown) {
  return app.inject({ method: 'POST', url: `/api/v1/scans/${id}/lenta/${action}`, headers: cookie ? { cookie } : {}, payload: payload as Record<string, unknown> });
}
async function draft(id: string, cookie: string, selected = [0, 1]) {
  const response = await post(id, 'stores', cookie, { address: ADDRESS, selected_indices: selected, transfer_confirmed: true });
  expect(response.statusCode).toBe(200);
  return response.json().data as LentaStoresResponse;
}
async function quote(id: string, cookie: string, selected = [0, 1]) {
  const d = await draft(id, cookie, selected);
  const response = await post(id, 'products', cookie, { draft_id: d.draft_id, store_id: hub.alias_id });
  expect(response.statusCode).toBe(200);
  return response.json().data as LentaQuoteResponse;
}
function cart(q: LentaQuoteResponse) {
  return { quote_id: q.quote_id, operation_id: randomUUID(), confirmed: true, items: q.lines.map((l) => ({ item_index: l.index, product_id: l.products[0]!.id, quantity: 1 })), skipped_indices: [] as number[] };
}
function errorCode(response: Awaited<ReturnType<typeof post>>) { return response.json().error?.code; }

async function correction(id: string, cookie: string, body: Record<string, unknown>) {
  const result = await app.inject({ method: 'POST', url: `/api/v1/scans/${id}/correct`, headers: { cookie }, payload: body });
  expect(result.statusCode).toBe(200);
}

describe('Lenta shopping HTTP + real PostgreSQL boundaries', () => {
  it('requires a valid device session; foreign, absent and malformed scans are indistinguishable and never call MCP', async () => {
    const owner = await session(); const other = await session(); const id = await scan(owner);
    expect((await post(id, 'stores', undefined, {})).statusCode).toBe(401);
    expect((await post(id, 'stores', `${SESSION_COOKIE_NAME}=unknown`, {})).statusCode).toBe(401);
    const responses = await Promise.all([post(id, 'stores', other.cookie, {}), post(randomUUID(), 'stores', owner.cookie, {}), post('bad-uuid', 'stores', owner.cookie, {})]);
    responses.forEach((r) => { expect(r.statusCode).toBe(404); expect(errorCode(r)).toBe('not_found'); });
    expect(lenta.resolveStores).not.toHaveBeenCalled();
  });

  it('lets a second session of the owner shop independently but never carry over a draft or quote', async () => {
    const a = await account(); const first = await session(a); const second = await session(a); const id = await scan(first);
    const d = await draft(id, first.cookie, [0]);
    const choose = { draft_id: d.draft_id, store_id: hub.alias_id };
    expect((await post(id, 'products', second.cookie, choose)).statusCode).toBe(404);
    expect(lenta.searchProducts).not.toHaveBeenCalled();
    const firstOffer = await post(id, 'products', first.cookie, choose);
    expect(firstOffer.statusCode).toBe(200);
    const request = cart(firstOffer.json().data);
    expect((await post(id, 'cart-link', second.cookie, request)).statusCode).toBe(404);
    expect(lenta.getProduct).not.toHaveBeenCalled();
    expect(lenta.createCartLink).not.toHaveBeenCalled();
    const secondOffer = await quote(id, second.cookie, [1]);
    const result = await post(id, 'cart-link', second.cookie, cart(secondOffer));
    expect(result.statusCode).toBe(200);
    expect(lenta.createCartLink.mock.calls.map(([items]) => items)).toEqual([[{ id: 2, quantity: 1 }]]);
  });

  it('rejects a foreign account, logout and account switch on the uploader device before MCP', async () => {
    const a = await account(); const b = await account();
    const first = await session(a); const second = await session(a); const foreign = await session(b);
    const id = await scan(first);
    const payload = { address: ADDRESS, selected_indices: [0], transfer_confirmed: true, account_id: a };
    expect((await post(id, 'stores', foreign.cookie, payload)).statusCode).toBe(404);
    for (const actor of [null, b]) {
      await pool.query('UPDATE device_session SET account_id=$1 WHERE id=$2', [actor, first.id]);
      expect((await post(id, 'stores', first.cookie, payload)).statusCode).toBe(404);
    }
    expect(lenta.resolveStores).not.toHaveBeenCalled();
    // The scan's account owner still has access after another user signs in on the uploader device.
    await draft(id, second.cookie);
  });

  it('isolates an anonymous shopping draft when login links the scan to an account on the same device', async () => {
    const first = await session(); const id = await scan(first); const d = await draft(id, first.cookie);
    const a = await account();
    await pool.query('UPDATE device_session SET account_id=$1 WHERE id=$2', [a, first.id]);
    await pool.query('UPDATE recognition SET account_id=$1 WHERE id=$2', [a, id]);
    const result = await post(id, 'products', first.cookie, { draft_id: d.draft_id, store_id: hub.alias_id });
    expect(result.statusCode).toBe(404);
    expect(lenta.searchProducts).not.toHaveBeenCalled();
  });

  it('rechecks the requesting session before cart creation if it logs out during the product lookup', async () => {
    const a = await account(); const first = await session(a); const second = await session(a); const id = await scan(first);
    const q = await quote(id, second.cookie, [0]);
    lenta.getProduct.mockImplementationOnce(async (sku) => {
      await pool.query('UPDATE device_session SET account_id=NULL WHERE id=$1', [second.id]);
      return product(sku);
    });
    const result = await post(id, 'cart-link', second.cookie, cart(q));
    expect(result.statusCode).toBe(404);
    expect(lenta.createCartLink).not.toHaveBeenCalled();
  });

  it('does not send queued product names after the shopping device signs out', async () => {
    const owner = await session(await account()); const id = await scan(owner);
    await pool.query('UPDATE recognition SET items=items||items WHERE id=$1', [id]);
    const d = await draft(id, owner.cookie, [0, 1, 2, 3]);
    let release!: () => void;
    const wait = new Promise<void>((resolve) => { release = resolve; });
    lenta.searchProducts.mockImplementation(async () => { await wait; return [product(1)]; });
    const pending = post(id, 'products', owner.cookie, { draft_id: d.draft_id, store_id: hub.alias_id });
    await vi.waitFor(() => expect(lenta.searchProducts).toHaveBeenCalledTimes(3));
    await pool.query('UPDATE device_session SET account_id=NULL WHERE id=$1', [owner.id]);
    release();
    expect((await pending).statusCode).toBe(404);
    expect(lenta.searchProducts).toHaveBeenCalledTimes(3);
  });

  it('withholds the URL on account switch during creation and never repeats the external mutation', async () => {
    const a = await account(); const b = await account(); const owner = await session(a); const id = await scan(owner);
    const body = cart(await quote(id, owner.cookie, [0]));
    const url = 'https://lenta.com/basket/?share_id=private';
    lenta.createCartLink.mockImplementationOnce(async () => {
      await pool.query('UPDATE device_session SET account_id=$1 WHERE id=$2', [b, owner.id]);
      return url;
    });
    const result = await post(id, 'cart-link', owner.cookie, body);
    expect(result.statusCode).toBe(404);
    expect(result.body).not.toContain(url);
    await pool.query('UPDATE device_session SET account_id=$1 WHERE id=$2', [a, owner.id]);
    const replay = await post(id, 'cart-link', owner.cookie, body);
    expect(replay.json().data).toEqual({ url, status: 'existing' });
    expect(lenta.createCartLink).toHaveBeenCalledTimes(1);
  });

  it.each(['queued', 'failed'])('rejects owned non-finished scan %s before MCP', async (status) => {
    const owner = await session(); const id = await scan(owner, status);
    const response = await post(id, 'stores', owner.cookie, {});
    expect(response.statusCode).toBe(409); expect(errorCode(response)).toBe('not_done'); expect(lenta.resolveStores).not.toHaveBeenCalled();
  });

  it('refuses an erasing account with an otherwise valid scan and session', async () => {
    const a = await account(); const owner = await session(a); const id = await scan(owner);
    await pool.query(`UPDATE account SET status='erasing' WHERE id=$1`, [a]);
    expect((await post(id, 'stores', owner.cookie, {})).statusCode).toBe(403);
    expect(lenta.resolveStores).not.toHaveBeenCalled();
  });

  it('sends only server-owned names/address and ID quantities; does not mutate food data, diary, cards or payment state', async () => {
    const owner = await session(); const id = await scan(owner);
    const before = (await pool.query('SELECT row_to_json(r) AS row FROM recognition r WHERE id=$1', [id])).rows[0]!.row;
    const q = await quote(id, owner.cookie); const body = cart(q);
    const response = await post(id, 'cart-link', owner.cookie, { ...body, email: 'must-not-leak@example.invalid', photo_url: 'private-photo', nutrients: { kcal: 9999 } });
    expect(response.statusCode).toBe(200); expect(response.json().data).toEqual({ url: 'https://lenta.com/basket/?share_id=public', status: 'created' });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(lenta.resolveStores.mock.calls[0]![0]).toBe(ADDRESS);
    expect(lenta.searchProducts.mock.calls.map((c) => c.slice(0, 2))).toEqual([['Сыр', 1342], ['Сало', 1342]]);
    expect(lenta.createCartLink.mock.calls[0]![0]).toEqual([{ id: 1, quantity: 1 }, { id: 2, quantity: 1 }]);
    expect(lenta.userProfile).not.toHaveBeenCalled();
    expect((await pool.query('SELECT row_to_json(r) AS row FROM recognition r WHERE id=$1', [id])).rows[0]!.row).toEqual(before);
    for (const table of ['diary_entry', 'share_card', 'payment_intent', 'payment']) expect((await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]!.n).toBe(0);
    expect(logs.join('\n')).not.toContain(ADDRESS); expect(logs.join('\n')).not.toContain('must-not-leak');
    expect((await pool.query(`SELECT type FROM service_event ORDER BY type`)).rows.map((row) => row.type)).toEqual(['lenta_cart_ready', 'lenta_products_ready', 'lenta_stores_ready']);
  });
  it('does not count empty store/product results as available offers', async () => {
    const owner = await session(); const id = await scan(owner);
    lenta.resolveStores.mockResolvedValueOnce([]);
    expect((await post(id, 'stores', owner.cookie, { address: ADDRESS, selected_indices: [0], transfer_confirmed: true })).statusCode).toBe(200);
    expect(Number((await pool.query(`SELECT count(*) FROM service_event`)).rows[0]!.count)).toBe(0);
    const second = await session(); const secondId = await scan(second);
    const chosen = await draft(secondId, second.cookie, [0]);
    lenta.searchProducts.mockResolvedValueOnce([]);
    expect((await post(secondId, 'products', second.cookie, { draft_id: chosen.draft_id, store_id: 1342 })).statusCode).toBe(200);
    expect(Number((await pool.query(`SELECT count(*) FROM service_event WHERE type='lenta_products_ready'`)).rows[0]!.count)).toBe(0);
  });

  it('uses the user replacement from the actual correct route, ignores client search text, and excludes deleted items', async () => {
    const owner = await session(); const id = await scan(owner);
    const food = await pool.query<{ id: string }>(`INSERT INTO food_item(source,source_id,name_en,kcal_per_100g,protein_per_100g,fat_per_100g,carb_per_100g,import_snapshot_date) VALUES('USDA-FDC','test-milk','Milk',60,3,3,5,'2026-04-30') RETURNING id`);
    await pool.query(`INSERT INTO food_synonym(name_ru,name_ru_normalized,food_item_id,curated_by) VALUES('молоко','молоко',$1,'test')`, [food.rows[0]!.id]);
    await correction(id, owner.cookie, { op: 'replace_item', index: 0, food_item_id: food.rows[0]!.id });
    await correction(id, owner.cookie, { op: 'delete_item', index: 1 });
    const d = await draft(id, owner.cookie, [0]);
    expect(d.items).toEqual([{ index: 0, label: 'Молоко', mass_g: 50 }]);
    const response = await post(id, 'products', owner.cookie, { draft_id: d.draft_id, store_id: 1342, query: 'Фото/email/private' });
    expect(response.statusCode).toBe(200); expect(lenta.searchProducts.mock.calls[0]![0]).toBe('Молоко');
  });

  it('refuses another session draft/quote and an arbitrary hub alias without new upstream calls', async () => {
    const owner = await session(); const other = await session(); const id = await scan(owner); const otherId = await scan(other);
    const d = await draft(id, owner.cookie);
    const arbitrary = await post(id, 'products', owner.cookie, { draft_id: d.draft_id, store_id: 999 });
    expect(arbitrary.statusCode).toBe(422);
    const foreign = await post(otherId, 'products', other.cookie, { draft_id: d.draft_id, store_id: 1342 });
    expect(foreign.statusCode).toBe(404); expect(lenta.searchProducts).not.toHaveBeenCalled();
    const response = await post(id, 'products', owner.cookie, { draft_id: d.draft_id, store_id: 1342 }); const q = response.json().data as LentaQuoteResponse;
    expect((await post(otherId, 'cart-link', other.cookie, cart(q))).statusCode).toBe(404); expect(lenta.createCartLink).not.toHaveBeenCalled();
  });

  it('rejects a stale draft after an actual portion correction', async () => {
    const owner = await session(); const id = await scan(owner); const d = await draft(id, owner.cookie);
    await correction(id, owner.cookie, { op: 'set_portion', index: 0, mass_g: 100 });
    const response = await post(id, 'products', owner.cookie, { draft_id: d.draft_id, store_id: 1342 });
    expect(response.statusCode).toBe(409); expect(errorCode(response)).toBe('stale_draft'); expect(lenta.searchProducts).not.toHaveBeenCalled();
  });

  it('catches correction DURING awaited details before the external mutation', async () => {
    const owner = await session(); const id = await scan(owner); const q = await quote(id, owner.cookie, [0]);
    let release!: (p: LentaProduct) => void; lenta.getProduct.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    const pending = post(id, 'cart-link', owner.cookie, cart(q));
    await vi.waitFor(() => expect(lenta.getProduct).toHaveBeenCalledOnce());
    await correction(id, owner.cookie, { op: 'set_portion', index: 0, mass_g: 100 });
    release(product(1)); const response = await pending;
    expect(response.statusCode).toBe(409); expect(errorCode(response)).toBe('stale_draft'); expect(lenta.createCartLink).not.toHaveBeenCalled();
  });

  it('catches real account erasure initiated while details are pending', async () => {
    const a = await account(); const owner = await session(a); const id = await scan(owner); const q = await quote(id, owner.cookie, [0]);
    let release!: (p: LentaProduct) => void; lenta.getProduct.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    const pending = post(id, 'cart-link', owner.cookie, cart(q)); await vi.waitFor(() => expect(lenta.getProduct).toHaveBeenCalledOnce());
    const erased = await app.inject({ method: 'DELETE', url: '/api/v1/account', headers: { cookie: owner.cookie }, payload: { confirm: true, scope: 'erase_all' } });
    expect(erased.statusCode).toBe(200); release(product(1));
    expect((await pending).statusCode).toBe(403); expect(lenta.createCartLink).not.toHaveBeenCalled();
  });

  it('requires explicit skips and valid quanta, rejects forged SKU, validates duplicate aggregate stock', async () => {
    const owner = await session(); const id = await scan(owner); lenta.searchProducts.mockResolvedValue([product(1)]);
    const q = await quote(id, owner.cookie); const body = cart(q);
    const missing = { ...body, items: body.items.slice(0, 1) };
    expect(errorCode(await post(id, 'cart-link', owner.cookie, missing))).toBe('invalid_request');
    expect(errorCode(await post(id, 'cart-link', owner.cookie, { ...body, items: [{ item_index: 0, product_id: 999, quantity: 1 }], skipped_indices: [1] }))).toBe('invalid_request');
    expect(errorCode(await post(id, 'cart-link', owner.cookie, { ...body, items: [{ item_index: 0, product_id: 1, quantity: 500 }], skipped_indices: [1] }))).toBe('invalid_quantity');
    expect(errorCode(await post(id, 'cart-link', owner.cookie, { ...body, items: body.items.map((s) => ({ ...s, quantity: 30 })) }))).toBe('invalid_quantity');
    expect(lenta.createCartLink).not.toHaveBeenCalled();
    const good = await post(id, 'cart-link', owner.cookie, { ...missing, skipped_indices: [1] }); expect(good.statusCode).toBe(200);
  });

  it('requires fresh review if price, loyalty terms, pack or stock changed', async () => {
    const owner = await session(); const id = await scan(owner); const q = await quote(id, owner.cookie, [0]);
    lenta.getProduct.mockResolvedValue(product(1, { price_type: 'regular', price_regular: null }));
    const response = await post(id, 'cart-link', owner.cookie, cart(q));
    expect(response.statusCode).toBe(409); expect(errorCode(response)).toBe('quote_changed'); expect(lenta.createCartLink).not.toHaveBeenCalled();
  });

  it('deduplicates concurrent creating requests and exact successful replay', async () => {
    const owner = await session(); const id = await scan(owner); const q = await quote(id, owner.cookie, [0]); const body = cart(q);
    let release!: (url: string) => void; lenta.createCartLink.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    const first = post(id, 'cart-link', owner.cookie, body); await vi.waitFor(() => expect(lenta.createCartLink).toHaveBeenCalledOnce());
    const duplicate = await post(id, 'cart-link', owner.cookie, body); expect(errorCode(duplicate)).toBe('in_progress');
    release('https://lenta.com/basket/?share_id=public'); expect((await first).statusCode).toBe(200);
    const replay = await post(id, 'cart-link', owner.cookie, body); expect(replay.json().data.status).toBe('existing');
    expect(lenta.createCartLink).toHaveBeenCalledTimes(1);
  });

  it('does not retry unknown create outcomes and never exposes raw upstream address/error diagnostics', async () => {
    const owner = await session(); const id = await scan(owner); const q = await quote(id, owner.cookie, [0]); const body = cart(q);
    lenta.createCartLink.mockRejectedValue(new Error(`private upstream ${ADDRESS}`));
    const response = await post(id, 'cart-link', owner.cookie, body); expect(errorCode(response)).toBe('outcome_unknown');
    expect(errorCode(await post(id, 'cart-link', owner.cookie, body))).toBe('outcome_unknown');
    expect(lenta.createCartLink).toHaveBeenCalledTimes(1); expect(response.body).not.toContain(ADDRESS); expect(logs.join('\n')).not.toContain(ADDRESS);
  });
});
