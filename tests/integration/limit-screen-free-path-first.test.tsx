import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LimitScreen } from '../../apps/web/app/limit/screen.js';

describe('исчерпание разового Free и дневных лимитов', () => {
  it('сначала называет оставшийся бесплатный путь, затем предлагает Pro без обещания нового Free завтра', () => {
    const html = renderToStaticMarkup(<LimitScreen scope="user" quotaKind="free_trial" resetAt="2026-09-17T00:00:00+03:00" />);
    expect(html).toContain('пакет выдаётся один раз и не обновляется');
    expect(html.indexOf('href="/diary"')).toBeLessThan(html.indexOf('href="/pro"'));
    expect(html).not.toContain('Обновится');
    expect(html).not.toContain('Подождать');
    expect(html).not.toContain('завтра');
  });
  it.each(['pro_daily', 'global_daily'] as const)('%s показывает дневной сброс, не продаёт обход лимита', (quotaKind) => {
    const html = renderToStaticMarkup(<LimitScreen scope={quotaKind === 'pro_daily' ? 'user' : 'global'} quotaKind={quotaKind} resetAt="2026-09-17T00:00:00+03:00" />);
    expect(html).toMatch(/Обновится в \d{2}:\d{2} по Москве/);
    expect(html).toContain('Подождать до обновления счётчика');
    expect(html).not.toContain('href="/pro"');
  });
  it('по одному scope не угадывает разовый пакет или ежедневное обновление', () => {
    const html = renderToStaticMarkup(<LimitScreen scope="user" resetAt="2026-09-17T00:00:00+03:00" />);
    expect(html).toContain('Попробуйте позже');
    expect(html).not.toContain('href="/pro"');
    expect(html).not.toContain('Обновится');
    expect(html).not.toContain('Бесплатные попытки закончились');
  });
  it('на экране лимита нет формы оплаты и цены', () => {
    const html = renderToStaticMarkup(<LimitScreen scope="user" quotaKind="free_trial" resetAt={undefined} />);
    expect(html).not.toMatch(/card[-_]?number/i);
    expect(html).not.toContain('₽');
    expect(html).toContain('Переход не начинает оплату');
  });
});
