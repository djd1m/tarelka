/* global self, caches, fetch, Request, Response, URL, createNotificationProtocol, PUBLIC_CACHE_NAME, PUBLIC_ASSET_PATHS, PUBLIC_OFFLINE_DOCUMENT */
// Generator prepends protocol, immutable asset list and offline text inside an IIFE.
// This file is not itself served. No imports, session reader or API request.
const protocol = createNotificationProtocol();
const cacheName = PUBLIC_CACHE_NAME;
const publicPaths = new Set(PUBLIC_ASSET_PATHS);
const ownCacheName = /^n4-tarelka-public-v\d{1,6}-[0-9a-f]{16}$/;

function allowedRequest(request) {
  const url = new URL(request.url);
  // These refusals happen before caches.open/match, including public lookalikes.
  if (request.method !== 'GET' || request.mode === 'navigate' || url.origin !== self.location.origin || url.search || url.hash || url.href.includes('?')) return false;
  if (request.headers.has('RSC') || request.headers.has('Next-Router-Prefetch') || request.headers.has('Next-Router-State-Tree') || request.headers.has('Authorization') || request.headers.has('Range')) return false;
  if ([request.headers.get('Purpose'), request.headers.get('Sec-Purpose')].some((purpose) => /prefetch/i.test(purpose || ''))) return false;
  return publicPaths.has(url.pathname);
}

function safeResponse(response, path) {
  if (response.status !== 200 || response.redirected || (response.type !== 'basic' && response.type !== 'default')) return false;
  const url = new URL(response.url || new URL(path, self.location.origin));
  if (url.origin !== self.location.origin || url.pathname !== path || url.search || url.hash) return false;
  if (response.headers.has('Set-Cookie') || /(?:^|[,\s])(?:private|no-store)(?:[,\s=]|$)/i.test(response.headers.get('Cache-Control') || '')) return false;
  if ((response.headers.get('Vary') || '').split(',').some((value) => value.trim() && value.trim().toLowerCase() !== 'accept-encoding')) return false;
  const type = (response.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (path.endsWith('.png')) return type === 'image/png';
  if (path.endsWith('.ttf')) return type === 'font/ttf' || type === 'application/x-font-ttf' || type === 'application/octet-stream';
  return path === '/offline.html' && type === 'text/html';
}

async function publicResponse(request) {
  // Store neither the caller's request headers nor its credential mode. Even a
  // public image request can carry cookies; only a bare public URL is a key.
  const publicKey = new Request(request.url, { method: 'GET', credentials: 'omit', redirect: 'error' });
  let cache;
  try {
    cache = await caches.open(cacheName);
    const cached = await cache.match(publicKey);
    if (cached && safeResponse(cached, new URL(request.url).pathname)) return cached;
  } catch { /* Storage may be unavailable; preserve the network path. */ }
  const response = await fetch(publicKey);
  if (cache && safeResponse(response, new URL(request.url).pathname)) {
    try { await cache.put(publicKey, response.clone()); } catch { /* Public-cache failure cannot block the app. */ }
  }
  return response;
}

self.addEventListener('install', (event) => {
  event.waitUntil(Promise.all(PUBLIC_ASSET_PATHS.map(async (path) => {
    try { await publicResponse(new Request(new URL(path, self.location.origin), { credentials: 'omit', cache: 'reload' })); } catch { /* Offline installation can finish; no private fallback. */ }
  })));
  // Do not skipWaiting: an existing capture or authentication must finish first.
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((name) => name !== cacheName && ownCacheName.test(name)).map((name) => caches.delete(name)))));
  // No clients.claim or automatic navigation/reload of a page doing work.
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'N4_ACTIVATE_UPDATE' && event.data.version === 1 && Object.keys(event.data).length === 2) {
    // Only the explicit, idle-aware UI reload button sends this message.
    event.waitUntil(self.skipWaiting());
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.mode === 'navigate' && request.method === 'GET' && new URL(request.url).origin === self.location.origin) {
    event.respondWith(fetch(request, { cache: 'no-store' }).catch(() => new Response(PUBLIC_OFFLINE_DOCUMENT, {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" },
    })));
    return;
  }
  if (!allowedRequest(request)) return;
  event.respondWith(publicResponse(request));
});

self.addEventListener('push', (event) => {
  let raw;
  try { raw = event.data && event.data.text(); } catch { return; }
  const payload = protocol.parse(raw, Date.now());
  if (!payload) return;
  const copy = protocol.format(payload.category, payload.free_remaining);
  event.waitUntil(self.registration.showNotification(copy.title, {
    body: copy.body,
    icon: '/icons/icon-192.png',
    tag: `tarelka:${payload.event_id}`,
    renotify: false,
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL('/?reminder=1', self.location.origin).href;
  event.waitUntil((async () => {
    let windows;
    try { windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }); } catch { windows = []; }
    const candidate = windows.find((client) => { try { return new URL(client.url).origin === self.location.origin; } catch { return false; } });
    if (candidate) {
      try {
        const navigated = await candidate.navigate(target);
        if (navigated) { await navigated.focus(); return; }
      } catch { /* Never focus an unchanged stale window after a failed navigate. */ }
    }
    const opened = await self.clients.openWindow(target);
    if (opened) await opened.focus();
  })());
});
