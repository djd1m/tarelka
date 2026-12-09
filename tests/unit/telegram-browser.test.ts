import { createHash, createHmac } from 'node:crypto';
import { verifyTelegramWidget } from '../../apps/api/src/auth/verify-telegram-widget.js';
import { describe, expect, it } from 'vitest';
import { isTelegramMiniApp } from '../../apps/web/app/auth/telegram-browser.js';
import { scanFailureMessage, ScanRetryScreen } from '../../apps/web/app/result/retry-screen.js';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';

function signedWidget(overrides: Record<string, unknown> = {}, botToken = '12345:test-secret') {
  const user = { id: 98765, first_name: 'Тест', auth_date: Math.floor(Date.now()/1000), ...overrides };
  const check = Object.entries(user).sort(([a],[b]) => a.localeCompare(b)).map(([key,value]) => `${key}=${value}`).join('\n');
  const hash = createHmac('sha256', createHash('sha256').update(botToken).digest()).update(check).digest('hex');
  return { ...user, hash };
}
describe('Telegram browser Login Widget verification', () => {
  it('accepts a signed profile and returns only its identity and canonical replay hash', () => {
    const user = signedWidget();
    expect(verifyTelegramWidget(user, '12345:test-secret')).toEqual({ telegramUserId: '98765', hash: user.hash });
    expect(verifyTelegramWidget({ ...user, hash: user.hash.toUpperCase() }, '12345:test-secret')?.hash).toBe(user.hash);
  });
  it('rejects forged identities, bad hashes, wrong bot, stale/future auth and malformed fields', () => {
    const user = signedWidget();
    for (const bad of [null, [], { ...user, id: 111 }, { ...user, hash: user.hash+'z' }, { ...user, hash: 'a'.repeat(64) }, signedWidget({ auth_date: Math.floor(Date.now()/1000)-301 }), signedWidget({ auth_date: Math.floor(Date.now()/1000)+60 }), signedWidget({ id: -1 }), signedWidget({ id: 1.5 }), signedWidget({ auth_date: '123' }), signedWidget({ unknown: 'value' }), signedWidget({ first_name: {} })]) expect(verifyTelegramWidget(bad, '12345:test-secret')).toBeNull();
    expect(verifyTelegramWidget(user, 'other-secret')).toBeNull();
  });
});
describe('gallery and browser context', () => {
  it('an installed WebApp SDK with empty initData is an ordinary browser', () => {
    expect(isTelegramMiniApp(undefined)).toBe(false); expect(isTelegramMiniApp({})).toBe(false); expect(isTelegramMiniApp({ initData: '' })).toBe(false);
    expect(isTelegramMiniApp({ initData: 'signed init data' })).toBe(true);
  });
  it('refusal explains the uploaded photo and offers a native gallery picker', () => {
    expect(scanFailureMessage('no_food_detected')).toContain('Фото загрузилось');
    const html = renderToStaticMarkup(createElement(ScanRetryScreen, { scan: { scan_id: 'test', items: [], status: 'refused', failure_reason: 'no_food_detected', kcal_total: null, db_kcal_total: null, conflict_flag: false, conflict_choice: null, macros: { protein: 0, fat: 0, carb: 0 }, model_estimate_kcal: null, discrepancy_ratio: null, photo_url: null } }));
    expect(html).toContain('Выбрать другое фото'); expect(html).toContain('type="file"'); expect(html).not.toContain('no_food_detected'); expect(html).not.toContain(' hidden');
    expect(html).toContain('Открыть камеру');
  });
});
