/* global document, navigator, window, process, URL, setTimeout, DOMException, Event, console */
// Node22 --import tsx; actual source API + own allowlisted PostgreSQL, actual Next browser UI.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cabinetBrowserFixture } from './partner-cabinet-fixture.ts';
const { chromium } = await import(process.env.PARTNER_PLAYWRIGHT_PATH ?? '/var/lib/tarelka/browser-qe/node_modules/playwright/index.mjs');
const root = fileURLToPath(new URL('../..', import.meta.url));
const out = process.env.PARTNER_BROWSER_OUTPUT;
assert(out, 'PARTNER_BROWSER_OUTPUT required outside repository');
await mkdir(out, { recursive: true });
const fixture = await cabinetBrowserFixture();
const socket = createServer(); await new Promise((resolve) => socket.listen(0, '127.0.0.1', resolve));
const port = socket.address().port; await new Promise((resolve) => socket.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const next = spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'start', '--hostname', '127.0.0.1', '-p', String(port)],
  { cwd: path.join(root, 'apps/web'), env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = ''; next.stdout.on('data', (b) => { serverLog += b; }); next.stderr.on('data', (b) => { serverLog += b; });
let browser;
const results = [];
const diagnostics = [];
let currentPage;
try {
  for (let i = 0; i < 120 && !serverLog.includes('Ready in'); i++) {
    if (next.exitCode !== null) throw new Error('Own Next process exited during startup');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    await context.addCookies([{ name: 'n4_session', value: fixture.a.token, url: origin, httpOnly: true, sameSite: 'Lax' }]);
    const page = await context.newPage(); currentPage = page;
    page.on('pageerror', (error) => diagnostics.push({ error: error.message }));
    let holdCursor = false, releaseCursor, startedCursor;
    let cursorStarted = new Promise((resolve) => { startedCursor = resolve; });
    const held = new Promise((resolve) => { releaseCursor = resolve; });
    await page.route('**/*', async (route) => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) return route.abort(); // no external scripts/providers/senders
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const result = await fixture.app.inject({ method: request.method(), url: url.pathname + url.search,
        headers: await request.allHeaders(), payload: request.postData() ?? undefined });
      diagnostics.push({ path: url.pathname, status: result.statusCode });
      if (holdCursor && url.pathname.endsWith('/earnings') && url.searchParams.has('cursor')) { startedCursor(); await held; }
      await route.fulfill({ status: result.statusCode, contentType: 'application/json', headers: { 'cache-control': 'no-store' }, body: result.body });
    });
    await page.goto(`${origin}/cabinet`);
    const referral = page.getByLabel('Ссылка · BROWSE1', { exact: true });
    await referral.waitFor();
    assert.equal(await referral.inputValue(), 'https://tarelka.test/r/BROWSE1');
    assert.equal(await page.getByRole('button', { name: 'Копировать ссылку', exact: true }).count(), 1);
    await page.getByRole('button', { name: 'Копировать ссылку', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Ссылка скопирована' }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'https://tarelka.test/r/BROWSE1');
    // Inject explicit browser API denial, then prove manual readable/selectable fallback.
    await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new DOMException('Denied', 'NotAllowedError'); } } }); });
    await page.getByRole('button', { name: 'Копировать ссылку', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Не удалось скопировать' }).waitFor();
    assert.equal(await referral.evaluate((el) => el.selectionEnd - el.selectionStart), 'https://tarelka.test/r/BROWSE1'.length);
    assert.equal(await page.locator('.cabinet__entries .cabinet__entry').count(), 50);
    for (let i = 0; i < 4; i++) {
      const more = page.getByRole('button', { name: 'Показать ещё', exact: true });
      await more.click();
      await page.waitForFunction((n) => document.querySelectorAll('.cabinet__entries .cabinet__entry').length === n, Math.min(205, 50 * (i + 2)));
    }
    assert.equal(await page.locator('.cabinet__entries .cabinet__entry').count(), 205);
    assert.equal(await page.getByRole('button', { name: 'Показать ещё', exact: true }).count(), 0);
    assert(await page.getByText('205,00 ₽', { exact: true }).count() >= 1);
    assert(await page.getByText(/Атрибуция прошлых событий неполная/).isVisible());
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.screenshot({ path: path.join(out, `cabinet-${viewport.width}.png`), fullPage: true });
    // Delayed A page must not append to B after a focus/actor change.
    await page.getByRole('button', { name: 'Обновить историю', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.cabinet__entries .cabinet__entry').length === 50);
    holdCursor = true; cursorStarted = new Promise((resolve) => { startedCursor = resolve; });
    await page.getByRole('button', { name: 'Показать ещё', exact: true }).click(); await cursorStarted;
    await context.addCookies([{ name: 'n4_session', value: fixture.b.token, url: origin, httpOnly: true, sameSite: 'Lax' }]);
    await page.evaluate(() => { window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('focus')); });
    await page.getByLabel('Ссылка · BROWSE2', { exact: true }).waitFor();
    releaseCursor(); await page.waitForTimeout(100);
    assert.equal(await page.getByLabel('Ссылка · BROWSE1', { exact: true }).count(), 0);
    assert.equal(await page.locator('.cabinet__entries .cabinet__entry').count(), 0);
    results.push({ viewport, checks: ['own/blocked links', 'real clipboard success', 'injected clipboard denial manual selection', '205 paginated entries and full totals', 'mobile overflow', 'delayed old actor response discarded'] });
    await context.close();
  }
  // The actual /r page applies a weak link and gives a visible outcome, without payments.
  const context = await browser.newContext();
  await context.addCookies([{ name: 'n4_session', value: fixture.b.token, url: origin }]);
  const page = await context.newPage();
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const result = await fixture.app.inject({ method: route.request().method(), url: url.pathname + url.search,
      headers: await route.request().allHeaders(), payload: route.request().postData() ?? undefined });
    await route.fulfill({ status: result.statusCode, contentType: 'application/json', body: result.body });
  });
  await page.goto(`${origin}/r/${fixture.a.code}`);
  await page.getByRole('link', { name: 'Начать — сфотографировать еду' }).waitFor();
  assert.equal((await fixture.pool.query(`SELECT count(*)::int n FROM growth_event WHERE type='referral_visit'`)).rows[0].n, 31);
  await context.close();
  results.push({ checks: ['actual referral page creates one accepted deeplink visit'] });
  await writeFile(path.join(out, 'results.json'), JSON.stringify({ origin, results, passed: true }, null, 2));
  console.log(`Browser PASS: desktop/mobile, links, clipboard, 205 entries, actor switch, actual referral. Artifacts: ${out}`);
} catch (error) {
  await currentPage?.screenshot({ path: path.join(out, 'failure.png'), fullPage: true }).catch(() => {});
  await writeFile(path.join(out, 'diagnostics.json'), JSON.stringify(diagnostics, null, 2));
  throw error;
} finally {
  await browser?.close();
  next.kill('SIGTERM');
  await new Promise((resolve) => { if (next.exitCode !== null) resolve(); else next.once('exit', resolve); });
  await writeFile(path.join(out, 'next.log'), serverLog);
  await fixture.close();
}
