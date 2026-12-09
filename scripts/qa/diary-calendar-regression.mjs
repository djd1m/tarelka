/* global process, document, window, innerWidth, console, URL, Event */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const { chromium, webkit } = await import(process.env.PLAYWRIGHT_MODULE ?? '/var/lib/tarelka/browser-qe/node_modules/playwright/index.mjs');
const base = process.env.DIARY_BASE ?? 'https://127.0.0.1:4295';
const artifacts = process.env.DIARY_ARTIFACTS ?? '/var/lib/tarelka/four-features-20261209/calendar-photo-markers/implementation-evidence/browser';
mkdirSync(artifacts, { recursive: true });
const today = '2026-12-09', yesterday = '2026-12-08';
const outcomes = [];
const shift = (date, delta) => { const d = new Date(`${date}T12:00Z`); d.setUTCDate(d.getUTCDate() + delta); return d.toISOString().slice(0, 10); };
const monthShift = (date, delta) => { const d = new Date(`${date}T12:00Z`), n = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + delta); const max = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(n, max)); return d.toISOString().slice(0, 10); };

async function profile(family, engine, width) {
  const browser = await engine.launch({ headless: true, ...(family === 'chromium' ? { args: ['--no-sandbox'] } : {}) });
  const context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: width < 768, isMobile: width < 768, ignoreHTTPSErrors: true });
  let actor = 'A', mode = 'ok', held = [], markerRequests = [], dayRequests = [], photoRequests = [], authenticated = true;
  const errors = [], warnings = [];
  await context.addInitScript(() => {
    const NativeDate = Date;
    class FixtureDate extends NativeDate { constructor(...args) { super(...(args.length ? args : ['2026-12-09T12:00:00Z'])); } static now() { return new NativeDate('2026-12-09T12:00:00Z').getTime(); } }
    window.Date = FixtureDate;
    window.Telegram = { WebApp: { initData: '', ready() {} } };
  });
  await context.route('https://telegram.org/js/telegram-web-app.js', (route) => route.fulfill({ contentType: 'text/javascript', body: 'window.Telegram={WebApp:{initData:"",ready(){}}};' }));
  const fulfill = (route, data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ data }) });
  await context.route('**/api/**', async (route) => {
    const url = new URL(route.request().url()), pathname = url.pathname;
    if (pathname.includes('/photo') && pathname !== '/api/v1/diary/photo-days') photoRequests.push(pathname);
    if (pathname === '/api/v1/diary') { const date = url.searchParams.get('date'); dayRequests.push(date); return fulfill(route, { date, entries: [], totals: { kcal: 0, protein: 0, fat: 0, carb: 0 }, by_meal: {}, streak: { days: 0, frozen_days: [] } }); }
    if (pathname === '/api/v1/diary/photo-days') {
      const month = url.searchParams.get('month'); markerRequests.push(month);
      if (mode === 'hold') { held.push({ route, month, actor }); return; }
      if (mode === 'network') return route.abort('failed');
      if (mode === 'error') return fulfill(route, {}, 503);
      if (mode === 'malformed') return fulfill(route, { month, days: [`${month}-40`] });
      return fulfill(route, { month, days: mode === 'empty' ? [] : [`${month}-${mode === 'combined' ? '09' : actor === 'A' ? '08' : '07'}`] });
    }
    if (pathname === '/api/v1/auth/logout') { actor = 'anonymous'; authenticated = false; return fulfill(route, { logged_out: true }); }
    if (pathname === '/api/v1/auth/login') { actor = 'B'; authenticated = true; return fulfill(route, { email: 'b@fixture.test' }); }
    if (pathname === '/api/v1/auth/me') return fulfill(route, { authenticated, email: null, telegram_linked: true, partner: false, owner: false, tier: 'free' });
    return fulfill(route, {});
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (/hydration|hydrated/i.test(message.text())) warnings.push(message.text()); });
  const dialog = page.locator('.diary-photo-calendar');
  const trigger = page.locator('#diary-date');
  const active = () => page.evaluate(() => document.activeElement?.getAttribute('data-date'));
  const chosen = () => trigger.getAttribute('data-date');
  const open = async () => { await trigger.click(); await page.waitForFunction(() => document.querySelector('.diary-photo-calendar')?.open); };
  const waitOk = () => page.getByText('Отметки снимков загружены.', { exact: true }).waitFor();
  const record = (name, details = {}) => outcomes.push({ family, width, name, ...details });
  try {
    const response = await page.goto(`${base}/diary`, { waitUntil: 'networkidle' });
    assert(response.headers()['content-security-policy']?.includes('upgrade-insecure-requests'), 'Production CSP retained over loopback HTTPS');
    await trigger.waitFor(); assert.equal(await chosen(), today); assert.equal(await trigger.getAttribute('data-max'), today);
    await trigger.focus(); await page.keyboard.press('Enter'); await waitOk();
    assert.equal(await active(), today, 'Opening focuses selected day');
    assert.equal(await dialog.locator('button[data-date][tabindex="0"]').count(), 1);
    assert.match(await dialog.locator(`[data-date="${yesterday}"]`).getAttribute('aria-label'), /есть снимки еды/);
    assert.equal(await dialog.locator(`[data-date="${today}"]`).getAttribute('aria-current'), 'date');
    assert.equal(await dialog.locator(`[data-date="${shift(today, 1)}"]`).isDisabled(), true);
    const geometry = await dialog.evaluate((el) => ({ box: el.getBoundingClientRect().toJSON(), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, viewport: innerWidth, pageOverflow: document.documentElement.scrollWidth > innerWidth, buttons: [...el.querySelectorAll('button[data-date]')].map((button) => { const b = button.getBoundingClientRect(); return { width: b.width, height: b.height, left: b.left, right: b.right }; }) }));
    assert.equal(geometry.pageOverflow, false); assert(geometry.scrollWidth <= geometry.clientWidth, 'Calendar has no clipped horizontal grid');
    for (const box of geometry.buttons) assert(box.width >= 43.99 && box.height >= 43.99 && box.left >= 0 && box.right <= width, JSON.stringify(box));
    await page.keyboard.press('ArrowLeft'); assert.equal(await active(), yesterday);
    await page.keyboard.press('Home'); assert.equal(await active(), '2026-12-07');
    await page.keyboard.press('End'); assert.equal(await active(), today, 'Sunday after today clamps');
    await page.keyboard.press('PageUp'); assert.equal(await active(), '2026-11-09'); await waitOk();
    await page.keyboard.press('Home'); assert.equal(await active(), '2026-11-09');
    await page.keyboard.press('End'); assert.equal(await active(), '2026-11-15');
    await page.keyboard.press('ArrowUp'); assert.equal(await active(), '2026-11-08');
    await page.keyboard.press('ArrowRight'); assert.equal(await active(), '2026-11-09');
    await page.keyboard.press('PageDown'); assert.equal(await active(), today);
    const prev = dialog.getByRole('button', { name: 'Предыдущий месяц', exact: true }), close = dialog.getByRole('button', { name: 'Закрыть', exact: true });
    await close.focus(); await page.keyboard.press('Tab'); assert(await prev.evaluate((el) => el === document.activeElement));
    await page.keyboard.press('Shift+Tab'); assert(await close.evaluate((el) => el === document.activeElement));
    await page.keyboard.press('Escape'); assert.equal(await dialog.evaluate((el) => el.open), false); assert(await trigger.evaluate((el) => el === document.activeElement));
    await trigger.press('Space'); await waitOk();
    const dayButton = dialog.locator(`[data-date="${yesterday}"]`);
    if (width < 768) await dayButton.tap(); else await dayButton.click();
    assert.equal(await chosen(), yesterday); assert.equal(dayRequests.at(-1), yesterday); assert.equal(await dialog.evaluate((el) => el.open), false);
    await page.getByRole('button', { name: 'Сегодня', exact: true }).click(); assert.equal(await chosen(), today);
    await open(); await waitOk();
    await page.screenshot({ path: path.join(artifacts, `${family}-${width}.png`), fullPage: true });
    record('SC-CAL-4 keyboard, modal focus, real touch selection and unclipped 44px geometry', { geometry, touch: width < 768 });
    await page.keyboard.press('Escape');
    mode = 'combined'; await open(); await waitOk();
    const combined = dialog.locator(`[data-date="${today}"]`);
    assert.equal(await combined.getAttribute('data-marked'), 'true'); assert.equal(await combined.getAttribute('aria-current'), 'date');
    assert.equal(await combined.locator('..').getAttribute('aria-selected'), 'true');
    assert.equal(await combined.locator('.diary-photo-calendar__dot').count(), 1);
    assert.match(await combined.getAttribute('aria-label'), /сегодня, выбранная дата, есть снимки еды/);
    await page.keyboard.press('Escape');

    for (const failure of ['error', 'malformed', 'network']) {
      mode = failure; await open(); await page.getByRole('alert').filter({ hasText: 'Не удалось загрузить отметки' }).waitFor();
      assert.equal(await dialog.locator('[data-marked]').count(), 0);
      await dialog.locator(`[data-date="${yesterday}"]`).click(); assert.equal(await chosen(), yesterday, 'Dates work despite marker failure');
      await open(); await page.getByRole('alert').filter({ hasText: 'Не удалось загрузить отметки' }).waitFor();
      mode = 'ok'; await dialog.getByRole('button', { name: 'Повторить', exact: true }).click(); await waitOk(); await page.keyboard.press('Escape');
    }
    mode = 'empty'; await open(); await page.getByText('В этом месяце нет отметок.', { exact: true }).waitFor(); await page.keyboard.press('Escape');
    record('SC-CAL-5/6 network, 5xx and malformed replies remain errors; retry, empty and date choice stay distinct');

    for (const late of ['success', 'error']) {
      mode = 'hold'; await open(); await page.waitForFunction(() => document.querySelector('.diary-photo-calendar')?.open); await page.waitForTimeout(40);
      const old = held.pop(); assert(old);
      mode = 'ok'; await page.keyboard.press('PageUp'); await waitOk();
      const expectedMonth = monthShift(await chosen(), -1).slice(0, 7);
      assert.equal(markerRequests.at(-1), expectedMonth);
      await fulfill(old.route, { month: old.month, days: [`${old.month}-01`] }, late === 'error' ? 503 : 200).catch(() => {});
      await page.waitForTimeout(40);
      assert.equal(await dialog.locator('[data-marked]').getAttribute('data-date'), `${expectedMonth}-08`);
      assert.equal(await dialog.locator('[role="alert"]').count(), 0); await page.keyboard.press('Escape');
    }
    record('SC-CAL-5 latest visible month survives late old success and error');

    // Exercise real auth wrapper broadcasts from a background settings page. Neither account
    // A nor B has an email/role distinction in /me; the persistent device cookie is unchanged.
    const settings = await context.newPage(); await settings.goto(`${base}/settings`, { waitUntil: 'networkidle' });
    await settings.getByRole('button', { name: 'Выйти на этом устройстве', exact: true }).waitFor();
    for (const lateOwner of ['success', 'error']) {
      actor = 'A'; authenticated = true;
      await page.bringToFront(); mode = 'hold'; await open(); await page.waitForTimeout(40); const oldA = held.pop(); assert(oldA);
      await settings.getByRole('button', { name: 'Выйти на этом устройстве', exact: true }).evaluate((el) => el.click());
      await page.waitForFunction(() => !document.querySelector('.diary-photo-calendar').open);
      assert.equal(await dialog.locator('[data-marked]').count(), 0);
      await settings.locator('#auth-email').waitFor(); await settings.locator('#auth-email').fill('b@fixture.test'); await settings.locator('#auth-password').fill('fixture-password');
      await settings.locator('form').evaluate((el) => el.requestSubmit()); await settings.getByRole('button', { name: 'Выйти на этом устройстве', exact: true }).waitFor();
      mode = 'ok'; await open(); await waitOk();
      await fulfill(oldA.route, { month: oldA.month, days: [`${oldA.month}-08`] }, lateOwner === 'error' ? 503 : 200).catch(() => {}); await page.waitForTimeout(40);
      assert.equal(await dialog.locator('[data-marked]').getAttribute('data-date'), `${(await chosen()).slice(0, 7)}-07`);
      assert.equal(await dialog.locator('[role="alert"]').count(), 0);
      await page.keyboard.press('Escape');
    }
    await open(); await waitOk();
    await settings.close();
    // Page lifecycle events clear cached marks; reopening always rereads current ownership.
    const before = markerRequests.length;
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    assert.equal(await dialog.evaluate((el) => el.open), false); assert.equal(await dialog.locator('[data-marked]').count(), 0);
    await page.evaluate(() => window.dispatchEvent(new Event('pageshow'))); await open(); await waitOk(); assert.equal(markerRequests.length, before + 1);
    await page.keyboard.press('Escape');
    record('SC-CAL-3 same-cookie A→anonymous→B invalidation, identical Telegram flags and late A success/error; page return refresh');
    assert.deepEqual(errors, []); assert.deepEqual(warnings, []); assert.deepEqual(photoRequests, [], 'Calendar never asks for an image');
    record('SC-CAL-6 production CSP hydration and no image requests', { markerRequests: markerRequests.length, errors, warnings });
  } finally { await context.close(); await browser.close(); }
}
for (const [family, engine] of [['chromium', chromium], ['webkit', webkit]]) for (const width of [320, 375, 1280]) await profile(family, engine, width);
// SSR renders the stable loading shell; browser dates may cross Moscow midnight.
for (const [family, engine] of [['chromium', chromium], ['webkit', webkit]]) {
  const browser = await engine.launch({ headless: true, ...(family === 'chromium' ? { args: ['--no-sandbox'] } : {}) });
  try {
    for (const date of ['2020-01-01', '2024-03-31', '2026-12-10']) {
      const context = await browser.newContext({ viewport: { width: 320, height: 900 }, ignoreHTTPSErrors: true });
      await context.addInitScript((day) => { const NativeDate = Date; class FixtureDate extends NativeDate { constructor(...args) { super(...(args.length ? args : [window.__calendarNow ?? `${day}T12:00Z`])); } static now() { return new NativeDate(window.__calendarNow ?? `${day}T12:00Z`).getTime(); } } window.Date = FixtureDate; window.Telegram = { WebApp: { initData: '', ready() {} } }; }, date);
      await context.route('https://telegram.org/js/telegram-web-app.js', (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
      const requests = [], warnings = [];
      await context.route('**/api/**', (route) => { const url = new URL(route.request().url()); const chosen = url.searchParams.get('date'); if (chosen) requests.push(chosen); const data = chosen ? { date: chosen, entries: [], totals: { kcal: 0, protein: 0, fat: 0, carb: 0 }, by_meal: {}, streak: { days: 0, frozen_days: [] } } : { month: url.searchParams.get('month'), days: [] }; return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) }); });
      const page = await context.newPage(); page.on('console', (message) => { if (/hydration|hydrated/i.test(message.text())) warnings.push(message.text()); });
      await page.goto(`${base}/diary`, { waitUntil: 'networkidle' });
      const trigger = page.locator('#diary-date'); await trigger.waitFor(); assert.equal(await trigger.getAttribute('data-date'), date); assert.equal(await trigger.getAttribute('data-max'), date);
      await trigger.press('Enter');
      const dialog = page.locator('.diary-photo-calendar'); await page.getByText('В этом месяце нет отметок.', { exact: true }).waitFor();
      if (date === '2020-01-01') {
        assert(await dialog.getByRole('button', { name: 'Предыдущий месяц', exact: true }).isDisabled());
        for (const key of ['ArrowLeft', 'ArrowUp', 'Home', 'PageUp']) { await page.keyboard.press(key); assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-date')), date); }
      } else if (date === '2024-03-31') {
        await page.keyboard.press('PageUp'); assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-date')), '2024-02-29');
        await page.keyboard.press('Enter'); assert.equal(requests.at(-1), '2024-02-29');
      } else {
        assert(await dialog.getByRole('button', { name: 'Следующий месяц', exact: true }).isDisabled());
        assert(await dialog.locator('[data-date="2026-12-11"]').isDisabled());
        await page.evaluate(() => { window.__calendarNow = '2026-12-11T12:00Z'; window.dispatchEvent(new Event('focus')); });
        await page.waitForFunction(() => document.querySelector('#diary-date').getAttribute('data-max') === '2026-12-11');
        await dialog.locator('[data-date="2026-12-11"]').click();
        assert.equal(requests.at(-1), '2026-12-11', 'An already mounted diary accepts the new Moscow day after return');
      }
      assert.deepEqual(warnings, []);
      outcomes.push({ family, width: 320, name: 'SC-CAL-6 Moscow midnight hydration, earliest date and leap-month keyboard boundaries', date, requests, hydrationWarnings: warnings });
      await context.close();
    }
  } finally { await browser.close(); }
}
writeFileSync(path.join(artifacts, 'results.json'), JSON.stringify({ base, outcomes, limitations: ['Synthetic APIs, with no user photos or real authentication requests.', 'Viewport/touch emulation does not prove a physical iPhone or assistive technology session.', 'Production CSP is preserved through self-signed loopback HTTPS; certificate validation alone is bypassed.'] }, null, 2));
console.log(JSON.stringify({ base, profiles: 6, scenarios: outcomes.length, results: path.join(artifacts, 'results.json') }));
