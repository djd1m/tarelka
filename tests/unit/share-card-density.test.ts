import { describe, expect, it } from 'vitest';
import type { Kcal, Macro, ShareCardItem } from '@n4/shared';
import { persistedItem } from '../../apps/recognizer/src/recognize/recognize-scan.js';
import { computeCardSnapshotFromItems } from '../../apps/api/src/share/read-recognition-snapshot.js';
import { buildCardPayload, MAX_CARD_ITEMS } from '../../apps/api/src/share/build-card-payload.js';

const source = (kcal: number) => ({ source: 'USDA-FDC', source_id: 'fixture', name_en: 'Food', kcal_per_100g: kcal, protein_per_100g: 10, fat_per_100g: 20, carb_per_100g: 30 });
const food = (label: string, mass: number, kcal: number) => persistedItem({ labelRu: label, massG: mass }, { foodItemId: `food-${label}`, portionG: mass, sourceSnapshot: source(kcal) });
const plate = () => [food('Сыр', 50, 408), food('Сало', 25, 812), food('Хлебец', 20, 366)];
const payload = (items: readonly ShareCardItem[]) => buildCardPayload({ dishName: 'Блюдо', items, kcal: 480 as Kcal, proteinG: 9.5 as Macro, fatG: 19 as Macro, carbG: 28.5 as Macro, sourceLabel: 'USDA FDC', photoUrl: 'https://photo.invalid/image.jpg', tier: 'free' });

describe('share card energy density from immutable recognition snapshots', () => {
  it('marks fat by density rather than the larger cheese calorie portion, preserving all nutrition totals', () => {
    const snapshot = computeCardSnapshotFromItems(plate())!;
    expect(snapshot.items).toEqual([
      { label: 'Сыр', massG: 50, kcal: 204, kcalPerGram: 4.08, highestCalorieDensity: false },
      { label: 'Сало', massG: 25, kcal: 203, kcalPerGram: 8.12, highestCalorieDensity: true },
      { label: 'Хлебец', massG: 20, kcal: 73, kcalPerGram: 3.66, highestCalorieDensity: false },
    ]);
    expect({ kcal: snapshot.kcalTotal, protein: snapshot.proteinTotal, fat: snapshot.fatTotal, carb: snapshot.carbTotal }).toEqual({ kcal: 480, protein: 9.5, fat: 19, carb: 28.5 });
    expect(snapshot.dishName).toBe('Сыр, Сало и Хлебец');
    expect(snapshot.sourceLabel).toBe('USDA FDC · 95 г · 3 позиции');
    expect(snapshot.items[2]!.kcal / snapshot.items[2]!.massG).toBe(3.65);
    expect(snapshot.items[2]!.kcalPerGram).toBe(3.66);
  });

  it('does not read stale portion kcal fields or mutate immutable snapshots', () => {
    const items = plate().map((item) => ({ ...item, kcal: 99999 }));
    const before = JSON.stringify(items);
    const result = computeCardSnapshotFromItems(items)!;
    expect(result.items.find((item) => item.highestCalorieDensity)?.label).toBe('Сало');
    expect(result.kcalTotal).toBe(480);
    expect(JSON.stringify(items)).toBe(before);
  });

  it('keeps density unchanged after a portion edit and uses a replacement snapshot when food changes', () => {
    const items = plate(); items[1] = { ...items[1]!, mass_g: 5 };
    const small = computeCardSnapshotFromItems(items)!;
    expect(small.items.find((item) => item.label === 'Сало')).toMatchObject({ kcal: 41, kcalPerGram: 8.12, highestCalorieDensity: true });
    items[1] = food('Огурец', 5, 15);
    const replaced = computeCardSnapshotFromItems(items)!;
    expect(replaced.items.find((item) => item.highestCalorieDensity)?.label).toBe('Сыр');
  });

  it.each([
    { unmatched: true }, { mass_g: 0 }, { mass_g: -1 }, { mass_g: Number.NaN }, { mass_g: Number.POSITIVE_INFINITY },
    { source_snapshot: null }, { food_item_id: null },
    { source_snapshot: source(Number.NaN) }, { source_snapshot: source(Number.POSITIVE_INFINITY) }, { source_snapshot: source(-1) },
  ])('does not claim a plate maximum when an original item has unknown density: %j', (change) => {
    const unknown = { ...food('Неизвестно', 50, 100), ...change };
    const snapshot = computeCardSnapshotFromItems([food('Сыр', 50, 408), unknown])!;
    expect(snapshot.items.some((item) => item.highestCalorieDensity)).toBe(false);
    const visibleUnknown = snapshot.items.find((item) => item.label === 'Неизвестно');
    if (visibleUnknown) expect(visibleUnknown.kcalPerGram).toBeNull();
  });

  it('flags every maximum within EPS1e-9, retaining original order rather than choosing an arbitrary tie', () => {
    const snapshot = computeCardSnapshotFromItems([food('А', 50, 408), food('Б', 25, 408 + 5e-8), food('В', 100, 408 + 2e-6)])!;
    expect(snapshot.items.filter((item) => item.highestCalorieDensity).map((item) => item.label)).toEqual(['В']);
    const tied = computeCardSnapshotFromItems([food('А', 50, 408), food('Б', 25, 408 + 5e-8), food('В', 100, 100)])!;
    expect(tied.items.filter((item) => item.highestCalorieDensity).map((item) => item.label)).toEqual(['А', 'Б']);
  });

  it('does not mark a maximum when every density is zero', () => {
    const snapshot = computeCardSnapshotFromItems([food('Вода', 50, 0), food('Вода 2', 25, 0)])!;
    expect(snapshot.items.every((item) => item.kcalPerGram === 0 && item.highestCalorieDensity === false)).toBe(true);
  });

  it('compares all original foods before card truncation and never promotes a visible runner-up', () => {
    const items = Array.from({ length: MAX_CARD_ITEMS }, (_, index) => food(`Обычный ${index}`, 100, 100));
    items.push(food('Очень малая порция плотного продукта', .01, 812));
    const snapshot = computeCardSnapshotFromItems(items)!;
    expect(snapshot.items.at(-1)).toMatchObject({ kcal: 0, kcalPerGram: 8.12, highestCalorieDensity: true });
    const visible = payload(snapshot.items);
    expect(visible.items).toHaveLength(MAX_CARD_ITEMS);
    expect(visible.items.some((item) => item.highestCalorieDensity)).toBe(false);
  });

  it('uses complete weighted parts in preference to a misleading top-level snapshot without changing portion arithmetic', () => {
    const composite = { ...food('Составное', 50, 900), parts: [{ share: .25, sourceSnapshot: source(200) }, { share: .75, sourceSnapshot: source(400) }] };
    const snapshot = computeCardSnapshotFromItems([food('Сыр', 50, 408), composite])!;
    expect(snapshot.items.find((item) => item.label === 'Составное')).toMatchObject({ kcal: 450, kcalPerGram: 3.5, highestCalorieDensity: false });
    expect(snapshot.items.find((item) => item.label === 'Сыр')).toMatchObject({ highestCalorieDensity: true });
    expect(snapshot.kcalTotal).toBe(654); // existing upper-snapshot portion arithmetic is untouched
  });

  it('does not silently add unsupported composites to existing card totals, or mark a lower visible product', () => {
    const composite = { ...food('Составное', 25, 100), source_snapshot: null, parts: [{ share: .5, sourceSnapshot: source(800) }, { share: .5, sourceSnapshot: source(900) }] };
    const snapshot = computeCardSnapshotFromItems([food('Сыр', 50, 408), composite])!;
    expect(snapshot.items).toEqual([{ label: 'Сыр', massG: 50, kcal: 204, kcalPerGram: 4.08, highestCalorieDensity: false }]);
    expect(snapshot.kcalTotal).toBe(204);
    expect(snapshot.sourceLabel).toBe('USDA FDC · 50 г · 1 позиция');
  });

  it.each([
    [], [{ share: .5, sourceSnapshot: source(800) }],
    [{ share: .5, sourceSnapshot: source(800) }, { share: .5, sourceSnapshot: null }],
    [{ share: 0, sourceSnapshot: source(800) }, { share: 1, sourceSnapshot: source(400) }],
    [{ share: Number.NaN, sourceSnapshot: source(800) }],
    [{ share: 1, sourceSnapshot: source(Number.POSITIVE_INFINITY) }],
  ].map((parts) => ({ parts })))('treats incomplete/invalid parts as unknown, never falling back to top-level density: %j', ({ parts }) => {
    const snapshot = computeCardSnapshotFromItems([food('Сыр', 50, 408), { ...food('Составное', 50, 900), parts }])!;
    expect(snapshot.items.find((item) => item.label === 'Составное')?.kcalPerGram).toBeNull();
    expect(snapshot.items.some((item) => item.highestCalorieDensity)).toBe(false);
  });
});

describe('share card density metadata boundary', () => {
  it('keeps the exact legacy item shape when optional metadata is absent', () => {
    expect(payload([{ label: 'Сыр', massG: 50, kcal: 204 }]).items).toEqual([{ label: 'Сыр', massG: 50, kcal: 204 }]);
  });

  it('explicitly carries only allowed density metadata and strips unrelated nested fields', () => {
    const result = payload([{ label: 'Сало', massG: 25, kcal: 203, kcalPerGram: 8.12, highestCalorieDensity: true, source_snapshot: { secret: true }, account_id: 'private' } as ShareCardItem]);
    expect(result.items).toEqual([{ label: 'Сало', massG: 25, kcal: 203, kcalPerGram: 8.12, highestCalorieDensity: true }]);
    expect(Object.keys(result)).toHaveLength(9);
    expect(JSON.stringify(result)).not.toContain('private');
  });

  it.each([null, -1, Number.NaN, Number.POSITIVE_INFINITY, '8.12', undefined])('cannot render a true marker with invalid or missing density %s', (kcalPerGram) => {
    const result = payload([{ label: 'Сало', massG: 25, kcal: 203, kcalPerGram, highestCalorieDensity: true } as ShareCardItem]);
    expect(result.items[0]?.highestCalorieDensity).toBe(false);
    if (kcalPerGram !== undefined) expect(result.items[0]?.kcalPerGram).toBeNull();
  });

  it('keeps known zero density without marking it', () => {
    expect(payload([{ label: 'Вода', massG: 50, kcal: 0, kcalPerGram: 0, highestCalorieDensity: true }]).items[0]).toMatchObject({ kcalPerGram: 0, highestCalorieDensity: false });
  });
});
