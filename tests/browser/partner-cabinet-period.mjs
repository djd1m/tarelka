/* global document, window, process, URL, setTimeout, Event, console, requestAnimationFrame */
// Regression for reviewed AC5: production UI + source API + own synthetic PostgreSQL.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cabinetBrowserFixture, testWebEnv } from './partner-cabinet-fixture.ts';
const { chromium } = await import(process.env.PARTNER_PLAYWRIGHT_PATH ?? '/var/lib/tarelka/browser-qe/node_modules/playwright/index.mjs');
const root = fileURLToPath(new URL('../..', import.meta.url));
const out = process.env.PARTNER_BROWSER_OUTPUT;
assert(out, 'PARTNER_BROWSER_OUTPUT required outside repository');
await mkdir(out, { recursive: true });
const fixture = await cabinetBrowserFixture();
const codeA = fixture.a.codeId, codeB = fixture.b.codeId;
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
  { cwd: path.join(root, 'apps/web'), env: testWebEnv, stdio: ['ignore', 'pipe', 'pipe'] });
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
    const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
    await context.addCookies([{ name: 'n4_session', value: fixture.a.token, url: origin, httpOnly: true, sameSite: 'Lax' }]);
    const page = await context.newPage(); currentPage = page;
    let hold;
    const holdWindow = (windowName, code = null) => {
      const started = Promise.withResolvers(), held = Promise.withResolvers(), settled = Promise.withResolvers();
      hold = { windowName, code, matched: false, started, held, settled };
      releases.push(held.resolve);
      return { started: started.promise, release: held.resolve, settled: settled.promise };
    };
    await page.route('**/*', async (route) => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const headers = await request.allHeaders();
      const result = await fixture.app.inject({ method: request.method(), url: url.pathname + url.search, headers, payload: request.postData() ?? undefined });

      let delayed;
      if (url.pathname.endsWith('/partner/report')) {
        const windowName = url.searchParams.get('window'), code = url.searchParams.get('code');
        requests.push({ viewport: viewport.width, actor: headers.cookie?.includes(fixture.a.token) ? 'A' : 'B',
          window: windowName, code, count: result.json().data?.referral_visits });
        if (hold && !hold.matched && windowName === hold.windowName && code === hold.code) {
          delayed = hold;
          delayed.matched = true;
          delayed.started.resolve();
          await delayed.held.promise;
        }
      }
      try {
        await route.fulfill({ status: result.statusCode, contentType: 'application/json',
          headers: { 'cache-control': 'no-store' }, body: result.body });
      } catch (error) { if (!closing) throw error; }
      finally { delayed?.settled.resolve(); }
    });
    const report = page.locator('#traffic');
    const visits = report.getByText('Принятые переходы', { exact: true }).locator('..').locator('b');
    const accounts = report.getByText('Пришли с кодом', { exact: true }).locator('..').locator('strong');
    const codeFilter = report.getByLabel('Код в отчёте');
    const label = { day: '24 часа', week: '7 дней', all: 'Всё время' };
    const period = (windowName) => report.getByRole('button', { name: label[windowName], exact: true });
    const response = () => page.waitForResponse((res) => new URL(res.url()).pathname.endsWith('/partner/report'));
    const expectSelection = async (windowName, count, code = '') => {
      await visits.waitFor();
      assert.equal(await visits.textContent(), String(count));
      assert.equal(await period(windowName).getAttribute('aria-pressed'), 'true');
      assert.equal(await codeFilter.inputValue(), code);
    };
    const select = async (windowName, count) => {
      const pending = response(); await period(windowName).click();
      const actual = await pending; assert.equal(new URL(actual.url()).searchParams.get('window'), windowName);
      await expectSelection(windowName, count);
    };
    const selectCode = async (code, count, customers) => {
      const pending = response(); await codeFilter.selectOption(code);
      const actual = new URL((await pending).url());
      assert.equal(actual.searchParams.get('code'), code || null);
      assert.equal(actual.searchParams.get('window'), 'week');
      await expectSelection('week', count, code);
      assert.equal(await accounts.textContent(), String(customers));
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
      // AbortController may cancel a held request. Wait for route completion,
      // not a response event that never arrives when the browser drops it.
      held.release(); await held.settled;
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    };
    await page.goto(`${origin}/cabinet`); await visits.waitFor(); await expectSelection('week', 30);
    assert.equal(await accounts.textContent(), '1');
    await selectCode('BLOCKED1', 0, 0);
    await selectCode(fixture.a.code, 30, 1);
    // A held response for a different code in the same period must not replace the total.
    const oldCode = holdWindow('week', 'BLOCKED1');
    await codeFilter.selectOption('BLOCKED1'); await oldCode.started;
    await selectCode('', 30, 1);
    await releaseAndSettle(oldCode); await expectSelection('week', 30);
    assert.equal(await accounts.textContent(), '1');
    await select('day', 20); await refresh('focus', 'day', 20);
    await select('all', 40); await refresh('focus', 'all', 40);
    await refresh('storage', 'all', 40); await refresh('visibility', 'all', 40);
    // Same actor, two different periods: a held older day must not overwrite latest all.
    const oldDay = holdWindow('day'); await period('day').click(); await oldDay.started;
    await select('all', 40); await releaseAndSettle(oldDay); await expectSelection('all', 40);
    // A -> B -> A period selection: checking only the selected name would accept obsolete all=40.
    await select('day', 20);
    const oldAll = holdWindow('all'); await period('all').click(); await oldAll.started;
    await select('day', 20);
    const extra = (await fixture.pool.query(`INSERT INTO growth_event(type,device_session_id,partner_code_id,created_at)
      SELECT 'referral_visit',$1,$2,now()-interval '20 days' FROM generate_series(1,5) RETURNING id`, [fixture.a.sessionId, codeA])).rows.map((row) => row.id);
    await select('all', 45); await releaseAndSettle(oldAll); await expectSelection('all', 45);
    // Actor generation still wins over an older same-window response.
    const oldActor = holdWindow('all'); await page.evaluate(() => window.dispatchEvent(new Event('storage'))); await oldActor.started;
    await context.addCookies([{ name: 'n4_session', value: fixture.b.token, url: origin, httpOnly: true, sameSite: 'Lax' }]);
    await refresh('focus', 'all', 2); await releaseAndSettle(oldActor); await expectSelection('all', 2);
    assert.equal(await page.getByLabel('Ссылка · BROWSE1', { exact: true }).count(), 0);
    assert.equal(await accounts.textContent(), '0');
    assert.deepEqual(await codeFilter.locator('option').allTextContents(), ['Все коды', fixture.b.code]);
    await page.screenshot({ path: path.join(out, `period-${viewport.width}.png`), fullPage: false });
    results.push({ viewport, passed: ['per-code totals, account count, stale code rejected', 'day20 survives blur/focus', 'all40 survives blur/focus/storage/visibility', 'held day20 cannot overwrite all40', 'held all40 cannot overwrite latest all45 after day/all switch', 'held actor A45 cannot overwrite B2 with all selected'] });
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
