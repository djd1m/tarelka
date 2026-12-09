import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../../apps/web/app/c/[cardId]/route.js';

const cardId = '00000000-0000-4000-8000-000000000001';
const request = () => new Request(`https://tarelka.test/c/${cardId}`);
const context = () => ({ params: Promise.resolve({ cardId }) });

beforeEach(() => {
  vi.stubEnv('API_INTERNAL_URL', 'https://api.internal');
  vi.stubEnv('TELEGRAM_BOT_USERNAME', 'tarelka_test_bot');
  vi.stubEnv('N4_SUBSCRIPTION_PRICE_MINOR', '100000');
  vi.stubEnv('N4_SCAN_LIMIT_USER', '10');
  vi.stubEnv('N4_SCAN_LIMIT_PRO', '100');
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('public card presentation', () => {
  it('shows the composed image once without repeating its footer, retaining accessible description and preview metadata', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: {
      dish_name: 'Хлебец, Сыр и Сало', source_label: 'USDA FDC · 85 г · 3 позиции', badge_rendered: true,
    } })));
    const response = await GET(request(), context());
    const html = await response.text();
    const body = html.split('<body>')[1]!.split('</body>')[0]!;
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(body.match(/<img\b/g)).toHaveLength(1);
    expect(body.replace(/<[^>]*>/g, '').trim()).toBe('');
    expect(body).toContain('alt="Хлебец, Сыр и Сало. USDA FDC · 85 г · 3 позиции. Тарелка."');
    expect(html).toContain('<title>Хлебец, Сыр и Сало — Тарелка</title>');
    expect(html).toContain('property="og:title" content="Хлебец, Сыр и Сало"');
    expect(html).toContain(`property="og:image" content="/c/${cardId}/image"`);
  });

  it('escapes external title/source in the image description and metadata', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: {
      dish_name: 'Сыр "A" <script>alert(1)</script>', source_label: 'USDA & "source"', badge_rendered: true,
    } })));
    const html = await (await GET(request(), context())).text();
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('alt="Сыр &quot;A&quot; &lt;script&gt;alert(1)&lt;/script&gt;. USDA &amp; &quot;source&quot;. Тарелка."');
  });

  it('keeps unavailable cards on the existing no-store 404 page without leaking card metadata', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
    const response = await GET(request(), context());
    const html = await response.text();
    expect(response.status).toBe(404);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(html).toContain('Карточка не найдена');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('property="og:image"');
  });
});
