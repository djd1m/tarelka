/* global process, console, window, document, navigator, Notification, PushManager, Event, innerWidth, caches, URL, Buffer, getComputedStyle, fetch */
// Loopback HTTPS fixture: real component + generated worker and CacheStorage.
// No account, external provider, native permission or actual OS push is used.
import assert from 'node:assert/strict';
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../../', import.meta.url));
const out = process.env.PWA_SHELL_ARTIFACTS ?? '/tmp/tarelka-pwa-public-shell';
assert(resolve(out) !== root && !resolve(out).startsWith(root + '/'), 'Evidence must be outside the checkout');
await mkdir(out, { recursive: true });
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1', '-keyout', out + '/key.pem', '-out', out + '/cert.pem'], { stdio: 'ignore' });
await build({
  stdin: { contents: `import React, { useState } from 'react'; import { createRoot } from 'react-dom/client'; import { PwaInstallPanel } from './apps/web/app/pwa/install-panel'; function Fixture(){const[busy,setBusy]=useState(false);window.setFixtureBusy=setBusy;return <main style={{maxWidth:640,margin:'0 auto',padding:24}}><PwaInstallPanel busy={busy}/></main>};createRoot(document.getElementById('root')).render(<Fixture/>);`, resolveDir: root, loader: 'tsx' },
  bundle: true, minify: true, platform: 'browser', jsx: 'automatic', outfile: out + '/bundle.js', define: { 'process.env.NODE_ENV': '"production"' },
});
const bundle = await readFile(out + '/bundle.js');
const publicRoot = resolve(root, 'apps/web/public');
let revision = 0, actor = 'A', htmlRequests = 0;
const requests = [], errors = [], external = [], results = [];
const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PWA component fixture</title><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script src="/bundle.js" nonce="fixture-only-nonce"></script></body></html>`;
const policy = "default-src 'self'; script-src 'self' 'nonce-fixture-only-nonce' 'strict-dynamic'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; upgrade-insecure-requests";
const server = createServer({ key: await readFile(out + '/key.pem'), cert: await readFile(out + '/cert.pem') }, async (request, response) => {
  try {
    const url = new URL(request.url, 'https://localhost');
    requests.push({ path: url.pathname, method: request.method });
    response.setHeader('Referrer-Policy', 'no-referrer');
    if (url.pathname === '/bundle.js') { response.setHeader('Content-Type', 'application/javascript'); response.end(bundle); return; }
    if (url.pathname === '/fixture.css') { response.setHeader('Content-Type', 'text/css'); response.end(await readFile(resolve(root, 'apps/web/app/globals.css'))); return; }
    if (url.pathname === '/settings' || url.pathname === '/') {
      htmlRequests++; response.setHeader('Content-Type', 'text/html'); response.setHeader('Cache-Control', 'private,no-store'); response.setHeader('Content-Security-Policy', policy); response.end(html); return;
    }
    if (url.pathname.startsWith('/api/')) { response.setHeader('Content-Type', 'application/json'); response.setHeader('Cache-Control', 'private,no-store'); response.end(JSON.stringify({ actor, private: 'synthetic account ' + actor })); return; }
    if (['/diary', '/c/private/image', '/result/private'].includes(url.pathname)) { response.setHeader('Content-Type', 'text/plain'); response.setHeader('Cache-Control', 'private,no-store'); response.end('synthetic private ' + actor); return; }
    const file = resolve(publicRoot, '.' + url.pathname);
    if (!file.startsWith(publicRoot + '/')) { response.writeHead(404); response.end(); return; }
    let bytes = await readFile(file);
    response.setHeader('Content-Type', ({ '.js': 'application/javascript', '.html': 'text/html', '.png': 'image/png', '.ttf': 'font/ttf' })[extname(file)] ?? 'application/octet-stream');
    response.setHeader('Cache-Control', url.pathname === '/sw.js' ? 'no-cache' : 'public,max-age=31536000,immutable');
    if (url.pathname === '/sw.js') { response.setHeader('Service-Worker-Allowed', '/'); bytes = Buffer.concat([bytes, Buffer.from('\n// local fixture revision ' + revision)]); }
    response.end(bytes);
  } catch { response.writeHead(404); response.end(); }
});
await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
const base = `https://127.0.0.1:${server.address().port}`;
const { chromium, webkit } = await import(process.env.PLAYWRIGHT_MODULE ?? '/var/lib/tarelka/browser-qe/node_modules/playwright/index.mjs');
try {
  for (const [engine, name] of [[chromium, 'chromium'], [webkit, 'webkit']]) {
    const browser = await engine.launch({ headless: true, ...(name === 'chromium' ? { args: ['--no-sandbox', '--ignore-certificate-errors'] } : {}) });
    try {
      const profiles = name === 'chromium' ? [['browser', 320], ['browser', 375], ['browser', 1280], ['iphone', 375], ['standalone', 375], ['telegram', 375]] : [['browser', 375], ['iphone', 375]];
      for (const [profile, width] of profiles) {
        const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height: 900 }, locale: 'ru-RU', ...(profile === 'iphone' ? { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1' } : {}) });
        await context.addInitScript(({ profile }) => {
          window.permissionCalls = 0; window.subscribeCalls = 0;
          if (typeof Notification !== 'undefined') Notification.requestPermission = () => { window.permissionCalls++; return Promise.resolve('denied'); };
          if (typeof PushManager !== 'undefined') PushManager.prototype.subscribe = () => { window.subscribeCalls++; return Promise.reject(new Error('Native subscribe forbidden in this fixture')); };
          if (profile === 'standalone') Object.defineProperty(navigator, 'standalone', { value: true });
          if (profile === 'telegram') window.Telegram = { WebApp: { initData: 'synthetic-context' } };
        }, { profile });
        await context.route('**/*', async route => {
          const url = new URL(route.request().url());
          if (url.origin !== base) { external.push(url.origin); return route.abort(); }
          return route.continue();
        });
        const page = await context.newPage();
        page.on('pageerror', error => errors.push({ name, profile, message: error.message }));
        try {
          await page.goto(base + '/settings');
          await page.getByRole('heading', { name: 'Тарелка на главном экране' }).waitFor();
          await page.evaluate(() => document.fonts.ready);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${name}/${profile}/${width} overflow`);
          assert.deepEqual(await page.evaluate(() => [window.permissionCalls, window.subscribeCalls]), [0, 0]);
          if (profile === 'iphone') { assert.match(await page.locator('main').innerText(), /Поделиться.*На экран Домой/); assert.match(await page.locator('main').innerText(), /Открывать как веб-приложение/); }
          if (profile === 'standalone') assert.equal(await page.getByText('Открыто как приложение.').count(), 1);
          if (profile === 'telegram') assert.match(await page.locator('main').innerText(), /внешнем браузере/);
          if (profile === 'browser') {
            await page.evaluate(() => {
              window.installPromptCalls = 0;
              const event = new Event('beforeinstallprompt', { cancelable: true });
              Object.defineProperties(event, { prompt: { value: async () => { window.installPromptCalls++; } }, userChoice: { value: Promise.resolve({ outcome: 'accepted', platform: 'fixture' }) } });
              window.dispatchEvent(event);
            });
            const installButton = page.getByRole('button', { name: 'Добавить на главный экран' });
            await installButton.waitFor();
            const box = await installButton.boundingBox(); assert(box && box.width >= 44 && box.height >= 44);
            await installButton.focus();
            assert.equal(await installButton.evaluate(element => getComputedStyle(element).outlineStyle !== 'none'), true);
            await installButton.click();
            await page.getByRole('status').filter({ hasText: 'После установки' }).waitFor();
            assert.equal(await page.getByText('Открыто как приложение.').count(), 0, 'accepted click must not manufacture installed state');
            assert.equal(await page.evaluate(() => window.installPromptCalls), 1);
          }
          if (name === 'chromium' && profile === 'browser' && width === 375) {
            await page.evaluate(() => navigator.serviceWorker.ready);
            await page.reload();
            await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
            for (const path of ['/api/v1/auth/me', '/diary', '/c/private/image', '/result/private', '/icons/icon-192.png?token=secret']) await page.evaluate(path => fetch(path, { cache: 'no-store' }).then(response => response.text()), path);
            const cache = await page.evaluate(async () => {
              const names = await caches.keys();
              const keys = [];
              for (const name of names) { const cache = await caches.open(name); keys.push(...(await cache.keys()).map(request => new URL(request.url).pathname)); }
              return { names, keys };
            });
            assert.equal(cache.names.length, 1);
            assert.deepEqual(cache.keys.sort(), ['/offline.html', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png', '/fonts/Onest-wght.ttf', '/fonts/Unbounded-wght.ttf'].sort());
            actor = 'B';
            assert.equal(await page.evaluate(() => fetch('/api/v1/auth/me', { cache: 'no-store' }).then(response => response.json()).then(data => data.actor)), 'B');
            await context.setOffline(true);
            assert.equal(await page.evaluate(() => fetch('/api/v1/auth/me').then(() => 'unexpected cached account', () => 'offline')), 'offline');
            await page.goto(base + '/settings');
            assert.equal(await page.getByRole('heading', { name: 'Нет подключения' }).count(), 1);
            assert.doesNotMatch(await page.locator('body').innerText(), /synthetic|account A|account B/);
            await context.setOffline(false);
            await page.goto(base + '/settings');
            await page.getByRole('heading', { name: 'Тарелка на главном экране' }).waitFor();
            await page.evaluate(() => window.setFixtureBusy(true));
            revision++;
            await page.evaluate(async () => { const registration = await navigator.serviceWorker.getRegistration('/'); await registration.update(); });
            await page.getByRole('button', { name: 'Обновить приложение' }).waitFor();
            assert.equal(await page.getByRole('button', { name: 'Обновить приложение' }).isDisabled(), true);
            assert.equal(await page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration('/')).waiting)), true);
            const beforeReload = htmlRequests;
            await page.evaluate(() => window.setFixtureBusy(false));
            await Promise.all([page.waitForNavigation(), page.getByRole('button', { name: 'Обновить приложение' }).click()]);
            assert(htmlRequests > beforeReload);
            assert.equal(await page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration('/')).waiting)), false);
            assert.deepEqual(await page.evaluate(() => [window.permissionCalls, window.subscribeCalls]), [0, 0]);
            results.push({ name, profile, width, actualWorkerCacheOfflineIdentityUpdate: 'pass' });
          } else results.push({ name, profile, width, installObservationAndNoPrompt: 'pass' });
          await page.screenshot({ path: `${out}/${name}-${profile}-${width}.png`, fullPage: true });
        } finally { await context.close(); }
      }
    } finally { await browser.close(); }
  }
  assert.deepEqual(errors, []); assert.deepEqual(external, []);
  await writeFile(out + '/results.json', JSON.stringify({ results, errors, external, requests, physicalIPhone: 'not measured', nativePush: 'not requested' }, null, 2));
  console.log(JSON.stringify({ profiles: results.length, passed: true, errors: errors.length, external: external.length, out }));
} finally { await new Promise(resolveClose => server.close(resolveClose)); }
