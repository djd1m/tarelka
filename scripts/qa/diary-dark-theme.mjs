/* global process, document, NodeFilter, getComputedStyle, URL, window, localStorage, innerWidth, console */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

// Synthetic browser acceptance fixtures; never upload food, authenticate, or call a model.
const modulePath = process.env.PLAYWRIGHT_MODULE ?? '/var/lib/tarelka/browser-qe/node_modules/playwright/index.mjs';
const { chromium, webkit } = await import(modulePath);
const base = process.env.DIARY_BASE ?? 'http://127.0.0.1:4199';
const project = process.env.DIARY_PROJECT ?? process.cwd();
const folder = process.env.DIARY_ARTIFACTS ?? '/var/lib/tarelka/diary-pipeline-20261209/browser';
mkdirSync(folder, { recursive: true });
const photo = readFileSync(path.join(project, 'docs/mockups/diary-dark-2026-12-09/assets/demo-apple.jpg'));
const scan1 = '11111111-2222-4333-8444-555555555555';
const scan2 = '22222222-3333-4444-8555-666666666666';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const shift = (date, days) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const yesterday = shift(today, -1), beforeYesterday = shift(today, -2);
const sourcePaths = ['apps/web/app/diary/page.tsx', 'apps/web/app/diary/day-view.tsx', 'apps/web/app/diary/diary-request.ts', 'apps/web/app/globals.css'];
const readSourceHashes = () => Object.fromEntries(sourcePaths.map((file) => [file, createHash('sha256').update(readFileSync(path.join(project, file))).digest('hex')]));
const sourceHashes = readSourceHashes();
const startedAt = new Date().toISOString();
const outcomes = [], limitations = ['Synthetic API responses and bundled synthetic apple photo. No real account, photograph, model, quota or checkout call.', 'Desktop/mobile viewport emulation does not establish physical iPhone behavior.', 'Local HTTP development strips document CSP and sets bypassCSP: WebKit otherwise upgrades localhost assets to HTTPS and cannot hydrate on the HTTP dev server. Production smoke must use the real CSP separately. Development-only Next indicator is hidden in screenshots.'];
const engines = process.env.DIARY_ENGINE ? [process.env.DIARY_ENGINE] : ['chromium', 'webkit'];
const smoke = process.env.DIARY_SMOKE === '1';
const widths = process.env.DIARY_WIDTH ? [Number(process.env.DIARY_WIDTH)] : [375, 320, 1280];

function day(date = today, variant = 'standard') {
  const apple = { entry_id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', recognition_id: scan1, eaten_on: date, meal_slot: 'snack', items: [{ label_ru: 'Яблоко', mass_g: 150 }], kcal_total: 78, protein_total: .4, fat_total: .3, carb_total: 20.7, user_corrected: false, photo_url: `/api/v1/scans/${scan1}/photo` };
  const porridge = { entry_id: 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff', recognition_id: scan2, eaten_on: date, meal_slot: 'breakfast', items: [{ label_ru: 'Овсяная каша', mass_g: 200 }], kcal_total: 260, protein_total: 8.1, fat_total: 8, carb_total: 36.7, user_corrected: false, photo_url: null };
  if (variant === 'long') { porridge.items = [{ label_ru: 'ОченьДлинноеНеразрывноеНазваниеИнгредиента'.repeat(3) }, { label_ru: '<img src=x onerror=alert(1)>', unmatched: true }]; }
  if (variant === 'foreign') apple.photo_url = 'https://example.invalid/track-food.jpg';
  if (variant === 'javascript') apple.photo_url = 'javascript:alert(1)';
  if (variant === 'data') apple.photo_url = 'data:image/svg+xml,<svg onload="alert(1)"/>';
  if (variant === 'missing') delete apple.photo_url;
  const entries = variant === 'empty' ? [] : [apple, porridge];
  return { date, entries, totals: entries.length ? { kcal: 338, protein: 8.5, fat: 8.3, carb: 57.4 } : { kcal: 0, protein: 0, fat: 0, carb: 0 }, by_meal: {}, streak: { days: entries.length ? 1 : 0, frozen_days: [] } };
}

async function contrastAudit(page) {
  return page.evaluate(() => {
    const parse = (s) => { const m = s.match(/^rgba?\(([^)]+)\)$/); if (!m) return [0, 0, 0, 0]; const a = m[1].split(/[,\s/]+/).filter(Boolean).map(Number); return [a[0], a[1], a[2], a[3] ?? 1]; };
    const blend = (fg, bg) => [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3]));
    const lum = (rgb) => { const a = rgb.map((v) => { const s = v / 255; return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4; }); return .2126 * a[0] + .7152 * a[1] + .0722 * a[2]; };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
    const walker = document.createTreeWalker(document.querySelector('.diary-shell'), NodeFilter.SHOW_TEXT);
    const results = []; let node;
    while ((node = walker.nextNode())) {
      const text = node.textContent.trim(); if (!text) continue;
      const el = node.parentElement; const box = el.getBoundingClientRect(); const style = getComputedStyle(el);
      if (!box.width || !box.height || style.visibility === 'hidden' || el.closest(':disabled')) continue;
      const ancestors = []; for (let p = el; p; p = p.parentElement) ancestors.unshift(p);
      let backgrounds = [[255, 255, 255]], opacity = 1;
      for (const p of ancestors) {
        const s = getComputedStyle(p); opacity *= Number(s.opacity);
        backgrounds = backgrounds.map((bg) => blend(parse(s.backgroundColor), bg));
        if (s.backgroundImage.includes('gradient')) {
          const stops = [...s.backgroundImage.matchAll(/rgba?\([^)]+\)/g)].map((m) => parse(m[0]));
          if (stops.length) backgrounds = backgrounds.flatMap((bg) => stops.map((c) => blend(c, bg))).slice(0, 24);
        }
      }
      if (opacity === 0) continue;
      const color = parse(style.color); color[3] *= opacity;
      const minRatio = Math.min(...backgrounds.map((bg) => ratio(blend(color, bg), bg)));
      const size = Number.parseFloat(style.fontSize), weight = Number.parseFloat(style.fontWeight);
      const threshold = size >= 24 || (size >= 18.6667 && weight >= 700) ? 3 : 4.5;
      results.push({ text: text.slice(0, 80), tag: el.tagName, className: el.className.baseVal ?? el.className, color: style.color, opacity, fontSize: size, ratio: Number(minRatio.toFixed(2)), threshold });
    }
    return { method: 'Computed text/background colors, alpha compositing through ancestors, gradient-stop envelope; inherited opacity included. This conservative color model does not sample photographic pixels (photos have no overlaid diary text).', results, failures: results.filter((r) => r.ratio + .01 < r.threshold) };
  });
}

async function runProfile(engineName, width) {
  const engine = engineName === 'webkit' ? webkit : chromium;
  const browser = await engine.launch({ headless: true, ...(engineName === 'chromium' ? { args: ['--no-sandbox'] } : {}) });
  const context = await browser.newContext({ viewport: { width, height: 900 }, isMobile: width < 768, hasTouch: width < 768, ignoreHTTPSErrors: true, bypassCSP: base.startsWith('http://127.0.0.1'), reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [], api = [], imageRequests = [], foreignRequests = [];
  let variant = 'standard', mode = 'ok', consent = 'unknown', held = [], photoMissing = false;
  page.on('pageerror', (e) => errors.push({ message: e.message, stack: e.stack, mode, url: page.url() }));
  page.on('request', (request) => { const url = new URL(request.url()); if (url.hostname === 'example.invalid' || url.pathname === '/x') foreignRequests.push(request.url()); });
  if (base.startsWith('http://127.0.0.1')) await page.route('**/*', async (route) => {
    if (!route.request().isNavigationRequest()) return route.continue();
    const response = await route.fetch(); const headers = response.headers();
    delete headers['content-security-policy']; delete headers['content-security-policy-report-only'];
    return route.fulfill({ response, headers });
  });
  await context.addInitScript(() => { window.Telegram = { WebApp: { initData: '', ready() {} } }; });
  await page.route('https://telegram.org/js/telegram-web-app.js', (route) => route.fulfill({ contentType: 'text/javascript', body: 'window.Telegram={WebApp:{initData:"",ready(){}}};' }));
  await page.route('**/api/**', async (route) => {
    const request = route.request(), url = new URL(request.url()); api.push({ method: request.method(), pathname: url.pathname, date: url.searchParams.get('date') });
    if (/\/api\/v1\/scans\/[^/]+\/photo$/.test(url.pathname)) { imageRequests.push(url.pathname); return route.fulfill({ status: photoMissing ? 404 : 200, contentType: photoMissing ? 'application/json' : 'image/jpeg', body: photoMissing ? '{}' : photo }); }
    if (url.pathname === `/api/v1/scans/${scan1}`) return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { scan_id: scan1, status: 'done', items: [{ label_ru: 'Яблоко', mass_g: 150, unmatched: false, food_item_id: 'synthetic-food', source_snapshot: { source: 'USDA-FDC', source_id: '1000', name_en: 'Synthetic apple', kcal_per_100g: 52, protein_per_100g: .3, fat_per_100g: .2, carb_per_100g: 14, portion_g: 100, import_snapshot_date: '2026-01-01' }, kcal: 78, protein: .4, fat: .3, carb: 20.7 }], kcal_total: 78, macros: { protein: .4, fat: .3, carb: 20.7 }, db_kcal_total: 78, model_estimate_kcal: null, discrepancy_ratio: null, conflict_flag: false, conflict_choice: null, photo_url: null } }) });
    if (url.pathname === '/api/v1/diary/photo-days') return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { month: url.searchParams.get('month'), days: [] } }) });
    if (url.pathname === '/api/v1/diary') {
      const date = url.searchParams.get('date');
      if (mode === 'loading' || (mode === 'race' && date === yesterday)) { held.push({ route, date }); return; }
      if (mode === 'error') return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'dependency_unavailable', message: 'Synthetic unavailable' } }) });
      if (mode === 'invalid') return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'invalid_date' } }) });
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: day(date, variant) }) });
    }
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { authenticated: false } }) });
  });
  const record = (name, extra = {}) => outcomes.push({ engine: engineName, width, name, ...extra });
  const reload = async () => {
    // Set the next document's consent fixture BEFORE navigating. A second immediate reload
    // used to tear down a just-mounted diary fetch, producing WebKit SecurityError noise.
    if (page.url().startsWith(base)) await page.evaluate((value) => localStorage.setItem('n4_consent_status', value), consent);
    await page.goto(`${base}/diary`, { waitUntil: 'domcontentloaded' });
    if (base.startsWith('http://127.0.0.1')) await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  };
  const meals = () => page.locator('a.diary-meal');
  const waitDay = async () => { await meals().first().waitFor(); await page.locator('.diary-nutrition__energy strong').filter({ hasText: '338' }).waitFor(); };
  const noOverflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${engineName}/${width} horizontal overflow`);
  try {
    await reload(); await waitDay();
    await page.locator('.diary-meal__thumb img').first().waitFor();
    await page.waitForFunction(() => { const img = document.querySelector('.diary-meal__thumb img'); return img?.complete && img.naturalWidth > 0; });
    await noOverflow();
    assert.equal(await meals().count(), 2);
    assert.equal(await page.locator('.diary-nutrition__macro strong').allTextContents().then((a) => a.join('|')), '8,5 г|8,3 г|57,4 г');
    assert.match(await page.locator('.diary-streak').innerText(), /1 день с дневником/);
    assert.equal(await meals().locator('a,button,input,select,textarea').count(), 0);
    assert.equal(await meals().first().getAttribute('href'), `/result/${scan1}`);
    assert.equal(await page.locator('.diary-nutrition').locator('button,a,input,[tabindex]').count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Следующий день', exact: true }).isDisabled(), true);
    assert.equal(await page.locator('#diary-date').getAttribute('data-date'), today);
    assert.equal(await page.locator('#diary-date').getAttribute('data-max'), today);
    const controlBoxes = await page.locator('.diary-shell a,.diary-shell button,.diary-shell input').evaluateAll((els) => els.map((el) => { const target = el.tagName === 'INPUT' && el.closest('label') ? el.closest('label') : el; const r = target.getBoundingClientRect(); return { text: el.getAttribute('aria-label') || el.textContent.trim(), width: r.width, height: r.height }; }).filter((r) => r.width > 0 && r.height > 0));
    for (const box of controlBoxes) assert(box.width >= 43.9 && box.height >= 43.9, `Touch target too small ${JSON.stringify(box)}`);
    assert.equal(await page.locator('.site-footer a[href="/support"]').count(), 1);
    const contrast = await contrastAudit(page);
    writeFileSync(path.join(folder, `contrast-${engineName}-${width}.json`), JSON.stringify(contrast, null, 2));
    await page.screenshot({ path: path.join(folder, `diary-${engineName}-${width}.png`), fullPage: true });
    console.log(JSON.stringify({ screenshot: path.join(folder, `diary-${engineName}-${width}.png`), contrastFailures: contrast.failures }));
    assert.deepEqual(contrast.failures, [], 'Diary text contrast');
    record('SC-DD-4 Approved visual hierarchy uses real values', { actualValues: true, noOverflow: true, contrastTextNodes: contrast.results.length, controls: controlBoxes.length });
    record('SC-DD-5 Available photo preview', { naturalImage: true, protectedPath: imageRequests[0] });
    if (smoke) { assert.deepEqual(errors, [], 'Unhandled page errors'); return; }

    variant = 'long'; await reload(); await waitDay(); await noOverflow();
    assert.equal(await meals().nth(1).locator('.diary-meal__mass').filter({ hasText: /^0 г$/ }).count(), 0);
    assert.equal(await meals().nth(1).locator('.diary-meal__mass').filter({ hasText: /^\d/ }).count(), 0);
    assert.equal(await page.locator('img[src="x"]').count(), 0);
    assert.match(await meals().nth(1).innerText(), /<img src=x onerror=alert\(1\)>/);
    await page.screenshot({ path: path.join(folder, `long-${engineName}-${width}.png`), fullPage: true });
    record('SC-DD-4 Long unbroken labels and unknown masses', { escapedLabel: true, noFabricatedMass: true });

    for (const unsafe of ['foreign', 'javascript', 'data', 'missing']) {
      variant = unsafe; await reload(); await waitDay();
      assert.equal(await meals().first().locator('img').count(), 0, `Unsafe/missing photo ${unsafe}`);
      assert.match(await meals().first().innerText(), /Без фото/);
    }
    variant = 'standard'; photoMissing = true; const previousImages = imageRequests.length;
    await reload(); await waitDay();
    await meals().first().getByText('Без фото', { exact: true }).waitFor();
    assert.equal(await meals().first().locator('img').count(), 0);
    await page.waitForTimeout(100);
    assert.equal(imageRequests.length - previousImages, 1, 'Photo failure must not retry forever');
    assert.equal(await meals().first().getAttribute('href'), `/result/${scan1}`);
    assert.deepEqual(foreignRequests, []);
    record('SC-DD-6 Missing or revoked photo fallback', { absentForeignJavascriptData404: true, noRetryLoop: true });
    photoMissing = false;

    await reload(); await waitDay();
    await meals().first().focus();
    const focus = await meals().first().evaluate((el) => { const s = getComputedStyle(el); return { active: document.activeElement === el, visible: el.matches(':focus-visible'), outline: s.outlineStyle, outlineWidth: Number.parseFloat(s.outlineWidth) }; });
    assert(focus.active && focus.visible && focus.outline !== 'none' && focus.outlineWidth >= 2, JSON.stringify(focus));
    await meals().first().press('Enter');
    await page.waitForURL(`${base}/result/${scan1}`);
    await page.locator('.meal-card').waitFor();
    await reload(); await waitDay();
    if (width < 768) await meals().first().tap(); else await meals().first().click();
    await page.waitForURL(`${base}/result/${scan1}`); await page.locator('.meal-card').waitFor();
    record('SC-DD-7 One keyboard and touch action per meal', { keyboardEnter: true, pointerActivation: width < 768 ? 'touch' : 'mouse', focusRing: true, singleAnchor: true, touchTargets44: true });

    await reload(); await waitDay();
    if (engineName === 'chromium' && width === 1280) {
      const field = await page.locator('.diary-calendar-field').boundingBox();
      assert(field);
      await page.mouse.click(field.x + field.width / 2, field.y + field.height / 2);
      await page.waitForFunction(() => document.querySelector('.diary-photo-calendar').open);
      await page.keyboard.press('Escape');
      record('SC-DD-7 Calendar opens from the center of the control', { markedCalendarOpened: true });
    }
    const chooseDate = async (date) => { await page.locator('#diary-date').click(); await page.locator('.diary-photo-calendar[open]').waitFor(); await page.locator(`.diary-photo-calendar button[data-date="${date}"]`).click(); };
    mode = 'race';
    await chooseDate(yesterday);
    await page.getByRole('status', { name: '' }).filter({ hasText: 'Загружаем дневник' }).waitFor();
    await chooseDate(beforeYesterday); await waitDay();
    assert.equal(await page.locator('#diary-date').getAttribute('data-date'), beforeYesterday);
    const pending = held; held = [];
    for (const h of pending) await h.route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: day(h.date, 'empty') }) }).catch(() => {});
    await page.waitForTimeout(100);
    assert.equal(await page.locator('#diary-date').getAttribute('data-date'), beforeYesterday);
    assert.equal(await meals().count(), 2);
    const callCount = api.filter((r) => r.pathname === '/api/v1/diary').length;
    await page.locator('#diary-date').click();
    const future = page.locator(`.diary-photo-calendar button[data-date="${shift(today, 1)}"]`);
    if (await future.count()) assert(await future.isDisabled(), 'Future calendar date disabled');
    await page.keyboard.press('Escape');
    assert.equal(api.filter((r) => r.pathname === '/api/v1/diary').length, callCount, 'Disabled future date must not issue request');
    await page.getByRole('button', { name: 'Сегодня', exact: true }).click(); await waitDay();
    assert.equal(await page.locator('#diary-date').getAttribute('data-date'), today);
    assert(await page.getByRole('button', { name: 'Следующий день', exact: true }).isDisabled());
    record('SC-DD-3 Latest selected Moscow date wins', { delayedOldResponse: true, futureAndMinGuard: true, todayButton: true });
    mode = 'ok';

    variant = 'empty'; await reload();
    await page.getByRole('heading', { name: 'Пока нет записей', exact: true }).waitFor();
    assert.match(await page.locator('.diary-empty').innerText(), /«в дневник»/);
    assert.equal(await meals().count(), 0);
    await page.screenshot({ path: path.join(folder, `empty-${engineName}-${width}.png`), fullPage: true });
    variant = 'standard'; consent = 'declined'; await reload(); await waitDay();
    await page.getByText('Согласие на обработку данных о питании не дано — дневник не ведётся.', { exact: true }).waitFor();
    assert.equal(await page.locator('.diary-notice a').getAttribute('href'), '/consent');
    consent = 'unknown'; await page.evaluate(() => localStorage.removeItem('n4_consent_status'));
    mode = 'error'; await reload();
    await page.getByRole('heading', { name: 'Не удалось загрузить дневник', exact: true }).waitFor();
    mode = 'ok'; await page.getByRole('button', { name: 'Попробовать ещё раз', exact: true }).click(); await waitDay();
    mode = 'invalid'; await reload(); await page.getByRole('heading', { name: 'Эта дата недоступна', exact: true }).waitFor();
    mode = 'loading'; await reload(); await page.getByRole('status').filter({ hasText: 'Загружаем дневник' }).waitFor();
    record('SC-DD-8 Explicit loading error empty and consent states', { loading: true, errorRetry: true, invalid: true, empty: true, consentHint: true });
    assert.deepEqual(errors, [], 'Unhandled page errors');
    assert.equal(api.some((r) => r.method !== 'GET'), false, 'Fixture diary view must not make writes');
  } catch (error) {
    await page.screenshot({ path: path.join(folder, `failure-${engineName}-${width}.png`), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    for (const h of held) await h.route.abort().catch(() => {});
    await context.close(); await browser.close();
  }
}

try {
  for (const name of engines) for (const width of widths) await runProfile(name, width);
  assert.deepEqual(readSourceHashes(), sourceHashes, 'Application source changed during browser run');
  writeFileSync(path.join(folder, 'browser-results.json'), JSON.stringify({ base, today, smoke, startedAt, sourceHashes, outcomes, limitations, status: 'passed' }, null, 2));
  console.log(JSON.stringify({ status: 'passed', cases: outcomes.length, profiles: engines.length * widths.length }));
} catch (error) {
  writeFileSync(path.join(folder, 'browser-results.json'), JSON.stringify({ base, today, smoke, startedAt, sourceHashes, outcomes, limitations, status: 'failed', error: error.stack }, null, 2));
  throw error;
}
