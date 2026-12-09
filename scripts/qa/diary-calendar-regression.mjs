/* global process, URL, document, CSS, window, DOMException, console */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// Read-only browser fixtures; all application API calls are intercepted.
const { chromium, webkit } = await import(process.env.PLAYWRIGHT_MODULE ?? '/var/lib/tarelka/browser-qe/node_modules/playwright/index.mjs');
const base = process.env.DIARY_BASE ?? 'http://127.0.0.1:4199';
const artifacts = process.env.DIARY_ARTIFACTS ?? '/var/lib/tarelka/diary-pipeline-20261209/calendar-regression';
mkdirSync(artifacts, { recursive: true });
const local = new URL(base).hostname === '127.0.0.1' && new URL(base).protocol === 'http:';
const outcomes = [];

async function openPage(browser, offset = 0) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, bypassCSP: local });
  if (offset) await context.addInitScript((delta) => {
    const OriginalDate = Date;
    class ShiftedDate extends OriginalDate {
      constructor(...args) { super(...(args.length ? args : [OriginalDate.now() + delta])); }
      static now() { return OriginalDate.now() + delta; }
    }
    globalThis.Date = ShiftedDate;
  }, offset);
  const page = await context.newPage();
  const errors = [], warnings = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.text().includes('hydrated') || message.text().includes('hydration')) warnings.push(message.text()); });
  if (local) await page.route('**/*', async (route) => {
    if (route.request().isNavigationRequest()) {
      const response = await route.fetch(); const headers = response.headers();
      delete headers['content-security-policy']; delete headers['content-security-policy-report-only'];
      await route.fulfill({ response, headers });
    } else await route.continue();
  });
  await page.route('https://telegram.org/js/telegram-web-app.js', (route) => route.fulfill({ contentType: 'text/javascript', body: 'window.Telegram={WebApp:{initData:""}};' }));
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    const data = url.pathname === '/api/v1/diary' ? { date: url.searchParams.get('date'), entries: [], totals: { kcal: 0, protein: 0, fat: 0, carb: 0 }, by_meal: {}, streak: { days: 0, frozen_days: [] } } : { authenticated: false };
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) });
  });
  await page.goto(`${base}/diary`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => Boolean(document.querySelector('#diary-date')?.value));
  return { context, page, errors, warnings };
}
const state = (page) => page.evaluate(() => {
  const input = document.querySelector('#diary-date');
  return { value: input.value, max: input.max, rangeOverflow: input.validity.rangeOverflow, focused: document.activeElement === input, pickerOpen: CSS.supports('selector(:open)') ? input.matches(':open') : null };
});

for (const [family, engine] of [['chromium', chromium], ['webkit', webkit]]) {
  const browser = await engine.launch({ headless: true, ...(family === 'chromium' ? { args: ['--no-sandbox'] } : {}) });
  try {
    const { context, page, errors } = await openPage(browser);
    const box = await page.locator('.diary-calendar-field').boundingBox();
    await page.evaluate(() => {
      const input = document.querySelector('#diary-date'); const original = input.showPicker;
      window.__pickerCalls = 0;
      input.showPicker = function () { window.__pickerCalls++; return original?.call(this); };
    });
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const center = await state(page);
    assert.equal(await page.evaluate(() => window.__pickerCalls), 1, 'trusted center click invokes the picker');
    if (family === 'chromium') assert.equal(center.pickerOpen, true, 'center click opens native date picker');
    await page.keyboard.press('Escape');
    await page.mouse.click(box.x + box.width - 18, box.y + box.height / 2);
    const rightEdge = await state(page);
    if (family === 'chromium') assert.equal(rightEdge.pickerOpen, true, 'native indicator still opens date picker');
    await page.keyboard.press('Escape');
    await page.locator('#diary-date').focus(); await page.keyboard.press('Space');
    const keyboard = await state(page);
    if (family === 'chromium') assert.equal(keyboard.pickerOpen, true, 'native keyboard shortcut opens picker');
    await page.keyboard.press('Escape');
    await page.evaluate(() => { document.querySelector('#diary-date').showPicker = undefined; });
    await page.mouse.click(box.x + box.width - 18, box.y + box.height / 2);
    const missingApiFallback = await state(page);
    if (family === 'chromium') assert.equal(missingApiFallback.pickerOpen, true, 'native indicator works without showPicker API');
    await page.keyboard.press('Escape');
    await page.evaluate(() => { document.querySelector('#diary-date').showPicker = () => { throw new DOMException('Synthetic unavailable picker', 'NotAllowedError'); }; });
    await page.mouse.click(box.x + box.width - 18, box.y + box.height / 2);
    const throwingApiFallback = await state(page);
    if (family === 'chromium') assert.equal(throwingApiFallback.pickerOpen, true, 'native indicator survives throwing showPicker');
    assert.deepEqual(errors, [], 'calendar interactions have no unhandled page errors');
    outcomes.push({ family, scenario: 'trusted date button center, native indicator, keyboard and unsupported picker fallback', center, rightEdge, keyboard, missingApiFallback, throwingApiFallback, errors });
    await context.close();

    const midnight = await openPage(browser, 86_400_000);
    const afterMidnight = await state(midnight.page);
    assert.equal(afterMidnight.max, afterMidnight.value, 'hydrated next-day date has matching current maximum');
    assert.equal(afterMidnight.rangeOverflow, false, 'hydrated today remains selectable after server/client day boundary');
    assert.deepEqual(midnight.warnings, [], 'date boundary does not cause hydration mismatch');
    assert.deepEqual(midnight.errors, [], 'date boundary has no page errors');
    outcomes.push({ family, scenario: 'server and client crossing Moscow midnight preserve valid today maximum', state: afterMidnight, hydrationWarnings: midnight.warnings });
    await midnight.context.close();
  } finally { await browser.close(); }
}
const result = { base, outcomes, limitations: ['All API responses are synthetic and no user content or server state is changed.', 'A client clock shifted by one day simulates the server/client Moscow-day boundary.', 'Chromium :open assertions verify a native popup; WebKit verifies trusted showPicker invocation and absence of errors, not an operating-system picker on a physical iPhone.', 'Only local HTTP development navigation responses remove CSP; HTTPS runs preserve actual CSP.'] };
writeFileSync(path.join(artifacts, 'results.json'), JSON.stringify(result, null, 2), { mode: 0o600 });
console.log(JSON.stringify(result));
