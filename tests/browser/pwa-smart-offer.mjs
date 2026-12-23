/* global process,console,window,document,navigator,innerWidth,URL,Buffer,atob,location,Event */
// Browser-only fixture. Intercept every request before navigation. Native permission,
// subscription, SW registration and the entire API are synthetic. No external delivery.
import assert from 'node:assert/strict';
import { createECDH } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const { chromium, webkit } = await import(process.env.PLAYWRIGHT_MODULE ?? '/var/lib/tarelka/browser-qe/node_modules/playwright/index.mjs');
const root = fileURLToPath(new URL('../../', import.meta.url));
const ecdh = createECDH('prime256v1');
ecdh.generateKeys();
const key = ecdh.getPublicKey().toString('base64url'), auth = Buffer.alloc(16, 6).toString('base64url');
const bundle = await build({
  stdin: { contents: `
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {SmartReminderOffer} from './apps/web/app/pwa/smart-offer-card';
    import {markFreshCapture} from './apps/web/app/pwa/smart-offer-capture';
    async function mount() {
      const mode = location.pathname.slice(1);
      const scanId = mode === 'camera' ? undefined : 'fixture-scan';
      if (scanId) await markFreshCapture(mode === 'other-scan' ? 'different-scan' : scanId,
        mode === 'gallery' ? undefined : Date.now() - (mode === 'stale' ? 16 * 60000 : 0));
      createRoot(document.getElementById('root')).render(<React.StrictMode><SmartReminderOffer scanId={scanId}/></React.StrictMode>);
      window.ready = true;
    }
    void mount();`, resolveDir: root, loader: 'tsx' },
  bundle: true, write: false, platform: 'browser', jsx: 'automatic', outfile: 'app.js',
  define: { 'process.env.NODE_ENV': '"development"' },
});
const js = bundle.outputFiles.find(file => file.path.endsWith('app.js')).text;
const css = readFileSync(root + 'apps/web/app/globals.css', 'utf8') +
  bundle.outputFiles.find(file => file.path.endsWith('app.css')).text;
const origin = 'https://localhost';
const hidden = ['blocked', 'disabled', 'revoked', 'different-device', 'paused', 'scheduled', 'timer-return', 'other-scan', 'gallery', 'stale'];
const scenarios = ['camera', 'tomorrow', 'repeat', 'decline', 'denied', 'changed-account', ...hidden];
const unbound = () => ({ generation: 1, state: 'unbound', preference_version: 0,
  preferences: null, subscription_active: false, prompt_category: null });
const mountedSubscription = mode => ['different-device', 'repeat', 'paused', 'scheduled', 'timer-return'].includes(mode);
function initial(mode) {
  if (mode === 'revoked') return { ...unbound(), state: 'revoked' };
  if (!mountedSubscription(mode)) return null;
  return { ...unbound(), state: 'active', preference_version: 2, subscription_active: true,
    prompt_category: ['repeat', 'timer-return'].includes(mode) ? 'lunch' : null,
    ...(mode === 'repeat' ? { repeat_eligible: true } : {}),
    preferences: { timezone: 'UTC', quiet: { start: '22:00', end: '09:00' }, show_remaining: false,
      paused_until: mode === 'paused' ? '2026-12-17T17:00:00.000Z' : null,
      lunch: { enabled: mode === 'scheduled', time: '12:50' }, dinner: { enabled: true, time: '19:12' } } };
}

async function run(browser, mode) {
  const requests = [], errors = [], external = [];
  let current = initial(mode);
  const context = await browser.newContext({ viewport: { width: 320, height: 680 }, timezoneId: 'UTC', serviceWorkers: 'block' });
  try {
    await context.addInitScript(({ key, auth, mode, bound }) => {
      window.calls = { permission: 0, subscribe: 0 };
      const sub = {
        options: { applicationServerKey: Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)).buffer },
        toJSON: () => ({ endpoint: 'https://example.test/no-send', expirationTime: null, keys: { auth, p256dh: key } }),
      };
      const registration = {
        active: { scriptURL: location.origin + '/sw.js' }, scope: location.origin + '/',
        pushManager: {
          getSubscription: async () => bound && mode !== 'different-device' ? sub : null,
          subscribe: async () => { window.calls.subscribe++; return sub; },
        },
      };
      const notification = {
        permission: mode === 'blocked' ? 'denied' : bound ? 'granted' : 'default',
        requestPermission: async () => {
          window.calls.permission++;
          if (mode === 'changed-account') window.dispatchEvent(new Event('n4-auth-state-changed'));
          notification.permission = mode === 'denied' ? 'denied' : 'granted';
          return notification.permission;
        },
      };
      Object.defineProperty(window, 'Notification', { value: notification });
      Object.defineProperty(window, 'PushManager', { value: class {} });
      Object.defineProperty(navigator, 'serviceWorker', { value: {
        ready: Promise.resolve(registration), register: async () => registration,
      } });
    }, { key, auth, mode, bound: mountedSubscription(mode) });
    await context.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname;
      if (url.origin !== origin) { external.push(url.origin); return route.abort(); }
      if (path.startsWith('/api/')) {
        requests.push(req.method() + ' ' + path);
        let data;
        if (path.endsWith('/capabilities')) data = mode === 'disabled' ? { available: false, reason: 'disabled' }
          : { available: true, reason: 'available', public_key: key, vapid_key_id: 'test' };
        else if (path.endsWith('/auth/me')) data = { authenticated: false };
        else if (path.endsWith('/installations/current')) { current = unbound(); data = {}; }
        else if (path === '/api/v1/pwa/current' && !current)
          return route.fulfill({ status: 404, json: { error: { code: 'pwa_not_found' } } });
        else if (path === '/api/v1/pwa/current') data = current;
        else if (req.method() === 'PUT') {
          const { preferences, expected_generation, expected_version } = req.postDataJSON();
          if (expected_generation !== current.generation || (path.endsWith('/preferences') && expected_version !== current.preference_version))
            return route.fulfill({ status: 409, json: { error: { code: 'pwa_version_conflict' } } });
          current = { ...current, state: 'active', preference_version: current.preference_version + 1,
            preferences, subscription_active: true, prompt_category: null };
          delete current.repeat_eligible;
          data = current;
        } else if (path === '/api/v1/auth/device') data = {};
        else { errors.push('Unexpected request ' + path); return route.abort(); }
        return route.fulfill({ json: { data } });
      }
      if (path === '/app.js') return route.fulfill({ body: js, contentType: 'application/javascript' });
      if (path.startsWith('/fonts/')) return route.abort();
      return route.fulfill({ contentType: 'text/html',
        body: '<!doctype html><meta name="viewport" content="width=device-width"><style>' + css +
          '</style><div id="root"></div><script src="/app.js"></script>' });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(4000);
    page.on('pageerror', e => errors.push(String(e)));
    const click = name => page.getByRole('button', { name, exact: true }).click();
    const visible = text => page.getByText(text, { exact: true }).waitFor();
    const counts = () => page.evaluate(() => window.calls);
    const passive = async () => {
      assert.deepEqual(await counts(), { permission: 0, subscribe: 0 });
      assert(requests.every(x => x.startsWith('GET ')));
    };
    const camera = mode === 'camera';
    await page.clock.setFixedTime(new Date(camera ? '2026-12-16T18:15:00Z' : '2026-12-16T12:55:00Z'));
    await page.goto(origin + '/' + mode);
    await page.waitForFunction(() => window.ready);
    if (hidden.includes(mode)) {
      await page.waitForLoadState('networkidle');
      assert.equal(await page.getByRole('button').count(), 0);
      if (['gallery', 'other-scan', 'stale', 'blocked'].includes(mode)) assert.deepEqual(requests, []);
      else assert(requests.includes('GET /api/v1/pwa/capabilities'));
      await passive();
    } else {
      await page.getByRole('button').first().waitFor();
      await passive();
      if (mode === 'repeat') {
        await visible('Повторять по будням в 12:50?');
        await click('Изменить время');
        await page.locator('input').fill('13:17');
        await passive();
        await click('По будням');
        await visible('По будням в 13:17');
        assert.deepEqual(current.preferences.lunch, { time: '13:17', mode: 'weekdays', enabled: true });
        assert.deepEqual(current.preferences.dinner, { time: '19:12', enabled: true });
        assert.deepEqual(await counts(), { permission: 0, subscribe: 0 });
      } else if (mode === 'decline') {
        await click('Не сейчас');
        await passive();
      } else if (mode === 'denied' || mode === 'changed-account') {
        await click('Напомнить');
        await page.getByRole('button').first().waitFor({ state: 'hidden' });
        if (mode === 'denied') await page.getByText(/Уведомления запрещены/).waitFor();
        assert.deepEqual(await counts(), { permission: 1, subscribe: 0 });
        assert(requests.every(x => x.startsWith('GET ')));
      } else {
        await click(camera ? 'Готовлю · через 15 мин' : 'Напомнить');
        await visible(camera ? 'Напомнить в 18:30' : 'Завтра в 12:50');
        const meal = camera ? 'dinner' : 'lunch';
        assert.deepEqual(current.preferences[meal], { mode: 'once', enabled: true, time: camera ? '18:30' : '12:50',
          once_at: camera ? '2026-12-16T18:30:00.000Z' : '2026-12-17T12:50:00.000Z' });
        assert.equal(current.preferences.show_remaining, false);
        assert.deepEqual(await counts(), { permission: 1, subscribe: 1 });
        await click(camera ? 'Отменить таймер' : 'Отменить напоминание');
        await visible(camera ? 'Таймер отменён' : 'Напоминание отменено');
        assert.equal(current.preferences[meal].enabled, false);
      }
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  } finally { await context.close(); }
}

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch({ headless: true });
  try {
    for (const mode of scenarios) {
      await run(browser, mode);
      console.log(engine.name(), mode, 'ok');
    }
  } finally { await browser.close(); }
}
