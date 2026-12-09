/* global process,console,window,document,innerWidth,getComputedStyle,URL,Event,structuredClone,sessionStorage,setTimeout */
// HTTPS component/HTTP-contract fixture, not a live payment or built Next test.
import assert from 'node:assert/strict';
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../../', import.meta.url));
const out = process.env.PAYMENT_UI_ARTIFACTS ?? '/tmp/tarelka-payments-readiness-ui';
assert(resolve(out) !== root && !resolve(out).startsWith(root + '/')); await mkdir(out, { recursive: true });
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1', '-keyout', out + '/key.pem', '-out', out + '/cert.pem'], { stdio: 'ignore' });
await build({ stdin: { contents: `import React from 'react';import{createRoot}from'react-dom/client';import{ProScreen}from'./apps/web/app/pro/screen';import{ReturnScreen}from'./apps/web/app/pro/return/screen';import{RefundReviewPanel}from'./apps/web/app/pro/refund-review';const path=window.location.pathname;createRoot(document.getElementById('root')).render(path.startsWith('/owner')?<main style={{maxWidth:640,margin:'0 auto',padding:16}}><RefundReviewPanel/></main>:path.startsWith('/pro/return')?<ReturnScreen/>:<ProScreen priceMinor={9900} scanLimitFree={10} scanLimitPro={100} paymentsMode="fake"/>);`, resolveDir: root, loader: 'tsx' }, bundle: true, minify: true, platform: 'browser', jsx: 'automatic', outfile: out + '/bundle.js', define: { 'process.env.NODE_ENV': '"production"' } });
const id = '003b849f-d803-4eb6-a45a-767bc028be55', other = '103b849f-d803-4eb6-a45a-767bc028be55';
const fields = { intent_id: id, fulfillment_state: 'unfulfilled', refund_state: 'none', current_period_end: null, receipt_registration: 'unknown', mode: 'fake' };
const review = { payment_id: id, created_at: '2026-12-09T12:00:00.123456Z', gross_minor: 10000, refunded_minor: 2000, refund_state: 'partial', refund_version: 'a'.repeat(64), fulfillment_state: 'granted', original_accrual_minor: 500, current_clawback_minor: 100, expected_end: '2027-01-09T12:00:00.123456Z', review_reason: null, receipt_registration: 'pending' };
let scenario, mode, authenticated, owner, reset, paidAccess, requests, checkoutBodies, resolutionBodies, reviews, held, holdSubscription;
const errors = [], external = [], results = [];
function initialize(name = 'normal') { scenario = name; mode = 'fake'; authenticated = true; owner = true; reset = false; paidAccess = false; requests = []; checkoutBodies = []; resolutionBodies = []; reviews = [structuredClone(review)]; held = []; holdSubscription = false; }
const html = '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/global.css"><link rel="stylesheet" href="/bundle.css"></head><body><div id="root"></div><script src="/bundle.js" nonce="fixture-only-nonce"></script></body></html>';
const server = createServer({ key: await readFile(out + '/key.pem'), cert: await readFile(out + '/cert.pem') }, async (request, response) => {
  try {
    const url = new URL(request.url, 'https://localhost'); requests.push({ path: url.pathname, method: request.method });
    response.setHeader('Referrer-Policy', 'no-referrer');
    const send = (data, status = 200) => { if (response.destroyed) return; response.statusCode = status; response.setHeader('Content-Type', 'application/json'); response.setHeader('Cache-Control', 'private,no-store'); response.end(JSON.stringify(status < 400 ? { data } : { error: { code: data } })); };
    if (url.pathname.startsWith('/api/')) {
      let raw = ''; for await (const chunk of request) raw += chunk; const body = raw ? JSON.parse(raw) : {};
      if (request.method === 'POST') assert.equal(request.headers.origin, new URL(`https://${request.headers.host}`).origin);
      if (url.pathname === '/api/v1/analytics/events') { assert.deepEqual(body, { event: 'pro_view' }); return send({ recorded: true }); }
      if (url.pathname.endsWith('/auth/me')) return send({ authenticated, owner, session_reset_required: reset });
      if (url.pathname === '/api/v1/subscription') {
        const snapshot = { status: paidAccess || scenario === 'expired-active' ? 'active' : 'none', current_period_end: paidAccess ? '2027-01-09T12:00:00Z' : scenario === 'expired-active' ? '2020-01-09T12:00:00Z' : null, price_minor: 9900, canceled_at: null, mode, paid_access: paidAccess, manual_renewal: true };
        if (holdSubscription) { holdSubscription = false; held.push(() => send(snapshot)); return; } return send(snapshot);
      }
      if (url.pathname.endsWith('/subscription/checkout')) {
        assert.deepEqual(Object.keys(body).sort(), ['idempotency_key', 'receipt_email']); assert.match(body.idempotency_key, /^[a-f0-9-]{36}$/); checkoutBodies.push(body);
        if (['unknown', 'reload', 'auth-clear'].includes(scenario) && checkoutBodies.length === 1) return send('payment_provider_unavailable', 503);
        if (scenario === 'redirect' || scenario === 'reload') return send({ ...fields, mode, payment_state: 'pending', redirect_url: `https://${request.headers.host}/provider` }, 201);
        return send({ ...fields, mode, payment_state: scenario === 'review-checkout' ? 'needs_review' : 'paid', fulfillment_state: scenario === 'review-checkout' ? 'blocked' : 'granted', current_period_end: '2027-01-09T12:00:00Z', redirect_url: null });
      }
      if (url.pathname.includes('/subscription/intents/')) {
        assert.equal(url.pathname, `/api/v1/subscription/intents/${id}`);
        if (scenario === 'foreign') return send('not_found', 404);
        if (scenario === 'poll-cap') return send({ ...fields, mode, payment_state: 'created', refunded_minor: 0 });
        return send({ ...fields, mode, payment_state: scenario === 'partial' || scenario === 'full' ? 'needs_review' : 'paid', fulfillment_state: 'granted',
          refund_state: scenario === 'partial' ? 'partial' : scenario === 'full' ? 'full' : 'none', refunded_minor: scenario === 'partial' ? 2000 : scenario === 'full' ? 10000 : 0,
          receipt_registration: scenario === 'receipt' ? 'succeeded' : 'pending', current_period_end: '2027-01-09T12:00:00Z' });
      }
      if (url.pathname === '/api/v1/admin/refund-reviews') return scenario === 'owner404' ? send('not_found', 404) : send({ entries: reviews, next_cursor: null });
      if (url.pathname.includes('/refund-reviews/') && url.pathname.endsWith('/resolve')) {
        resolutionBodies.push(body); assert.equal(body.expected_end, review.expected_end); assert.equal(body.target_clawback_minor, 200);
        if (scenario === 'review-unknown' && resolutionBodies.length === 1) return send('dependency_unavailable', 503);
        if (scenario === 'review-stale' && resolutionBodies.length === 1) { reviews = [{ ...review, refund_version: 'b'.repeat(64), refunded_minor: 3000 }]; return send('stale_review', 409); }
        if (scenario === 'review-unsafe') return send('unsafe_entitlement_change', 409);
        reviews = reviews.filter(row => row.payment_id !== url.pathname.split('/').at(-2)); return send({ resolution_id: other, target_clawback_minor: 200 }, resolutionBodies.length === 1 ? 201 : 200);
      }
      return send('not_found', 404);
    }
    if (url.pathname === '/bundle.js') { response.setHeader('Content-Type', 'application/javascript'); response.end(await readFile(out + '/bundle.js')); return; }
    if (url.pathname === '/bundle.css') { response.setHeader('Content-Type', 'text/css'); response.end(await readFile(out + '/bundle.css')); return; }
    if (url.pathname === '/global.css') { response.setHeader('Content-Type', 'text/css'); response.end(await readFile(resolve(root, 'apps/web/app/globals.css'))); return; }
    if (url.pathname.startsWith('/fonts/')) { response.setHeader('Content-Type', 'font/ttf'); response.end(await readFile(resolve(root, 'apps/web/public', '.' + url.pathname))); return; }
    response.setHeader('Content-Type', 'text/html'); response.setHeader('Cache-Control', 'private,no-store');
    response.setHeader('Content-Security-Policy', "default-src 'self';script-src 'self' 'nonce-fixture-only-nonce' 'strict-dynamic';connect-src 'self';style-src 'self' 'unsafe-inline';font-src 'self';img-src 'self' data:;object-src 'none';base-uri 'self';form-action 'self';upgrade-insecure-requests");
    response.end(url.pathname === '/provider' ? '<html><body>Local payment form fixture</body></html>' : html);
  } catch (error) { errors.push({ fixture: String(error) }); response.statusCode = 500; response.end('Fixture failed'); }
});
initialize(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); const base = `https://127.0.0.1:${server.address().port}`;
const { chromium, webkit } = await import(process.env.PLAYWRIGHT_MODULE ?? '/var/lib/tarelka/browser-qe/node_modules/playwright/index.mjs');
async function createContext(browser, width = 375, iphone = false) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height: 900 }, locale: 'ru-RU', ...(iphone ? { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1' } : {}) });
  await context.route('**/*', route => { if (new URL(route.request().url()).origin !== base) { external.push(route.request().url()); return route.abort(); } return route.continue(); });
  const page = await context.newPage(); page.on('pageerror', error => errors.push({ browser: error.message })); return { context, page };
}
async function ready(page) { await page.getByLabel('Почта для чека', { exact: true }).waitFor(); await page.waitForFunction(() => !document.querySelector('input[type=email]').disabled); }
async function contact(page, email = 'receipt@example.test') { await page.getByLabel('Почта для чека', { exact: true }).fill(email); await page.getByRole('checkbox').check(); }
async function ownerDraft(page, code = 'CASE-1042') { await page.getByLabel('Итоговая корректировка комиссии, ₽').fill('2,00'); await page.getByLabel('Код подтверждающего документа').fill(code); }
const paymentPosts = () => requests.filter(row => row.path.endsWith('/checkout') && row.method === 'POST').length;
try {
  for (const [name, engine] of [['chromium', chromium], ['webkit', webkit]]) {
    const browser = await engine.launch({ headless: true, ...(name === 'chromium' ? { args: ['--ignore-certificate-errors'] } : {}) });
    try {
      for (const [width, iphone] of [[320, false], [375, false], [1280, false], [375, true]]) {
        initialize(); const { context, page } = await createContext(browser, width, iphone);
        try {
          await page.goto(base + '/pro'); await ready(page); assert.equal(paymentPosts(), 0);
          assert.match(await page.locator('main').innerText(), /Демонстрационный режим/);
          const submit = page.getByRole('button', { name: 'Проверить оплату — демо', exact: true }); assert.equal(await submit.isDisabled(), true);
          await contact(page); const box = await submit.boundingBox(); assert(box && box.width >= 44 && box.height >= 44); await submit.focus(); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab'); assert.equal(await submit.evaluate(el => document.activeElement === el && getComputedStyle(el).outlineStyle !== 'none'), true);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
          await page.screenshot({ path: `${out}/${name}-${width}-${iphone ? 'iphone' : 'browser'}-form.png`, fullPage: true });
          await submit.click(); await page.getByRole('heading', { name: 'Оплата подтверждена', exact: true }).waitFor(); assert.equal(new URL(page.url()).pathname, '/pro'); assert.equal(checkoutBodies.length, 1);
          assert.equal(await page.evaluate(() => sessionStorage.getItem('tarelka:checkout-key:v1')), null);
          await page.screenshot({ path: `${out}/${name}-${width}-${iphone ? 'iphone' : 'browser'}-purchase.png`, fullPage: true });
          await page.goto(base + '/owner'); await page.getByRole('article', { name: 'Частичный возврат', exact: true }).waitFor(); await ownerDraft(page);
          await page.screenshot({ path: `${out}/${name}-${width}-${iphone ? 'iphone' : 'browser'}-owner.png`, fullPage: true });
          await page.getByRole('button', { name: 'Зафиксировать решение', exact: true }).click(); await page.getByText('Возвратов, ожидающих решения, нет.', { exact: true }).waitFor();
          assert.equal(resolutionBodies[0].expected_end, review.expected_end); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
          results.push({ engine: name, width, iphoneUa: iphone, passed: true });
        } finally { while (held.length) held.shift()(); await context.close(); }
      }
      if (name === 'chromium') {
        for (const test of ['reload', 'auth-clear', 'redirect', 'test-mode', 'guest', 'inactive', 'paid-access', 'expired-active', 'foreign', 'partial', 'full', 'receipt', 'poll-cap', 'stale-actor', 'review-unknown', 'review-stale', 'review-unsafe', 'review-partial-unfulfilled', 'review-full-unfulfilled', 'owner404']) {
          initialize(test); if (test === 'test-mode') mode = 'test'; if (test === 'guest') authenticated = false; if (test === 'inactive') { authenticated = false; reset = true; } if (test === 'paid-access') paidAccess = true;
          if (test === 'review-partial-unfulfilled' || test === 'review-full-unfulfilled') reviews = [{ ...review, fulfillment_state: 'unfulfilled', expected_end: null,
            ...(test === 'review-full-unfulfilled' ? { refund_state: 'full', refunded_minor: 10000, original_accrual_minor: 0, current_clawback_minor: 0 } : {}) }];
          const { context, page } = await createContext(browser);
          try {
            if (test === 'poll-cap') await context.addInitScript(() => { const original = window.setTimeout; window.setTimeout = (fn, delay, ...args) => original(fn, delay === 1500 ? 1 : delay, ...args); });
            if (['foreign', 'partial', 'full', 'receipt', 'poll-cap'].includes(test)) {
              await page.goto(`${base}/pro/return?intent=${id}`);
              if (test === 'foreign') await page.getByText('Эта оплата недоступна в текущем аккаунте. Проверьте вход или обратитесь в поддержку.', { exact: true }).waitFor();
              else if (test === 'poll-cap') { await page.getByText(/Результат оплаты пока не подтверждён/).waitFor(); assert.equal(requests.filter(row => row.path.includes('/intents/')).length, 20); }
              else if (test === 'receipt') await page.getByText('Чек зарегистрирован. Это не подтверждает доставку письма.', { exact: true }).waitFor();
              else await page.getByText(new RegExp(test === 'partial' ? 'Частичный возврат: 20 ₽' : 'Полный возврат: 100 ₽')).waitFor();
              assert.equal(requests.filter(row => row.path === '/api/v1/subscription').length, 0); assert.equal(paymentPosts(), 0);
            } else if (test.startsWith('review-') || test === 'owner404') {
              await page.goto(base + '/owner');
              if (test === 'owner404') { await page.waitForFunction(() => !document.querySelector('[aria-label="Разбор возвратов"]')); assert.equal(resolutionBodies.length, 0); }
              else if (test === 'review-partial-unfulfilled' || test === 'review-full-unfulfilled') {
                await page.getByRole('combobox', { name: 'Решение по доступу', exact: true }).waitFor();
                assert.equal(await page.getByRole('combobox').evaluate(el => el.selectedOptions[0].textContent), test === 'review-partial-unfulfilled' ? 'Предоставить доступ по этой оплате' : 'Оставить без нового доступа'); assert.equal(resolutionBodies.length, 0);
              } else {
                await page.getByRole('article', { name: 'Частичный возврат', exact: true }).waitFor(); await ownerDraft(page);
                if (test === 'review-unsafe') { await page.getByRole('combobox', { name: 'Решение по доступу', exact: true }).selectOption('set_end'); await page.getByLabel('Новый срок, по времени устройства').fill('2026-12-20T12:00'); }
                await page.getByRole('button', { name: 'Зафиксировать решение', exact: true }).click();
                if (test === 'review-unknown') { await page.getByRole('button', { name: 'Повторить то же решение', exact: true }).waitFor(); assert.equal(await page.getByRole('button', { name: 'Обновить список', exact: true }).isDisabled(), true); await page.getByRole('button', { name: 'Повторить то же решение', exact: true }).click(); await page.getByText('Возвратов, ожидающих решения, нет.', { exact: true }).waitFor(); assert.deepEqual(resolutionBodies[0], resolutionBodies[1]); }
                else { await page.getByRole('button', { name: 'Обновить данные возврата', exact: true }).waitFor(); assert.equal(resolutionBodies.length, 1); if (test === 'review-stale') { await page.getByRole('button', { name: 'Обновить данные возврата', exact: true }).click(); await page.getByLabel('Код подтверждающего документа').waitFor(); assert.equal(await page.getByLabel('Код подтверждающего документа').inputValue(), ''); await ownerDraft(page, 'CASE-NEW'); await page.getByRole('button', { name: 'Зафиксировать решение', exact: true }).click(); await page.getByText('Возвратов, ожидающих решения, нет.', { exact: true }).waitFor(); assert.equal(resolutionBodies[1].expected_refund_version, 'b'.repeat(64)); assert.notEqual(resolutionBodies[0].idempotency_key, resolutionBodies[1].idempotency_key); } }
              }
            } else {
              if (test === 'stale-actor') holdSubscription = true;
              await page.goto(base + '/pro');
              if (test === 'guest' || test === 'inactive') { await page.getByRole('link', { name: test === 'guest' ? 'Войти для оплаты' : 'Продолжить через настройки', exact: true }).waitFor(); assert.equal(paymentPosts(), 0); }
              else if (test === 'paid-access') { await page.getByRole('heading', { name: 'Подписка действует', exact: true }).waitFor(); assert.equal(await page.locator('button[type=submit]').count(), 0); assert.equal(paymentPosts(), 0); }
              else if (test === 'stale-actor') { for (let n = 0; !held.length && n < 100; n++) await new Promise(resolve => setTimeout(resolve, 5)); assert(held.length); authenticated = false; await page.evaluate(() => window.dispatchEvent(new Event('n4-auth-state-changed'))); while (held.length) held.shift()(); await page.getByRole('link', { name: 'Войти для оплаты', exact: true }).waitFor(); assert.doesNotMatch(await page.locator('main').innerText(), /Подписка действует/); assert.equal(paymentPosts(), 0); }
              else {
                await ready(page); if (test === 'test-mode') await page.getByText('Тестовый магазин: используется тестовая оплата, реальные деньги не списываются.', { exact: true }).waitFor();
                await contact(page); await page.locator('button[type=submit]').click();
                if (test === 'auth-clear') { await page.getByRole('alert').waitFor(); authenticated = false; await page.evaluate(() => window.dispatchEvent(new Event('n4-auth-state-changed'))); await page.getByRole('link', { name: 'Войти для оплаты', exact: true }).waitFor(); assert.equal(await page.evaluate(() => sessionStorage.getItem('tarelka:checkout-key:v1')), null); assert.equal(await page.getByLabel('Почта для чека', { exact: true }).inputValue(), ''); assert.equal(checkoutBodies.length, 1); }
                else if (test === 'reload') { await page.getByRole('alert').waitFor(); const key = checkoutBodies[0].idempotency_key; await page.reload(); await ready(page); assert.equal(await page.getByLabel('Почта для чека', { exact: true }).inputValue(), ''); assert.equal(await page.getByRole('checkbox').isChecked(), false); await contact(page); await page.locator('button[type=submit]').click(); await page.waitForURL(base + '/provider'); assert.equal(checkoutBodies[1].idempotency_key, key); assert.deepEqual(await page.evaluate(() => Object.values(sessionStorage)), [key]); }
                else if (test === 'redirect') await page.waitForURL(base + '/provider');
                else await page.getByRole('heading', { name: 'Оплата подтверждена', exact: true }).waitFor();
              }
            }
            results.push({ engine: name, scenario: test, passed: true });
          } finally { while (held.length) held.shift()(); await context.close(); }
        }
      }
    } finally { await browser.close(); }
  }
  assert.deepEqual(errors, []); assert.deepEqual(external, []);
  await writeFile(out + '/results.json', JSON.stringify({ passed: true, results, errors, external, livePayments: 'not performed', physicalIphone: 'not measured', builtNextIntegration: 'coordinator-owned', pollingFixture: '1500ms timers accelerated only in poll-cap scenario' }, null, 2));
  console.log(JSON.stringify({ passed: true, profiles: results.filter(row => row.width).length, scenarios: results.filter(row => row.scenario).length, errors: errors.length, external: external.length, out }));
} finally { while (held.length) held.shift()(); await new Promise(resolve => server.close(resolve)); }
