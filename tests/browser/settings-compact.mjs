/* global process, URL, setTimeout, document, innerWidth, getComputedStyle, window, console */
// Real Next runtime, synthetic intercepted account/SDK responses only. Never aim at a deployed host.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
const { chromium, webkit } = await import(process.env.PLAYWRIGHT_MODULE ?? '/var/lib/tarelka/browser-qe/node_modules/playwright/index.mjs');
const base = process.env.SETTINGS_BASE;
assert(base && ['127.0.0.1', 'localhost'].includes(new URL(base).hostname), 'SETTINGS_BASE must be an explicit loopback Next server');
const out = process.env.SETTINGS_ARTIFACTS ?? '/tmp/tarelka-settings-compact';
mkdirSync(out, { recursive: true });
const results = [], errors = [], external = [];
const guest = { authenticated: false, email_verification_available: true };
const user = { authenticated: true, email: 'account@example.test', owner: false, partner: false };
const sdk = `window.Telegram=window.Telegram||{};window.Telegram.Login={auth:function(options,callback){window.settingsTelegramCallback=callback;}};`;

async function fixture(browser, width = 375, me = guest, options = {}) {
  const context = await browser.newContext({ ignoreHTTPSErrors: new URL(base).protocol === 'https:', viewport: { width, height: 900 }, locale: 'ru-RU' });
  const f = { me: { body: { data: me } }, login: { body: { data: { email: user.email, diary_migrated: 2 } } }, logout: { body: { data: { logged_out: true } } }, privacy: { body: { data: { accepted: true } } }, requests: [], ...options };
  async function reply(route, response) {
    if (response.delay) await new Promise(resolve => setTimeout(resolve, response.delay));
    if (response.abort) return route.abort('failed');
    return route.fulfill({ status: response.status ?? 200, contentType: response.text ? 'text/plain' : 'application/json', body: response.text ?? JSON.stringify(response.body) });
  }
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== new URL(base).origin) {
      external.push(url.origin + url.pathname);
      if (url.hostname === 'telegram.org' && url.pathname.startsWith('/js/')) return route.fulfill({ contentType: 'application/javascript', body: sdk });
      return route.abort();
    }
    if (!url.pathname.startsWith('/api/')) return route.continue();
    f.requests.push({ path: url.pathname, method: request.method(), body: request.postDataJSON() });
    if (url.pathname === '/api/v1/auth/me') return reply(route, f.me);
    if (url.pathname === '/api/v1/auth/register') return reply(route, f.registration ?? { status: 202, body: { data: { verification_required: true, email: request.postDataJSON().email } } });
    if (url.pathname === '/api/v1/auth/login') {
      if ((f.login.status ?? 200) < 300 && !f.login.abort) f.me = f.afterLoginMe ?? { body: { data: user } };
      return reply(route, f.login);
    }
    if (url.pathname === '/api/v1/auth/logout') {
      if ((f.logout.status ?? 200) < 300 && !f.logout.abort) f.me = f.afterLogoutMe ?? { body: { data: guest } };
      return reply(route, f.logout);
    }
    if (url.pathname === '/api/v1/account') {
      if (f.privacy.status === 401 || ((f.privacy.status ?? 200) < 300 && request.postDataJSON()?.scope === 'erase_all')) f.me = { body: { data: guest } };
      return reply(route, f.privacy);
    }
    if (url.pathname === '/api/v1/auth/telegram/browser/challenge') return reply(route, f.challenge ?? { body: { data: { nonce: 'a'.repeat(43), client_id: 12345, expires_at: new Date(Date.now() + 120_000).toISOString() } } });
    if (url.pathname === '/api/v1/auth/telegram/browser') return reply(route, { status: 401, body: { error: { code: 'invalid' } } });
    return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'unauthenticated' } }) });
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  return { context, page, f };
}
async function loaded(page) {
  await page.goto(base + '/settings');
  await page.locator('section[aria-label="Аккаунт"][aria-busy="false"]').waitFor();
  await page.evaluate(() => document.fonts.ready);
}
async function auth(page, register = false) {
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  if (register) await page.getByRole('button', { name: 'Регистрация', exact: true }).click();
}
async function credentials(page) {
  await page.getByLabel('Почта', { exact: true }).fill('person@example.test');
  await page.getByLabel(/^Пароль/).fill('synthetic-password');
}
async function isOpen(page) { return page.locator('dialog[open]').count(); }
async function visibleCount(locator) {
  let count = 0;
  for (const element of await locator.all()) if (await element.isVisible()) count++;
  return count;
}

for (const [engine, name] of [[chromium, 'chromium'], [webkit, 'webkit']]) {
  const browser = await engine.launch({ headless: true, ...(name === 'chromium' ? { args: ['--no-sandbox'] } : {}) });
  try {
    for (const width of name === 'chromium' ? [320, 375, 1280] : [375]) {
      for (const state of ['guest', 'login', 'register', 'telegram', 'email', 'owner', 'partner']) {
        const me = ['guest', 'login', 'register'].includes(state) ? guest : state === 'telegram' ? { ...user, email: null, telegram_linked: true } : { ...user, email: state === 'email' ? 'long-account-address-with-many-characters@example.test' : user.email, owner: state === 'owner', partner: ['owner', 'partner'].includes(state) };
        const { context, page, f } = await fixture(browser, width, me);
        try {
          await loaded(page);
          if (state === 'login' || state === 'register') await auth(page, state === 'register');
          assert.equal(await page.locator('main').count(), 1);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${name}/${width}/${state}: overflow`);
          for (const control of await page.locator('main a,main button,main input,main summary').all()) {
            if (!(await control.isVisible())) continue;
            const box = await control.boundingBox(); assert(box && box.width >= 43.5 && box.height >= 43.5, `${name}/${width}/${state}: small target ${await control.innerText()}`);
            if (await control.evaluate(node => node.tagName === 'BUTTON')) assert.equal(await control.evaluate(node => getComputedStyle(node).textDecorationLine.includes('underline')), false);
          }
          if (!['login', 'register'].includes(state)) {
            assert.equal(await visibleCount(page.locator('main a,main button,main summary')), 7);
            for (const path of ['/', '/diary', '/pro', '/support', '/cabinet']) assert.equal(await page.locator(`main a[href="${path}"]`).count(), 1);
            assert.equal(await page.locator('details[open]').count(), 0);
          } else {
            assert.equal(await isOpen(page), 1);
            await page.locator('dialog[open] button[type="submit"]').scrollIntoViewIfNeeded();
            assert(await page.locator('dialog[open] button[type="submit"]').isVisible());
          }
          assert.equal(await page.locator('footer').count(), 1);
          assert(!f.requests.some(request => /verif|resend/.test(request.path)));
          if (width === 375) await page.screenshot({ path: `${out}/${name}-${width}-${state}.png`, fullPage: true });
          if (width === 1280 && state === 'telegram') await page.screenshot({ path: `${out}/desktop.png`, fullPage: true });
          results.push({ engine: name, width, state, test: 'Compact ready states and responsive targets', status: 'passed' });
        } finally { await context.close(); }
      }
    }

    // Modal keyboard lifecycle, document-tab draft preservation, and guest data boundary.
    {
      const { context, page, f } = await fixture(browser);
      try {
        await loaded(page);
        await page.locator('main summary').click();
        assert.equal(await page.getByRole('button', { name: 'Удалить аккаунт и данные', exact: true }).count(), 0);
        await page.getByText('Удаление данных анонимного дневника здесь недоступно.', { exact: false }).waitFor();
        assert(!f.requests.some(request => request.method === 'DELETE'));
        await page.locator('main summary').click();
        await auth(page);
        await page.getByRole('button', { name: 'Регистрация', exact: true }).focus();
        await page.keyboard.press('Space');
        assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Регистрация');
        await credentials(page);
        for (const key of ['Tab', 'Shift+Tab']) for (let i = 0; i < 14; i++) {
          await page.keyboard.press(key);
          assert.equal(await page.evaluate(() => !!document.activeElement?.closest('dialog[open]')), true);
          assert.equal(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle !== 'none'), true);
        }
        const popupPromise = context.waitForEvent('page');
        await page.locator('dialog[open] a[href="/legal/privacy"]').click();
        const popup = await popupPromise; await popup.waitForLoadState();
        assert.equal(new URL(popup.url()).pathname, '/legal/privacy');
        assert.equal(await popup.evaluate(() => window.opener), null);
        await popup.close();
        assert.equal(await page.getByLabel('Почта', { exact: true }).inputValue(), 'person@example.test');
        assert.equal(await page.getByLabel(/^Пароль/).inputValue(), 'synthetic-password');
        assert.equal(await page.getByRole('button', { name: 'Регистрация', exact: true }).getAttribute('aria-pressed'), 'true');
        await page.keyboard.press('Escape'); assert.equal(await isOpen(page), 0);
        assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Войти');
        await auth(page); assert.equal(await page.getByLabel(/^Пароль/).inputValue(), '');
        results.push({ engine: name, scenario: 'guest, modal keyboard, mode focus, legal draft and safe close', status: 'passed' });
      } finally { await context.close(); }
    }
    // Distinct privacy scope, Cancel/Escape, pending single request, collapse feedback and erasure refresh.
    {
      const { context, page, f } = await fixture(browser, 375, user);
      try {
        await loaded(page); await page.locator('main summary').click();
        const erase = page.getByRole('button', { name: 'Удалить аккаунт и данные', exact: false });
        await erase.click();
        assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Отмена');
        await page.getByText('Аккаунт и все данные будут стёрты в течение 72 часов. Действие необратимо.', { exact: true }).waitFor();
        await page.keyboard.press('Escape'); assert.equal(await isOpen(page), 0); assert(await erase.evaluate(node => node === document.activeElement));
        assert(!f.requests.some(request => request.method === 'DELETE'));
        await page.getByRole('button', { name: 'Отозвать согласие', exact: false }).click();
        await page.getByRole('button', { name: 'Отмена', exact: true }).click();
        assert(!f.requests.some(request => request.method === 'DELETE'));
        f.privacy.delay = 250;
        await page.getByRole('button', { name: 'Отозвать согласие', exact: false }).click();
        await page.getByRole('button', { name: 'Да, отозвать согласие', exact: true }).evaluate(button => { button.click(); button.click(); });
        const deviceLogout = page.getByRole('button', { name: 'Выйти на этом устройстве', exact: true });
        assert.equal(await deviceLogout.isDisabled(), true);
        await deviceLogout.evaluate(button => button.click());
        assert.equal(f.requests.filter(request => request.path === '/api/v1/auth/logout' || request.path === '/api/v1/auth/login' || request.path === '/api/v1/auth/register').length, 0);
        await page.locator('main summary').click();
        await page.getByRole('status').filter({ hasText: 'Согласие отозвано' }).waitFor();
        assert.equal(f.requests.filter(request => request.method === 'DELETE').length, 1);
        assert.deepEqual(f.requests.find(request => request.method === 'DELETE').body, { confirm: true, scope: 'withdraw_consent' });
        await page.locator('main summary').click(); await erase.click();
        await page.getByRole('button', { name: 'Да, удалить всё', exact: true }).click();
        assert.equal(await deviceLogout.isDisabled(), true);
        await deviceLogout.evaluate(button => button.click());
        assert.equal(f.requests.filter(request => request.path === '/api/v1/auth/logout').length, 0);
        await page.getByRole('status').filter({ hasText: 'Удаление запущено' }).waitFor();
        await page.locator('section[aria-label="Аккаунт"][aria-busy="false"]').waitFor();
        assert.equal(await page.getByRole('button', { name: 'Удалить аккаунт и данные', exact: false }).count(), 0);
        assert.equal(await page.getByRole('button', { name: 'Выйти на этом устройстве', exact: true }).count(), 0);
        assert.equal(f.requests.filter(request => request.path === '/api/v1/auth/me').length, 2);
        results.push({ engine: name, scenario: 'privacy cancellation/scopes/pending/collapse/erasure refresh', status: 'passed' });
      } finally { await context.close(); }
    }
    // Login success, migration notice, checked logout and auth errors.
    {
      const { context, page, f } = await fixture(browser);
      try {
        await loaded(page); await auth(page); await credentials(page);
        f.login.delay = 200;
        await page.locator('dialog[open] form').evaluate(form => { form.requestSubmit(); form.requestSubmit(); });
        await page.locator('dialog[open]').waitFor({ state: 'hidden' });
        await page.getByRole('status').filter({ hasText: 'Записей дневника перенесено на аккаунт: 2.' }).waitFor();
        assert.equal(await isOpen(page), 0);
        assert.equal(f.requests.filter(request => request.path === '/api/v1/auth/login').length, 1);
        f.logout = { status: 503, body: {} };
        await page.getByRole('button', { name: 'Выйти на этом устройстве', exact: true }).click();
        await page.getByRole('alert').filter({ hasText: 'Не удалось выйти' }).waitFor();
        assert.equal(await page.getByRole('button', { name: 'Войти', exact: true }).count(), 0);
        f.logout = { body: {} };
        await page.getByRole('button', { name: 'Выйти на этом устройстве', exact: true }).click();
        await page.getByRole('status').filter({ hasText: 'Вы вышли на этом устройстве' }).waitFor();
        assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Войти');
        await auth(page); await credentials(page);
        for (const [status, code, message] of [[401, 'invalid_credentials', 'Почта или пароль неверны.'], [409, 'email_taken', 'На эту почту уже есть аккаунт'], [409, 'account_erasing', 'Аккаунт удаляется'], [429, 'rate_limited', 'Слишком много попыток'], [503, 'dependency_unavailable', 'Сервис временно недоступен']]) {
          f.login = { status, body: { error: { code } } };
          await page.locator('dialog[open] button[type="submit"]').click();
          await page.getByRole('alert').filter({ hasText: message }).waitFor();
        }
        results.push({ engine: name, scenario: 'email success/migration/duplicate submit/logout and credential errors', status: 'passed' });
      } finally { await context.close(); }
    }
    // Account failures cannot become guests; accepted credentials retry only GET, and close pending is safe.
    {
      const { context, page, f } = await fixture(browser, 375, guest, { me: { status: 503, body: { data: guest }, delay: 150 } });
      try {
        await page.goto(base + '/settings');
        assert.equal(await page.getByRole('button', { name: 'Войти', exact: true }).count(), 0);
        await page.getByRole('button', { name: 'Повторить', exact: true }).waitFor();
        for (const response of [{ body: { data: { authenticated: 'false' } } }, { text: 'not json' }, { abort: true }]) {
          f.me = response; await page.getByRole('button', { name: 'Повторить', exact: true }).click();
          await page.getByRole('button', { name: 'Повторить', exact: true }).waitFor();
          assert.equal(await page.getByRole('button', { name: 'Войти', exact: true }).count(), 0);
        }
        f.me = { body: { data: guest } }; await page.getByRole('button', { name: 'Повторить', exact: true }).click();
        await auth(page); await credentials(page);
        f.afterLoginMe = { status: 503, body: {} }; f.login.delay = 200;
        await page.locator('dialog[open] button[type="submit"]').click();
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: 'Повторить', exact: true }).waitFor();
        assert.equal(await isOpen(page), 0);
        assert.equal(f.requests.filter(request => request.path === '/api/v1/auth/login').length, 1);
        f.me = { body: { data: user } }; await page.getByRole('button', { name: 'Повторить', exact: true }).click();
        await page.locator('dialog[open]').waitFor({ state: 'hidden' });
        await page.getByRole('status').filter({ hasText: 'Вы вошли.' }).waitFor();
        assert.equal(f.requests.filter(request => request.path === '/api/v1/auth/login').length, 1);
        results.push({ engine: name, scenario: 'honest failed me, network/schema retry and closed pending login', status: 'passed' });
      } finally { await context.close(); }
    }
    // Mutation errors and secondary Telegram cleanup.
    {
      const { context, page, f } = await fixture(browser, 375, user);
      try {
        await loaded(page); await page.locator('main summary').click();
        for (const response of [{ status: 503, body: {} }, { status: 422, body: {} }, { abort: true }, { status: 401, body: {} }]) {
          f.privacy = response;
          await page.getByRole('button', { name: 'Удалить аккаунт и данные', exact: false }).click();
          await page.getByRole('button', { name: 'Да, удалить всё', exact: true }).click();
          await page.locator('main').getByRole('alert').waitFor();
        }
        await page.getByRole('button', { name: 'Войти', exact: true }).waitFor();
        await auth(page);
        await page.getByRole('button', { name: 'Войти через Telegram', exact: true }).waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Войти через Telegram', exact: true }).click();
        await page.getByRole('button', { name: 'Отменить и попробовать ещё раз', exact: true }).waitFor();
        await page.keyboard.press('Escape');
        await page.evaluate(() => window.settingsTelegramCallback?.({ hash: 'synthetic' }));
        assert.equal(f.requests.filter(request => request.path === '/api/v1/auth/telegram/browser').length, 0);
        await auth(page);
        f.challenge = { status: 503, body: {} };
        await page.keyboard.press('Escape'); await auth(page);
        await page.getByRole('alert').filter({ hasText: 'Не удалось подготовить вход' }).waitFor();
        results.push({ engine: name, scenario: 'privacy errors/expired session, Telegram pending-close cleanup/challenge failure', status: 'passed' });
      } finally { await context.close(); }
    }
    // Registration202 is a pending email challenge, not an authenticated account or replayable mutation.
    {
      const { context, page, f } = await fixture(browser);
      try {
        await loaded(page); await auth(page, true); await credentials(page);
        await page.getByRole('button', { name: 'Отправить письмо подтверждения', exact: true }).click();
        await page.getByText('Проверьте почту', { exact: true }).waitFor();
        assert.equal(await isOpen(page), 1);
        assert.equal(f.requests.filter(request => request.path === '/api/v1/auth/register').length, 1);
        assert.equal(await page.getByText('Аккаунт создан', { exact: false }).count(), 0);
        assert.equal(await page.getByLabel(/^Пароль/).inputValue(), '');
        assert.equal(await page.getByRole('button', { name: /^Повторить через/ }).isDisabled(), true);
        results.push({ engine: name, scenario: 'registration202 remains check-mail pending, password cleared, no automatic resend', status: 'passed' });
      } finally { await context.close(); }
    }
    {
      const { context, page, f } = await fixture(browser, 375, { ...user, email: '<img src=x onerror=alert(1)>@example.test', owner: true });
      try {
        await loaded(page);
        assert.equal(await page.locator('main img').count(), 0);
        assert((await page.locator('section[aria-label="Аккаунт"]').innerText()).includes('<img'));
        assert((await page.locator('main a[href="/cabinet"]').innerText()).includes('Кабинет'));
        f.afterLogoutMe = { status: 503, body: {} };
        await page.getByRole('button', { name: 'Выйти на этом устройстве', exact: true }).click();
        await page.getByRole('button', { name: 'Повторить', exact: true }).waitFor();
        assert.equal(await page.getByRole('button', { name: 'Войти', exact: true }).count(), 0);
        f.me = { body: { data: guest } };
        await page.getByRole('button', { name: 'Повторить', exact: true }).click();
        await page.getByRole('status').filter({ hasText: 'Вы вышли на этом устройстве' }).waitFor();
        assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Войти');
        await page.setViewportSize({ width: 320, height: 480 });
        await auth(page, true);
        await page.locator('dialog[open] button[type="submit"]').scrollIntoViewIfNeeded();
        const box = await page.locator('dialog[open] button[type="submit"]').boundingBox();
        assert(box && box.y >= 0 && box.y + box.height <= 480);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        results.push({ engine: name, scenario: 'escaped account text, owner-only label, logout refresh recovery and short modal scroll', status: 'passed' });
      } finally { await context.close(); }
    }
    {
      const { context, page, f } = await fixture(browser, 375, user);
      try {
        await loaded(page); await page.locator('main summary').click();
        f.privacy = { status: 409, body: { error: { code: 'erasure_already_running' } } };
        f.me = { body: { data: guest } };
        await page.getByRole('button', { name: 'Удалить аккаунт и данные', exact: false }).click();
        await page.getByRole('button', { name: 'Да, удалить всё', exact: true }).click();
        await page.getByRole('status').filter({ hasText: 'Удаление уже запущено' }).waitFor();
        assert.equal(await page.getByRole('button', { name: 'Удалить аккаунт и данные', exact: false }).count(), 0);
        assert.equal(f.requests.filter(request => request.method === 'DELETE').length, 1);
        results.push({ engine: name, scenario: 'already-running erasure disables repeated sensitive actions', status: 'passed' });
      } finally { await context.close(); }
    }
    {
      const { context, page, f } = await fixture(browser);
      try {
        await loaded(page); await auth(page); await credentials(page);
        f.afterLoginMe = { body: { data: guest } };
        await page.locator('dialog[open] button[type="submit"]').click();
        await page.locator('dialog[open]').getByRole('alert').filter({ hasText: 'Вход не подтверждён' }).waitFor();
        assert.equal(await page.getByLabel('Почта', { exact: true }).inputValue(), 'person@example.test');
        assert.equal(await page.getByLabel(/^Пароль/).inputValue(), '');
        assert.equal(await page.locator('dialog[open] button[type="submit"]').isEnabled(), true);
        assert.equal(f.requests.filter(request => request.path === '/api/v1/auth/login').length, 1);
        f.afterLoginMe = { body: { data: user } };
        await page.getByLabel(/^Пароль/).fill('synthetic-password');
        await page.locator('dialog[open] button[type="submit"]').click();
        await page.locator('dialog[open]').waitFor({ state: 'hidden' });
        await page.getByRole('status').filter({ hasText: 'Вы вошли.' }).waitFor();
        assert.equal(f.requests.filter(request => request.path === '/api/v1/auth/login').length, 2);
        results.push({ engine: name, scenario: 'accepted credentials with confirmed guest allow explicit fresh login', status: 'passed' });
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
}
assert.deepEqual(errors, [], 'Browser page errors');
const summary = { status: 'passed', profiles: results.filter(result => result.state).length, focused: results.filter(result => result.scenario).length, results, errors, externalScriptsFulfilledLocally: [...new Set(external)], limits: 'Real local Next runtime with intercepted synthetic API/Telegram SDK only. No live login, messages, email or real data deletion; not a physical device or complete WCAG audit.' };
writeFileSync(`${out}/results.json`, JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify({ status: summary.status, profiles: summary.profiles, focused: summary.focused }));
