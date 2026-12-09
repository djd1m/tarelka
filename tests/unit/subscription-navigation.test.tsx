import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import SettingsPage from '../../apps/web/app/settings/page.js';

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
beforeEach(() => {
  vi.stubEnv('API_INTERNAL_URL', 'https://api.internal');
  vi.stubEnv('TELEGRAM_BOT_USERNAME', 'tarelka_test_bot');
  vi.stubEnv('N4_SUBSCRIPTION_PRICE_MINOR', '100000');
  vi.stubEnv('N4_SCAN_LIMIT_USER', '10');
  vi.stubEnv('N4_SCAN_LIMIT_PRO', '100');
});
afterEach(() => vi.unstubAllEnvs());

it('settings keeps subscription available while account status loads, without asking for payment', async () => {
  const html = renderToStaticMarkup(await SettingsPage());
  expect(html.match(/href="\/pro"/g)).toHaveLength(1);
  expect(html).toMatch(/href="\/pro"[^>]*>[\s\S]*?Подписка/);
  expect(html).toContain('Проверяем вход…');
  expect(html).toContain('Бесплатный доступ и Pro');
  expect(html).not.toContain('1000 ₽');
});
