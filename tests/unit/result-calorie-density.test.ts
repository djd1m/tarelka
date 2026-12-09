import { describe, expect, it } from 'vitest';
import { highestCalorieDensityIndexes } from '../../apps/web/app/result/calorie-density.js';
import type { ResultItem, ResultSnapshot } from '../../apps/web/app/result/result-screen.js';
const snapshot = (kcal: number): ResultSnapshot => ({ source: 'USDA-FDC', source_id: 'test', name_en: 'Test', kcal_per_100g: kcal, protein_per_100g: 0, fat_per_100g: 0, carb_per_100g: 0, portion_g: 100, import_snapshot_date: '2026-01-01' });
const item = (kcal: number, overrides: Partial<ResultItem> = {}): ResultItem => ({ label_ru: 'Тест', mass_g: 100, unmatched: false, food_item_id: 'food', source_snapshot: snapshot(kcal), kcal, protein: 0, fat: 0, carb: 0, ...overrides });
describe('result density marker uses the same immutable snapshot contract as sharing', () => {
  it('rounded small portions cannot change the densest ingredient', () => {
    expect([...highestCalorieDensityIndexes([item(100), item(101, { mass_g: 5, kcal: 5 })])]).toEqual([1]);
    expect([...highestCalorieDensityIndexes([item(100, { mass_g: 5, kcal: 5 }), item(101)])]).toEqual([1]);
  });
  it('marks equal maxima without displaying a density figure', () => {
    expect([...highestCalorieDensityIndexes([item(100), item(100), item(80)])]).toEqual([0, 1]);
  });
  it('a single unknown, invalid mass or incomplete snapshot makes the global ranking unknown', () => {
    for (const bad of [item(100, { unmatched: true }), item(100, { mass_g: 0 }), item(100, { mass_g: Number.NaN }), item(100, { source_snapshot: null }), item(100, { food_item_id: null }), item(Number.NaN), item(-1)]) expect([...highestCalorieDensityIndexes([item(800), bad])]).toEqual([]);
  });
  it('uses complete recipe shares and refuses missing or unnormalized parts', () => {
    const parts = [{ foodItemId: 'a', share: 0.25, sourceSnapshot: snapshot(800) }, { foodItemId: 'b', share: 0.75, sourceSnapshot: snapshot(100) }];
    expect([...highestCalorieDensityIndexes([item(200), item(0, { parts, source_snapshot: null })])]).toEqual([1]);
    for (const invalid of [[], [parts[0]!], [{ ...parts[0]!, share: 0 }], [{ ...parts[0]!, share: Number.NaN }]]) expect([...highestCalorieDensityIndexes([item(200), item(0, { parts: invalid })])]).toEqual([]);
  });
  it('empty or zero-density results have no marker', () => {
    expect([...highestCalorieDensityIndexes([])]).toEqual([]);
    expect([...highestCalorieDensityIndexes([item(0)])]).toEqual([]);
  });
});
