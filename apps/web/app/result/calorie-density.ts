import type { ResultItem, ResultSnapshot } from './result-screen';

/** Snapshot density is independent of portion size and rounded displayed calories. */
function density(item: ResultItem): number | null {
  if (item.unmatched || !Number.isFinite(item.mass_g) || item.mass_g <= 0) return null;
  const perGram = (snapshot: ResultSnapshot | null | undefined): number | null => {
    const value = snapshot?.kcal_per_100g;
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value / 100 : null;
  };
  if (item.parts !== undefined) {
    if (!Array.isArray(item.parts) || item.parts.length === 0) return null;
    let shares = 0;
    let total = 0;
    for (const part of item.parts) {
      if (!part || !Number.isFinite(part.share) || part.share <= 0) return null;
      const value = perGram(part.sourceSnapshot);
      if (value === null) return null;
      shares += part.share;
      total += part.share * value;
    }
    return Math.abs(shares - 1) <= 0.001 && Number.isFinite(total) ? total : null;
  }
  return item.food_item_id === null ? null : perGram(item.source_snapshot);
}

/** A global maximum is unknown if any ingredient lacks a complete density snapshot. */
export function highestCalorieDensityIndexes(items: readonly ResultItem[]): ReadonlySet<number> {
  const values = items.map(density);
  if (values.length === 0 || values.some((value) => value === null)) return new Set();
  const maximum = Math.max(...values as number[]);
  return new Set(values.flatMap((value, index) => maximum > 0 && value !== null && Math.abs(value - maximum) <= 1e-9 ? [index] : []));
}
