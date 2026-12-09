/* global document, window, process, URL, setTimeout, Event, console, requestAnimationFrame */
// Regression for reviewed AC5: production UI + source API + own synthetic PostgreSQL.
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
const codeA = (await fixture.pool.query(`SELECT id FROM partner_code WHERE code=$1`, [fixture.a.code])).rows[0].id;
const codeB = (await fixture.pool.query(`SELECT id FROM partner_code WHERE code=$1`, [fixture.b.code])).rows[0].id;
// A has distinct day=20, week=30, all=40; B has all=2, so stale actor/window data is observable.
await fixture.pool.query(`UPDATE growth_event SET created_at=now()-interval '3 days'
  WHERE id IN (SELECT id FROM growth_event WHERE partner_code_id=$1 ORDER BY id LIMIT 10)`, [codeA]);
await fixture.pool.query(`INSERT INTO growth_event(type,device_session_id,partner_code_id,created_at)
  SELECT 'referral_visit',$1,$2,now()-interval '10 days' FROM generate_series(1,10)`, [fixture.a.sessionId, codeA]);
await fixture.pool.query(`INSERT INTO growth_event(type,device_session_id,partner_code_id)
  SELECT 'referral_visit',$1,$2 FROM generate_series(1,2)`, [fixture.b.sessionId, codeB]);
const socket = createServer(); await new Promise((resolve) => socket.listen(0, '127.0.0.1', resolve));
const port = socket.address().port; await new Promise((resolve) => socket.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const next = spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'start', '--hostname', '127.0.0.1', '-p', String(port)],
  { cwd: path.join(root, 'apps/web'), env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = ''; next.stdout.on('data', (b) => { serverLog += b; }); next.stderr.on('data', (b) => { serverLog += b; });
let browser, currentPage, closing = false;
const results = [], requests = [], releases = [];
try {
  for (let i = 0; i < 120 && !serverLog.includes('Ready in'); i++) {
    if (next.exitCode !== null) throw new Error('Own Next process exited during startup');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport });
    await context.addCookies([{ name: 'n4_session', value: fixture.a.token, url: origin, httpOnly: true, sameSite: 'Lax' }]);
    const page = await context.newPage(); currentPage = page;
    let hold;
    const holdWindow = (windowName) => {
      let start, release;
      const started = new Promise((resolve) => { start = resolve; });
      const wait = new Promise((resolve) => { release = resolve; });
      hold = { windowName, matched: false, start, wait };
      releases.push(release);
      return { started, release };
    };
    await page.route('**/*', async (route) => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const headers = await request.allHeaders();
      const result = await fixture.app.inject({ method: request.method(), url: url.pathname + url.search, headers, payload: request.postData() ?? undefined });
      if (url.pathname.endsWith('/partner/dashboard')) {
        requests.push({ viewport: viewport.width, actor: headers.cookie?.includes(fixture.a.token) ? 'A' : 'B', window: url.searchParams.get('window'), count: result.json().data?.referral_visits });
        if (hold && !hold.matched && url.searchParams.get('window') === hold.windowName) { hold.matched = true; hold.start(); await hold.wait; }
      }
      await route.fulfill({ status: result.statusCode, contentType: 'application/json', headers: { 'cache-control': 'no-store' }, body: result.body }).catch((error) => { if (!closing) throw error; });
    });
    const visits = page.locator('.tile').filter({ has: page.locator('.tile__label', { hasText: /^принятые переходы по ссылке$/ }) }).locator('.tile__value');
    const label = { day: 'день', week: 'неделя', all: 'всё время' };
    const response = () => page.waitForResponse((res) => new URL(res.url()).pathname.endsWith('/partner/dashboard'));
    const expectSelection = async (windowName, count) => {
      await page.waitForFunction((expected) => [...document.querySelectorAll('.tile')].find((tile) => tile.querySelector('.tile__label')?.textContent === 'принятые переходы по ссылке')?.querySelector('.tile__value')?.textContent === String(expected), count);
      assert.equal(await visits.textContent(), String(count));
      assert((await page.getByRole('button', { name: label[windowName], exact: true }).getAttribute('class')).includes('btn--primary'));
    };
    const select = async (windowName, count) => {
      const pending = response(); await page.getByRole('button', { name: label[windowName], exact: true }).click();
      const actual = await pending; assert.equal(new URL(actual.url()).searchParams.get('window'), windowName);
      await expectSelection(windowName, count);
    };
    const refresh = async (event, windowName, count) => {
      const pending = response();
      await page.evaluate((kind) => {
        if (kind === 'focus') { window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('focus')); }
        if (kind === 'storage') window.dispatchEvent(new Event('storage'));
        if (kind === 'visibility') {
          let hidden = true; Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => hidden ? 'hidden' : 'visible' });
          document.dispatchEvent(new Event('visibilitychange')); hidden = false; document.dispatchEvent(new Event('visibilitychange'));
        }
      }, event);
      const actual = await pending;
      assert.equal(new URL(actual.url()).searchParams.get('window'), windowName, `${event} must preserve selected ${windowName}`);
      await expectSelection(windowName, count);
    };
    const releaseAndSettle = async (held) => {
      const pending = response(); held.release(); const actual = await pending; await actual.finished();
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    };
    await page.goto(`${origin}/cabinet`); await visits.waitFor(); await expectSelection('week', 30);
    await select('day', 20); await refresh('focus', 'day', 20);
    await select('all', 40); await refresh('focus', 'all', 40);
    await refresh('storage', 'all', 40); await refresh('visibility', 'all', 40);
    // Same actor, two different periods: a held older day must not overwrite latest all.
    const oldDay = holdWindow('day'); await page.getByRole('button', { name: 'день', exact: true }).click(); await oldDay.started;
    await select('all', 40); await releaseAndSettle(oldDay); await expectSelection('all', 40);
    // A -> B -> A period selection: checking only the selected name would accept obsolete all=40.
    await select('day', 20);
    const oldAll = holdWindow('all'); await page.getByRole('button', { name: 'всё время', exact: true }).click(); await oldAll.started;
    await select('day', 20);
    const extra = (await fixture.pool.query(`INSERT INTO growth_event(type,device_session_id,partner_code_id,created_at)
      SELECT 'referral_visit',$1,$2,now()-interval '20 days' FROM generate_series(1,5) RETURNING id`, [fixture.a.sessionId, codeA])).rows.map((row) => row.id);
    await select('all', 45); await releaseAndSettle(oldAll); await expectSelection('all', 45);
    // Actor generation still wins over an older same-window response.
    const oldActor = holdWindow('all'); await page.evaluate(() => window.dispatchEvent(new Event('storage'))); await oldActor.started;
    await context.addCookies([{ name: 'n4_session', value: fixture.b.token, url: origin, httpOnly: true, sameSite: 'Lax' }]);
    await refresh('focus', 'all', 2); await releaseAndSettle(oldActor); await expectSelection('all', 2);
    assert.equal(await page.getByLabel('Ссылка · BROWSE1', { exact: true }).count(), 0);
    await page.screenshot({ path: path.join(out, `period-${viewport.width}.png`), fullPage: false });
    results.push({ viewport, passed: ['day20 survives blur/focus', 'all40 survives blur/focus/storage/visibility', 'held day20 cannot overwrite all40', 'held all40 cannot overwrite latest all45 after day/all switch', 'held actor A45 cannot overwrite B2 with all selected'] });
    await fixture.pool.query('DELETE FROM growth_event WHERE id=ANY($1::uuid[])', [extra]);
    await context.close();
  }
  await writeFile(path.join(out, 'results.json'), JSON.stringify({ origin, results, requests, passed: true }, null, 2));
  console.log(`Period browser PASS: desktop/mobile selected-window refresh, latest-period sequence, actor fence. Artifacts: ${out}`);
} catch (error) {
  await currentPage?.screenshot({ path: path.join(out, 'failure.png'), fullPage: false }).catch(() => {});
  await writeFile(path.join(out, 'failure.json'), JSON.stringify({ message: error.message, requests }, null, 2));
  throw error;
} finally {
  closing = true; for (const release of releases) release();
  await browser?.close(); next.kill('SIGTERM');
  await new Promise((resolve) => { if (next.exitCode !== null) resolve(); else next.once('exit', resolve); });
  await writeFile(path.join(out, 'next.log'), serverLog); await fixture.close();
}
