import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { createNotificationProtocol } from '../../apps/web/app/pwa/notification-protocol';
import { observeInstallContext, registerPublicWorker, reloadForWorkerUpdate, watchWorkerUpdate } from '../../apps/web/app/pwa/install-controller';

const origin = 'https://tarelka.test';
const now = Date.parse('2026-12-09T12:00:00Z');
const eventId = 'c11c6585-21cb-43a0-bd2a-d6452b4644cb';
const payload = (extra: Record<string, unknown> = {}) => ({ v: 1, event_id: eventId, expires_at: '2026-12-09T12:15:00Z', category: 'lunch', ...extra });
const generatedWorker = readFileSync(new URL('../../apps/web/public/sw.js', import.meta.url), 'utf8');

function response(path: string, body = 'public', init: ResponseInit = {}): Response {
  const headers = new Headers({ 'Content-Type': path.endsWith('.png') ? 'image/png' : path.endsWith('.ttf') ? 'font/ttf' : 'text/html', 'Cache-Control': 'public,max-age=3600', ...Object.fromEntries(new Headers(init.headers)) });
  const value = new Response(body, { status: 200, ...init, headers });
  Object.defineProperty(value, 'url', { value: new URL(path, origin).href, configurable: true });
  return value;
}

function worker(source = generatedWorker) {
  const handlers: Record<string, (event: any) => void> = {};
  const cacheCalls: string[] = [];
  const network: { request: Request; options?: RequestInit }[] = [];
  const values = new Map<string, Response>();
  const storedRequests: Request[] = [];
  const names = new Set<string>();
  const notifications: { title: string; options: NotificationOptions }[] = [];
  const close = vi.fn();
  const self = {
    location: { origin },
    addEventListener(type: string, handler: (event: any) => void) { handlers[type] = handler; },
    skipWaiting: vi.fn(async () => undefined),
    registration: { showNotification: vi.fn(async (title: string, options: NotificationOptions) => { notifications.push({ title, options }); }) },
    clients: { claim: vi.fn(), matchAll: vi.fn(async (): Promise<any[]> => []), openWindow: vi.fn(async (): Promise<any> => null) },
  };
  const fetcher = vi.fn(async (input: Request, options?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input);
    network.push({ request, options });
    return response(new URL(request.url).pathname);
  });
  const cache = {
    async match(request: Request) { cacheCalls.push(`match:${request.url}`); return values.get(request.url); },
    async put(request: Request, value: Response) { cacheCalls.push(`put:${request.url}`); storedRequests.push(request); values.set(request.url, value); },
  };
  const caches = {
    async open(name: string) { cacheCalls.push(`open:${name}`); names.add(name); return cache; },
    async keys() { cacheCalls.push('keys'); return [...names]; },
    async delete(name: string) { cacheCalls.push(`delete:${name}`); return names.delete(name); },
  };
  class Clock extends Date { static override now() { return now; } }
  vm.runInNewContext(source, { self, caches, fetch: fetcher, Request, Response, URL, Date: Clock, TextEncoder, Set, Promise });
  async function dispatch(type: string, fields: Record<string, unknown> = {}): Promise<Response | null> {
    const pending: Promise<unknown>[] = [];
    const responses: Promise<Response>[] = [];
    const event = { ...fields, waitUntil(promise: Promise<unknown>) { pending.push(promise); }, respondWith(promise: Promise<Response>) { responses.push(promise); } };
    handlers[type]?.(event);
    await Promise.all(pending);
    return responses[0] ? await responses[0] : null;
  }
  const request = (path: string, init?: RequestInit, navigation = false) => {
    const value = new Request(new URL(path, origin), init);
    if (navigation) Object.defineProperty(value, 'mode', { value: 'navigate' });
    return value;
  };
  return { dispatch, request, cacheCalls, network, values, storedRequests, names, self, close, fetcher, notifications };
}

describe('PWA closed notification protocol shared by preview and worker', () => {
  const protocol = createNotificationProtocol();

  it('formats the selected meal and every permitted quota value without inventing unknown counts', () => {
    expect(protocol.format('lunch')).toEqual({ title: 'Тарелка', body: 'А что у тебя на обед?' });
    expect(protocol.format('dinner')).toEqual({ title: 'Тарелка', body: 'А что у тебя на ужин?' });
    for (let count = 0; count <= 10; count++) {
      const parsed = protocol.parse(JSON.stringify(payload({ free_remaining: count })), now);
      expect(parsed?.free_remaining).toBe(count);
      const expected = count === 0 ? 'Бесплатные снимки закончились.' : count === 1 ? 'Остался 1 бесплатный снимок.' : `Осталось ${count} бесплатных ${count <= 4 ? 'снимка' : 'снимков'}.`;
      expect(protocol.format('dinner', count).body).toBe(`А что у тебя на ужин?\n${expected}`);
    }
    for (const invalid of [-1, 11, 0.1, NaN, Infinity, null, '3']) expect(() => protocol.format('lunch', invalid as number)).toThrow();
    expect(() => protocol.format('breakfast' as any)).toThrow();
  });

  it('rejects duplicate decoded JSON keys, extra display or identity fields and non-flat values', () => {
    const valid = JSON.stringify(payload());
    expect(protocol.parse(valid, now)).not.toBeNull();
    expect(protocol.parse(valid.replace('"v":1', '"v":1,"v":1'), now)).toBeNull();
    expect(protocol.parse(valid.replace('"v":1', '"v":1,"\\u0076":1'), now)).toBeNull();
    for (const field of ['title', 'body', 'url', 'actions', 'owner', 'email', 'food', 'health']) expect(protocol.parse(JSON.stringify(payload({ [field]: 'untrusted' })), now)).toBeNull();
    for (const input of ['null', '[]', '{}', 'true', '"hello"', valid + ' trailing', valid.replace('"lunch"', '{"category":"lunch"}')]) expect(protocol.parse(input, now)).toBeNull();
    for (const value of [null, '3', 1.5, -1, 11, true, {}, []]) expect(protocol.parse(JSON.stringify(payload({ free_remaining: value })), now)).toBeNull();
  });

  it('bounds actual bytes, validates canonical UTC dates and rejects expired or extended notifications', () => {
    const valid = JSON.stringify(payload());
    expect(protocol.parse(valid + ' '.repeat(512 - valid.length), now)).not.toBeNull();
    expect(protocol.parse(valid + ' '.repeat(513 - valid.length), now)).toBeNull();
    expect(protocol.parse(JSON.stringify(payload({ extra: 'я'.repeat(220) })), now)).toBeNull();
    for (const expires_at of ['2026-12-09T12:00:00Z', '2026-12-09T12:15:00.001Z', '2026-12-09T15:15:00+03:00', '2026-12-09', '2026-02-30T12:01:00Z']) expect(protocol.parse(JSON.stringify(payload({ expires_at })), now)).toBeNull();
    expect(protocol.parse(JSON.stringify(payload({ expires_at: '2026-12-09T12:01:00.1Z' })), now)).not.toBeNull();
    expect(protocol.parse(JSON.stringify(payload({ event_id: 'not-an-uuid' })), now)).toBeNull();
    expect(protocol.parse(JSON.stringify(payload({ category: 'breakfast' })), now)).toBeNull();
    expect(protocol.parse(JSON.stringify(payload({ v: 2 })), now)).toBeNull();
  });

  it('keeps the served worker an exact generated artifact of its shared protocol and public assets', () => {
    expect(() => execFileSync(process.execPath, ['scripts/pwa/generate-public-worker.mjs', '--check'], { cwd: new URL('../../', import.meta.url) })).not.toThrow();
    expect(generatedWorker).not.toContain('importScripts(');
    expect(generatedWorker).not.toContain('sessionStorage');
    expect(generatedWorker).not.toContain('indexedDB');
  });
});

describe('actual generated public worker events', () => {
  it('never reads or writes cached private, query, cross-origin, nonGET or RSC requests', async () => {
    const w = worker();
    const cases: Request[] = [
      ...['/', '/api/v1/auth/me', '/api/v1/diary', '/auth/confirm-email', '/diary', '/settings', '/capture', '/result/id', '/cabinet', '/admin', '/c/id', '/c/id/image', '/_next/image?url=private', '/photos/id', '/icons/icon-192.png?token=secret', '/icons/icon-192.png?', '/icons/icon-192.png#fragment', '/icons/%69con-192.png', '/_next/static/unknown.js'].map((path) => w.request(path)),
      w.request('https://third-party.test/icons/icon-192.png'),
      w.request('/icons/icon-192.png', { method: 'POST', body: 'x' }),
      ...['RSC', 'Next-Router-Prefetch', 'Next-Router-State-Tree', 'Authorization', 'Range'].map((header) => w.request('/icons/icon-192.png', { headers: { [header]: '0' } })),
      w.request('/icons/icon-192.png', { headers: { Purpose: 'prefetch' } }),
      w.request('/icons/icon-192.png', { headers: { 'Sec-Purpose': 'prefetch;prerender' } }),
      w.request('/icons/icon-192.png', { headers: { Purpose: 'fetch', 'Sec-Purpose': 'prefetch' } }),
    ];
    for (const request of cases) {
      w.values.set(request.url, response(new URL(request.url).pathname, 'PRIVATE POISON'));
      expect(await w.dispatch('fetch', { request })).toBeNull();
    }
    expect(w.cacheCalls).toEqual([]);
    expect(w.network).toEqual([]); // Bypass means native network, not worker-controlled fetch.
  });

  it('caches only exact public assets and fetches them without cookies', async () => {
    const w = worker();
    const request = w.request('/icons/icon-192.png', { credentials: 'include', headers: { Cookie: 'synthetic-session-secret', 'X-Private': 'synthetic-identity' } });
    expect(await (await w.dispatch('fetch', { request }))?.text()).toBe('public');
    expect(w.network).toHaveLength(1);
    expect(w.network[0]?.request.credentials).toBe('omit');
    expect(w.network[0]?.request.redirect).toBe('error');
    expect([...w.network[0]!.request.headers]).toEqual([]);
    expect(w.storedRequests[0]?.credentials).toBe('omit');
    expect([...w.storedRequests[0]!.headers]).toEqual([]);
    expect(await (await w.dispatch('fetch', { request }))?.text()).toBe('public');
    expect(w.network).toHaveLength(1);
    expect([...w.values.keys()]).toEqual([origin + '/icons/icon-192.png']);
    await w.dispatch('install');
    expect(w.values.size).toBe(6);
    expect(w.self.skipWaiting).not.toHaveBeenCalled();
    expect(w.self.clients.claim).not.toHaveBeenCalled();
  });

  it('refuses private/no-store, redirect, opaque, cookie, varying or wrong-type cache poison', async () => {
    const path = '/icons/icon-192.png';
    for (const [headers, property] of [
      [{ 'Cache-Control': 'private,max-age=60' }],
      [{ 'Cache-Control': 'public,no-store' }],
      [{ 'Set-Cookie': 'session=secret' }],
      [{ Vary: 'Cookie' }],
      [{ Vary: '*' }],
      [{ 'Content-Type': 'text/html' }],
      [{}, { redirected: true }],
      [{}, { type: 'opaque' }],
      [{}, { url: 'https://third-party.test/icons/icon-192.png' }],
    ] as [HeadersInit, Record<string, unknown>?][]) {
      const w = worker();
      w.fetcher.mockImplementation(async () => {
        const poison = response(path, 'PRIVATE', { headers });
        for (const [key, value] of Object.entries(property ?? {})) Object.defineProperty(poison, key, { value, configurable: true });
        return poison;
      });
      await w.dispatch('fetch', { request: w.request(path) });
      expect(w.cacheCalls.some((call) => call.startsWith('put:'))).toBe(false);
    }
    const w = worker();
    w.values.set(origin + path, response(path, 'PRIVATE', { headers: { 'Cache-Control': 'private' } }));
    expect(await (await w.dispatch('fetch', { request: w.request(path) }))?.text()).toBe('public');
    expect(w.network).toHaveLength(1);
  });

  it('shows a neutral offline document without looking up any cached user navigation', async () => {
    const w = worker();
    w.fetcher.mockRejectedValue(new Error('offline'));
    w.values.set(origin + '/settings', response('/settings', '<h1>Account A private diary</h1>'));
    const result = await w.dispatch('fetch', { request: w.request('/settings?proof=secret', undefined, true) });
    expect(result?.status).toBe(503);
    expect(result?.headers.get('Cache-Control')).toBe('no-store');
    expect(result?.headers.get('Referrer-Policy')).toBe('no-referrer');
    const html = await result?.text();
    expect(html).toContain('Нет подключения');
    expect(html).not.toMatch(/Account A|private diary|proof=secret/);
    expect(w.cacheCalls).toEqual([]);
  });

  it('deletes only its own bounded versioned caches and activates only after the explicit update message', async () => {
    const w = worker();
    const ownOld = 'n4-tarelka-public-v1-0123456789abcdef';
    const other = ['another-app', 'n4-tarelka-public-user-data', 'n4-tarelka-public-v1-not-a-version'];
    for (const name of [ownOld, ...other]) w.names.add(name);
    await w.dispatch('activate');
    expect([...w.names]).toEqual(other);
    expect(w.self.skipWaiting).not.toHaveBeenCalled();
    expect(w.self.clients.claim).not.toHaveBeenCalled();
    for (const data of [{}, { type: 'N4_ACTIVATE_UPDATE', version: 2 }, { type: 'N4_ACTIVATE_UPDATE', version: 1, extra: true }]) await w.dispatch('message', { data });
    expect(w.self.skipWaiting).not.toHaveBeenCalled();
    await w.dispatch('message', { data: { type: 'N4_ACTIVATE_UPDATE', version: 1 } });
    expect(w.self.skipWaiting).toHaveBeenCalledTimes(1);
  });

  it('builds actual OS copy locally from strict payload and performs no cache/API work on push', async () => {
    const w = worker();
    await w.dispatch('push', { data: { text: () => JSON.stringify(payload({ category: 'dinner', free_remaining: 3 })) } });
    expect(w.notifications).toEqual([{ title: 'Тарелка', options: { body: 'А что у тебя на ужин?\nОсталось 3 бесплатных снимка.', icon: '/icons/icon-192.png', tag: `tarelka:${eventId}`, renotify: false } }]);
    for (const raw of [JSON.stringify(payload({ url: 'https://evil.test', body: 'private' })), JSON.stringify(payload({ expires_at: '2026-12-09T12:00:00Z' })), JSON.stringify(payload()).replace('"v":1', '"v":1,"v":1')]) await w.dispatch('push', { data: { text: () => raw } });
    await w.dispatch('push', { data: { text: () => { throw new Error('bad body'); } } });
    expect(w.notifications).toHaveLength(1);
    expect(w.network).toEqual([]);
    expect(w.cacheCalls).toEqual([]);
  });

  it('navigates a same-origin stale window to the fixed entry before focus and ignores payload URLs', async () => {
    const w = worker();
    const calls: string[] = [];
    const focus = vi.fn(async () => { calls.push('focus-new'); });
    const oldFocus = vi.fn();
    const navigate = vi.fn(async (url: string) => { calls.push('navigate:' + url); return { focus }; });
    w.self.clients.matchAll.mockResolvedValue([{ url: 'https://evil.test/', navigate: vi.fn(), focus: vi.fn() }, { url: origin + '/diary?user=A', navigate, focus: oldFocus }]);
    await w.dispatch('notificationclick', { action: 'https://evil.test/', notification: { close: w.close, data: { url: 'https://evil.test/', body: 'private' } } });
    expect(w.close).toHaveBeenCalledOnce();
    expect(calls).toEqual(['navigate:' + origin + '/?reminder=1', 'focus-new']);
    expect(oldFocus).not.toHaveBeenCalled();
    expect(w.self.clients.openWindow).not.toHaveBeenCalled();
    expect(w.network).toEqual([]);
  });

  it('opens the fixed entry after null/failed navigation instead of focusing stale content', async () => {
    for (const rejects of [false, true]) {
      const w = worker();
      const oldFocus = vi.fn();
      w.self.clients.matchAll.mockResolvedValue([{ url: origin + '/settings', navigate: async () => { if (rejects) throw new Error('gone'); return null; }, focus: oldFocus }]);
      const focus = vi.fn();
      w.self.clients.openWindow.mockResolvedValue({ focus });
      await w.dispatch('notificationclick', { notification: { close: w.close } });
      expect(oldFocus).not.toHaveBeenCalled();
      expect(w.self.clients.openWindow).toHaveBeenCalledExactlyOnceWith(origin + '/?reminder=1');
      expect(focus).toHaveBeenCalledOnce();
    }
  });
});

describe('PWA install observations and explicit update lifecycle', () => {
  const base = { displayStandalone: false, userAgent: 'Desktop Browser', platform: 'Linux', maxTouchPoints: 0, secure: true, hasServiceWorker: true };

  it('distinguishes observed standalone, iPhone, touch iPad and Telegram without asserting install from a click', () => {
    expect(observeInstallContext(base)).toEqual({ standalone: false, ios: false, telegram: false, secure: true, serviceWorker: true });
    expect(observeInstallContext({ ...base, displayStandalone: true }).standalone).toBe(true);
    expect(observeInstallContext({ ...base, navigatorStandalone: true }).standalone).toBe(true);
    expect(observeInstallContext({ ...base, userAgent: 'iPhone Safari' }).ios).toBe(true);
    expect(observeInstallContext({ ...base, platform: 'MacIntel', maxTouchPoints: 5 }).ios).toBe(true);
    expect(observeInstallContext({ ...base, telegramInitData: 'synthetic' }).telegram).toBe(true);
    expect(observeInstallContext({ ...base, userAgent: 'Telegram Desktop' }).telegram).toBe(true);
  });

  it('registers only the public worker in a secure context with no permission or subscription call', async () => {
    const register = vi.fn(async () => ({ active: {} }));
    vi.stubGlobal('navigator', { serviceWorker: { register } });
    vi.stubGlobal('Notification', { requestPermission: vi.fn(() => { throw new Error('must not ask'); }) });
    vi.stubGlobal('window', { isSecureContext: false });
    try {
      expect(await registerPublicWorker()).toBeNull();
      expect(register).not.toHaveBeenCalled();
      vi.stubGlobal('window', { isSecureContext: true });
      expect(await registerPublicWorker()).toEqual({ active: {} });
      expect(register).toHaveBeenCalledExactlyOnceWith('/sw.js', { scope: '/', updateViaCache: 'none' });
      expect(Notification.requestPermission).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });

  it('offers a waiting update without activation and reloads only when explicitly chosen', () => {
    const sw = new EventTarget();
    const postMessage = vi.fn();
    const registration = Object.assign(new EventTarget(), { waiting: { postMessage }, installing: null });
    const onWaiting = vi.fn();
    const reload = vi.fn();
    vi.stubGlobal('navigator', { serviceWorker: Object.assign(sw, { controller: {} }) });
    try {
      const stopWatch = watchWorkerUpdate(registration as unknown as ServiceWorkerRegistration, onWaiting);
      expect(onWaiting).toHaveBeenCalledOnce();
      expect(postMessage).not.toHaveBeenCalled();
      expect(reload).not.toHaveBeenCalled();
      const stop = reloadForWorkerUpdate(registration as unknown as ServiceWorkerRegistration, reload);
      expect(postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'N4_ACTIVATE_UPDATE', version: 1 });
      expect(reload).not.toHaveBeenCalled();
      sw.dispatchEvent(new Event('controllerchange'));
      sw.dispatchEvent(new Event('controllerchange'));
      expect(reload).toHaveBeenCalledOnce();
      stop(); stopWatch();
    } finally { vi.unstubAllGlobals(); }
  });
});
