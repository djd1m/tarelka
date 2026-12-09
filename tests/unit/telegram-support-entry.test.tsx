import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadSupportTelegramBotUrl } from '../../apps/web/env.js';
import { GET } from '../../apps/web/app/support/route.js';
import { SiteFooter } from '../../apps/web/app/legal/site-footer.js';

afterEach(() => vi.unstubAllEnvs());

describe('Telegram support entry', () => {
  it('accepts a configured bot URL and canonicalizes its optional trailing slash', () => {
    expect(loadSupportTelegramBotUrl({ SUPPORT_TELEGRAM_BOT_URL: ' https://t.me/test_support_bot/ ' })).toBe('https://t.me/test_support_bot');
    expect(loadSupportTelegramBotUrl({})).toBeUndefined();
    expect(loadSupportTelegramBotUrl({ SUPPORT_TELEGRAM_BOT_URL: '  ' })).toBeUndefined();
  });

  it('rejects external destinations, credentials, non-bot names and redirect payloads', () => {
    for (const value of [
      'https://example.test/test_support_bot', 'http://t.me/test_support_bot', 'javascript:alert(1)',
      'https://t.me.evil.test/test_support_bot', 'https://t.me:8443/test_support_bot',
      'https://name:password@t.me/test_support_bot', 'https://t.me/test-support-bot',
      'https://t.me/test_support_bot/another', 'https://t.me/test_support_bot?start=private-context',
      'https://t.me/test_support_bot#fragment', 'https://t.me/share', 'https://t.me/ab',
      'https://t.me/%74est_support_bot', `https://t.me/${'a'.repeat(30)}bot`,
    ]) expect(() => loadSupportTelegramBotUrl({ SUPPORT_TELEGRAM_BOT_URL: value }), value).toThrow(/SUPPORT_TELEGRAM_BOT_URL/);
  });

  it('redirects only to the configured bot without caching the destination', () => {
    vi.stubEnv('SUPPORT_TELEGRAM_BOT_URL', 'https://t.me/test_support_bot');
    const response = GET();
    expect(response.status).toBe(307);
    expect(response.headers.get('Location')).toBe('https://t.me/test_support_bot');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('keeps an email contact when unset and a safe 503 fallback for invalid configuration', async () => {
    vi.stubEnv('SUPPORT_TELEGRAM_BOT_URL', '');
    const response = GET();
    expect(response.status).toBe(200);
    expect(response.headers.get('Location')).toBeNull();
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.text()).toContain('mailto:vs.solod@yandex.ru');
    vi.stubEnv('SUPPORT_TELEGRAM_BOT_URL', 'https://evil.test/test_support_bot');
    const failed = GET();
    expect(failed.status).toBe(503);
    expect(failed.headers.get('Location')).toBeNull();
    expect(failed.headers.get('Cache-Control')).toBe('no-store');
    const html = await failed.text();
    expect(html).toContain('mailto:vs.solod@yandex.ru');
    expect(html).not.toContain('evil.test');
  });

  it('opens the stable support entry in a new tab and preserves the legal contact', () => {
    const html = renderToStaticMarkup(<SiteFooter />);
    expect(html).toContain('href="/support" target="_blank" rel="noopener noreferrer"');
    expect(html).toContain('href="mailto:vs.solod@yandex.ru">vs.solod@yandex.ru');
  });
});
