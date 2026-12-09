import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ScanRetryScreen } from '../../apps/web/app/result/retry-screen.js';
import type { ScanResultResponse } from '../../apps/web/app/result/result-screen.js';

function scan(failure_reason: string, quota_kind?: string): ScanResultResponse & { failure_reason: string } {
  return { scan_id: 'test', status: 'refused', failure_reason, quota_kind, items: [], photo_url: null,
    kcal_total: null, macros: { protein: 0, fat: 0, carb: 0 }, db_kcal_total: null, model_estimate_kcal: null,
    discrepancy_ratio: null, conflict_flag: false, conflict_choice: null };
}

describe('путь от отказа worker к правильному экрану лимита', () => {
  it('исчерпанный разовый пакет ведёт к Pro без предложения нового фото и ночного сброса', () => {
    const html = renderToStaticMarkup(<ScanRetryScreen scan={{ ...scan('quota_exhausted_user', 'free_trial'), quota_details: { reset_at: '2026-12-10T00:00:00+03:00' } }} />);
    expect(html).toContain('Бесплатные попытки закончились');
    expect(html).toContain('href="/pro"');
    expect(html).not.toContain('Выбрать другое фото');
    expect(html).not.toContain('ночью');
    expect(html).not.toContain('Обновится');
  });
  it.each(['pro_daily', 'global_daily'])('%s предлагает дождаться дневного обновления, не покупать обход', (quotaKind) => {
    const html = renderToStaticMarkup(<ScanRetryScreen scan={scan('quota_exhausted_user', quotaKind)} />);
    expect(html).toContain('Лимит обновится ночью по московскому времени');
    expect(html).not.toContain('href="/pro"');
  });
  it('дневной отказ показывает явную дату из сохранённых деталей', () => {
    const html = renderToStaticMarkup(<ScanRetryScreen scan={{ ...scan('quota_exhausted_user', 'pro_daily'), quota_details: { scope: 'user', reset_at: '2026-12-10T12:34:00+03:00' } }} />);
    expect(html).toContain('12:34 по Москве');
  });
  it('старый отказ без явного quota_kind не угадывает бесплатное исчерпание', () => {
    const html = renderToStaticMarkup(<ScanRetryScreen scan={scan('quota_exhausted_user')} />);
    expect(html).toContain('Попробуйте позже');
    expect(html).not.toContain('href="/pro"');
    expect(html).not.toContain('Бесплатные попытки закончились');
    expect(html).not.toContain('ночью');
  });
  it('отсутствие еды остаётся отказом фото, даже при наличии типа пакета', () => {
    const html = renderToStaticMarkup(<ScanRetryScreen scan={scan('no_food_detected', 'free_trial')} />);
    expect(html).toContain('Фото загрузилось');
    expect(html).toContain('Выбрать другое фото');
    expect(html).not.toContain('Бесплатные попытки закончились');
  });
});
