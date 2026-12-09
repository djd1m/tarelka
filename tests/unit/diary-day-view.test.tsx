import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DiaryMealLink, DiaryMeals, DiarySummary, diaryMealMass, protectedDiaryPhoto } from '../../apps/web/app/diary/day-view';
import type { DiaryDay, DiaryEntry } from '../../apps/web/app/diary/diary-request';
import DiaryPage from '../../apps/web/app/diary/page';

const scan = '11111111-1111-4111-8111-111111111111';
const photo = `/api/v1/scans/${scan}/photo`;
const entry: DiaryEntry = {
  entry_id: 'entry-one', recognition_id: scan, eaten_on: '2026-12-09', meal_slot: 'snack',
  items: [{ label_ru: 'Яблоко', mass_g: 150 }],
  kcal_total: 78, protein_total: 0.5, fat_total: 0.3, carb_total: 18.4, user_corrected: false,
};
const day: DiaryDay = {
  date: '2026-12-09', entries: [entry],
  totals: { kcal: 338, protein: 8.5, fat: 8.3, carb: 57.4 }, by_meal: {},
  streak: { days: 23, frozen_days: ['2026-12-06'] },
};

describe('approved diary day presentation', () => {
  it('keeps the initial diary HTML stable across Moscow midnight', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-09T20:59:59Z'));
      const before = renderToStaticMarkup(<DiaryPage />);
      vi.setSystemTime(new Date('2026-12-09T21:00:01Z'));
      expect(renderToStaticMarkup(<DiaryPage />)).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });
  it('renders actual totals and streak without introducing goals or interactive metrics', () => {
    const html = renderToStaticMarkup(<DiarySummary day={day} />);
    for (const value of ['338', '8,5 г', '8,3 г', '57,4 г', '23 дня', '2026-12-06']) expect(html).toContain(value);
    expect(html).not.toMatch(/<button|<a\b|tabindex|role="button"|цель|2000/);
  });

  it('makes a meal exactly one semantic link to its existing result with no nested controls', () => {
    const html = renderToStaticMarkup(<DiaryMealLink entry={entry} />);
    expect(html.match(/<a\b/g)).toHaveLength(1);
    expect(html).toContain(`href="/result/${scan}"`);
    expect(html).toContain('aria-label="Открыть блюдо: Яблоко, 78 ккал"');
    expect(html).toContain('150 г');
    expect(html).not.toMatch(/<button|<input|tabindex/);
  });

  it('escapes ingredient labels as text on the meal and in its accessible name', () => {
    const html = renderToStaticMarkup(<DiaryMealLink entry={{ ...entry, items: [{ label_ru: '<img src=x onerror=alert(1)>', mass_g: 50 }] }} />);
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img');
    expect(html.match(/<a\b/g)).toHaveLength(1);
  });

  it('shows only its exact protected photo path and accepts the old API without photo_url', () => {
    expect(protectedDiaryPhoto({ ...entry, photo_url: photo })).toBe(photo);
    const html = renderToStaticMarkup(<DiaryMealLink entry={{ ...entry, photo_url: photo }} />);
    expect(html).toContain(`<img src="${photo}"`);
    expect(html).toContain('loading="lazy"');
    expect(renderToStaticMarkup(<DiaryMealLink entry={entry} />)).toContain('Без фото');
    expect(protectedDiaryPhoto({ ...entry, photo_url: null })).toBeNull();
  });

  it('rejects foreign, executable, S3, query and different-recognition preview URLs', () => {
    for (const photo_url of [
      'https://foreign.test/photo', '//foreign.test/photo', 'javascript:alert(1)', 'data:image/png;base64,eA==',
      'https://s3.cloud.ru/private/photo', `/api/v1/scans/22222222-2222-4222-8222-222222222222/photo`,
      `${photo}?redirect=https://foreign.test`, `${photo}#fragment`, `${photo}/`,
    ]) {
      expect(protectedDiaryPhoto({ ...entry, photo_url }), photo_url).toBeNull();
      const html = renderToStaticMarkup(<DiaryMealLink entry={{ ...entry, photo_url }} />);
      expect(html).toContain('Без фото');
      expect(html).not.toContain('<img');
    }
    expect(protectedDiaryPhoto({ ...entry, recognition_id: '../account', photo_url: '/api/v1/scans/../account/photo' })).toBeNull();
  });

  it('does not replace unknown, empty, zero or invalid masses with a displayed total', () => {
    for (const items of [[], [{ label_ru: 'Сыр' }], [{ mass_g: 0 }], [{ mass_g: -1 }], [{ mass_g: Number.NaN }], [{ mass_g: 50 }, {}]]) {
      const unknownMass = { ...entry, items };
      expect(diaryMealMass(unknownMass)).toBeNull();
      const html = renderToStaticMarkup(<DiaryMealLink entry={unknownMass} />);
      expect(html).not.toContain('diary-meal__mass');
      expect(html).not.toContain('0 г');
    }
    expect(diaryMealMass({ ...entry, items: [{ mass_g: 50 }, { mass_g: 20 }] })).toBe(70);
  });

  it('retains the partial-data warning and saved calorie value for unmatched food', () => {
    const html = renderToStaticMarkup(<DiaryMealLink entry={{ ...entry, items: [{ label_ru: 'Неизвестный продукт', unmatched: true }] }} />);
    expect(html).toContain('Есть продукты без данных в базе');
    expect(html).toContain('78');
    expect(html).not.toContain('0 г');
  });

  it('empty days explain explicit saving and have one action to recognition today', () => {
    const html = renderToStaticMarkup(<DiaryMeals day={{ ...day, entries: [] }} />);
    expect(html).toContain('Пока нет записей');
    expect(html).toContain('через «в дневник» после распознавания');
    expect(html).toContain('Добавить блюдо сегодня');
    expect(html.match(/<a\b/g)).toHaveLength(1);
    expect(html).toContain('href="/"');
    expect(html).not.toContain('/result/');
  });

  it('lists every actual entry and does not invent a meal time or diary record', () => {
    const html = renderToStaticMarkup(<DiaryMeals day={{ ...day, entries: [entry, { ...entry, entry_id: 'entry-two', recognition_id: '22222222-2222-4222-8222-222222222222' }] }} />);
    expect(html).toContain('2 записи');
    expect(html.match(/<a\b/g)).toHaveLength(2);
    expect(html).not.toMatch(/\d{2}:\d{2}|Мокап|Овсяная|цель/);
  });
});
