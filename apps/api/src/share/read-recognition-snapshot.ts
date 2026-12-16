// Чтение Snapshot скана для карточки (`BuildCardPayload` шаг 1, ADR-001).
//
// ПРАВКА ПОСЛЕ РЕВЬЮ (RV-share-card-and-growth-events-01, review-report.md). Прежняя версия
// читала `item.kcal/protein/fat/carb` НАПРЯМУЮ с позиции — таких полей в РЕАЛЬНОЙ
// персистентной форме НЕТ и не может появиться: единственный производитель этой формы,
// `persistedItem` (`apps/recognizer/src/recognize/recognize-scan.ts`), сохраняет только
// `label_ru | mass_g | unmatched | food_item_id | source_snapshot | parts`. На настоящих
// данных это давало `computeCardSnapshotFromItems` → `null` для КАЖДОГО завершённого скана —
// маршрут отвечал `503`, а прежние тесты этого не ловили, потому что вручную подставляли
// верхнеуровневые `kcal/protein/fat/carb`, которых прод никогда не пишет
// (`tests/unit/share-card-snapshot-contract.test.ts` проверяет именно это несоответствие,
// вызывая РЕАЛЬНЫЙ `persistedItem`, а не копию его формы).
//
// Контракт снимка чисел — из `docs/features/source-and-correct/01_specification.md` (строки
// 139-166, читается координатором как ссылка, не редактируется): `source_snapshot = {
// source, source_id, name_en, kcal_per_100g, protein_per_100g, fat_per_100g, carb_per_100g }`
// — СНИМОК ЗАПИСИ БАЗЫ (per-100г), не готовый итог позиции; порция — `mass_g` самой позиции, а
// не поле внутри `source_snapshot` (там его нет). Итог позиции: `kcal = round(mass_g / 100 ×
// kcal_per_100g)`, макронутриенты — так же, с округлением до одного знака.
//
// Итоги составных блюд (`parts[]`, PC-08) здесь пока не добавляются: существующий сборщик
// принимает только позиции с полным верхним source_snapshot. Плотность частей читается
// отдельно для сравнения ВСЕЙ тарелки, чтобы скрытая составная позиция не давала ложную
// звезду видимому продукту. Это не меняет состав, итоги или охват карточки.
//
// Реализация здесь СЧИТАЕТ по этому контракту сама (агрегация "сумма по совпавшим позициям" и
// выбор "верхней" позиции для имени/источника карточки остаются решением ЭТОГО файла, как и
// раньше) — `source-and-correct` не слита в эту ветку, готового агрегата от неё нет. Координатор
// при слиянии сверяет: если та фича хранит уже посчитанные `kcal_total`/`macros` на самой
// `recognition`, чтение здесь переключается на них БЕЗ смены сигнатуры
// `RecognitionCardSnapshot`.
//
// ЧИСЛА БЕРУТСЯ ИЗ Snapshot / позиций, НЕ из `recognition.model_estimate_kcal` — второе
// чтение этого поля запрещено проектным правилом (ADR-001, «путь показа»); эта функция его
// не читает вовсе, страж по исходнику (`tests/unit/share-card-field-set-guard.test.ts`)
// проверяет именно это для файлов этой фичи.

import type { DbClient, DbPool } from '@n4/db';
import { scanOwnerSql, type ScanActor } from '../scan-access.js';
import type { Kcal, Macro, ShareCardItem } from '@n4/shared';

interface RawSourceSnapshot {
  readonly source?: string;
  readonly source_id?: string;
  readonly sourceId?: string;
  readonly kcal_per_100g?: number;
  readonly kcalPer100g?: number;
  readonly protein_per_100g?: number;
  readonly proteinPer100g?: number;
  readonly fat_per_100g?: number;
  readonly fatPer100g?: number;
  readonly carb_per_100g?: number;
  readonly carbPer100g?: number;
}

interface RawRecognitionItem {
  readonly label_ru?: string;
  readonly labelRu?: string;
  readonly unmatched?: boolean;
  readonly food_item_id?: string | null;
  readonly foodItemId?: string | null;
  readonly mass_g?: number;
  readonly massG?: number;
  readonly source_snapshot?: RawSourceSnapshot | null;
  readonly sourceSnapshot?: RawSourceSnapshot | null;
  readonly parts?: readonly {
    readonly share: number;
    readonly sourceSnapshot?: RawSourceSnapshot | null;
    readonly source_snapshot?: RawSourceSnapshot | null;
  }[];
}

export interface RecognitionCardSnapshot {
  readonly dishName: string;
  /** Состав блюда — ВСЕ сопоставленные позиции, в порядке убывания калорийности (OWN-013). */
  readonly items: readonly ShareCardItem[];
  readonly kcalTotal: Kcal;
  readonly proteinTotal: Macro;
  readonly fatTotal: Macro;
  readonly carbTotal: Macro;
  readonly sourceLabel: string;
}

interface ItemNutrition {
  readonly kcal: number;
  readonly protein: number;
  readonly fat: number;
  readonly carb: number;
}

/** Имена баз данных источника — литералы канона (§6: «USDA FoodData Central»), не настройка. */
const SOURCE_DISPLAY_NAME: Record<string, string> = {
  'USDA-FDC': 'USDA FDC',
};

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Density never divides rounded portion kcal by mass, so portion corrections cannot change it. */
function calorieDensity(item: RawRecognitionItem): number | null {
  const massG = item.mass_g ?? item.massG;
  if (item.unmatched === true || typeof massG !== 'number' || !Number.isFinite(massG) || massG <= 0) return null;
  const perGram = (snapshot: RawSourceSnapshot | null | undefined): number | null => {
    const kcal = snapshot?.kcal_per_100g ?? snapshot?.kcalPer100g;
    return typeof kcal === 'number' && Number.isFinite(kcal) && kcal >= 0 ? kcal / 100 : null;
  };
  if (item.parts !== undefined) {
    if (!Array.isArray(item.parts) || item.parts.length === 0) return null;
    let shareSum = 0;
    let density = 0;
    for (const part of item.parts) {
      if (part === null || typeof part !== 'object' || typeof part.share !== 'number' || !Number.isFinite(part.share) || part.share <= 0) return null;
      const partDensity = perGram(part.sourceSnapshot ?? part.source_snapshot);
      if (partDensity === null) return null;
      shareSum += part.share;
      density += part.share * partDensity;
    }
    // Same share-sum invariant as expandRecipeParts; never normalize incomplete parts.
    return Math.abs(shareSum - 1) <= 0.001 && Number.isFinite(density) ? density : null;
  }
  if ((item.food_item_id ?? item.foodItemId ?? null) === null) return null;
  return perGram(item.source_snapshot ?? item.sourceSnapshot);
}

/**
 * Число позиции (или части составного блюда) ИЗ снимка записи базы (per-100г) и массы —
 * `docs/features/source-and-correct/01_specification.md:165`: `kcal = round(mass_g / 100 ×
 * kcal_per_100g)`, макронутриенты так же, один знак после запятой. `null` — снимок не несёт ни
 * одного из четырёх ожидаемых чисел (испорченный/чужой формат) — отсутствующее число не
 * подставляется нулём (`fail-closed-defaults.md`), позиция исключается из суммы целиком, а не
 * входит в неё нулём.
 */
function nutritionFromSnapshot(snapshot: RawSourceSnapshot | null | undefined, massG: number): ItemNutrition | null {
  if (snapshot === null || snapshot === undefined) return null;
  const kcalPer100g = snapshot.kcal_per_100g ?? snapshot.kcalPer100g;
  const proteinPer100g = snapshot.protein_per_100g ?? snapshot.proteinPer100g;
  const fatPer100g = snapshot.fat_per_100g ?? snapshot.fatPer100g;
  const carbPer100g = snapshot.carb_per_100g ?? snapshot.carbPer100g;
  if (
    typeof kcalPer100g !== 'number' ||
    typeof proteinPer100g !== 'number' ||
    typeof fatPer100g !== 'number' ||
    typeof carbPer100g !== 'number'
  ) {
    return null;
  }
  const factor = massG / 100;
  return {
    kcal: Math.round(factor * kcalPer100g),
    protein: round1(factor * proteinPer100g),
    fat: round1(factor * fatPer100g),
    carb: round1(factor * carbPer100g),
  };
}

function addNutrition(a: ItemNutrition, b: ItemNutrition): ItemNutrition {
  return { kcal: a.kcal + b.kcal, protein: a.protein + b.protein, fat: a.fat + b.fat, carb: a.carb + b.carb };
}

/** Existing portion-calorie coverage is preserved; density metadata is computed separately. */
function computeItemNutrition(item: RawRecognitionItem): ItemNutrition | null {
  const massG = item.mass_g ?? item.massG ?? 0;
  return nutritionFromSnapshot(item.source_snapshot ?? item.sourceSnapshot, massG);
}

function formatSourceLabel(snapshot: RawSourceSnapshot | null | undefined, totalMassG: number, itemCount: number): string {
  if (snapshot === null || snapshot === undefined) return '';
  const source = snapshot.source ?? '';
  const displayName = SOURCE_DISPLAY_NAME[source] ?? source;
  if (displayName === '') return '';
  return `${displayName} · ${totalMassG} г · ${pluralItems(itemCount)}`;
}

/** «1 позиция» / «3 позиции» / «5 позиций» — иначе строка читается как машинный вывод. */
function pluralItems(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} позиция`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} позиции`;
  return `${n} позиций`;
}

/**
 * Имя блюда из состава: до трёх названий, последнее через «и». Больше трёх — «и ещё N»:
 * заголовок из шести слов перестаёт быть заголовком.
 */
export function composeDishName(labels: readonly string[]): string {
  const named = labels.map((l) => l.trim()).filter((l) => l !== '');
  if (named.length === 0) return '';
  if (named.length === 1) return named[0]!;
  if (named.length === 2) return `${named[0]} и ${named[1]}`;
  if (named.length === 3) return `${named[0]}, ${named[1]} и ${named[2]}`;
  return `${named[0]}, ${named[1]} и ещё ${named.length - 2}`;
}

/**
 * Считает Snapshot карточки из массива позиций скана. `null` — ни одной сопоставленной
 * (совпавшей) позиции: делиться нечем, вызывающий обязан трактовать это как внутреннюю
 * несогласованность (`recognition.status = 'done'` без единой сопоставленной позиции
 * противоречит DEC-A-014/DEC-A-023 — `done` не достижим при нуле совпадений), а не как
 * обычный отказ маршрута.
 */
export function computeCardSnapshotFromItems(items: readonly RawRecognitionItem[]): RecognitionCardSnapshot | null {
  const densities = items.map(calorieDensity);
  const maximumDensity = densities.length > 0 && densities.every((density) => density !== null)
    ? Math.max(...densities as number[]) : null;
  type Contribution = { readonly item: RawRecognitionItem; readonly nutrition: ItemNutrition; readonly kcalPerGram: number | null; readonly highestCalorieDensity: boolean };
  const contributions: Contribution[] = [];
  for (const [index, item] of items.entries()) {
    if (item.unmatched === true) continue;
    if ((item.food_item_id ?? item.foodItemId ?? null) === null) continue;
    const nutrition = computeItemNutrition(item);
    if (nutrition === null) continue; // нечего посчитать — позиция не участвует, не нулём
    const density = densities[index] ?? null;
    contributions.push({ item, nutrition, kcalPerGram: density, highestCalorieDensity: maximumDensity !== null && maximumDensity > 0 && density !== null && Math.abs(density - maximumDensity) <= 1e-9 });
  }
  if (contributions.length === 0) return null;

  let total: ItemNutrition = { kcal: 0, protein: 0, fat: 0, carb: 0 };
  let top = contributions[0]!;
  for (const contribution of contributions) {
    total = addNutrition(total, contribution.nutrition);
    if (contribution.nutrition.kcal > top.nutrition.kcal) top = contribution;
  }

  // ИМЯ — ПО СОСТАВУ, а не по самой калорийной позиции (OWN-013). Прежнее имя бралось у `top`,
  // и тарелка «огурец, помидор и хлеб» называлась на карточке «хлеб»: числа считались по трём
  // позициям, имя описывало одну. Владелец увидел это на живой карточке 16.09.2026.
  const dishName = composeDishName(contributions.map((c) => c.item.label_ru ?? c.item.labelRu ?? ''));
  // СТРОКА ИСТОЧНИКА — ТОЖЕ ПРО ВСЁ БЛЮДО. Прежняя несла идентификатор записи и массу ОДНОЙ
  // позиции («USDA FDC #172686 · 15 г») рядом с итогом по трём — читалось как «77 ккал в 15 г
  // хлеба», то есть как неверное утверждение о еде. Идентификатор записи уходит с карточки:
  // для одной позиции он проверяем, для блюда из трёх — бессмыслен; проверяемость сохраняется
  // на экране результата, где у КАЖДОЙ позиции свой источник.
  const totalMassG = contributions.reduce((sum, c) => sum + (c.item.mass_g ?? c.item.massG ?? 0), 0);
  const sourceLabel = formatSourceLabel(top.item.source_snapshot ?? top.item.sourceSnapshot, totalMassG, contributions.length);

  // Состав — по убыванию калорийности: первым идёт то, что определило имя блюда, и читатель
  // видит, почему блюдо названо именно так.
  const cardItems = [...contributions]
    .sort((a, b) => b.nutrition.kcal - a.nutrition.kcal)
    .map((c) => ({
      label: c.item.label_ru ?? c.item.labelRu ?? '',
      massG: c.item.mass_g ?? c.item.massG ?? 0,
      kcal: c.nutrition.kcal,
      kcalPerGram: c.kcalPerGram,
      highestCalorieDensity: c.highestCalorieDensity,
    }));

  return {
    dishName,
    items: cardItems,
    kcalTotal: Math.round(total.kcal) as Kcal,
    proteinTotal: round1(total.protein) as Macro,
    fatTotal: round1(total.fat) as Macro,
    carbTotal: round1(total.carb) as Macro,
    sourceLabel,
  };
}

interface RecognitionForCard {
  readonly status: string;
  readonly photoId: string | null;
  readonly cardId: string | null;
  readonly cardOwner: string | null;
  readonly revoked: boolean;
}

// Проверяем сессию, скан и уже выпущенную ссылку одним снимком БД.
export async function findOwnedRecognition(executor: DbPool | DbClient, recognitionId: string, actor: ScanActor): Promise<RecognitionForCard | null> {
  const result = await executor.query<RecognitionForCard>(
    `SELECT r.status, r.photo_id AS "photoId", c.id AS "cardId", c.owner_key AS "cardOwner",
            c.revoked_at IS NOT NULL AS revoked
     FROM recognition r LEFT JOIN share_card c ON c.recognition_id = r.id
     WHERE r.id = $1 AND ${scanOwnerSql('r', '$2', '$3')}`,
    [recognitionId, actor.deviceSessionId, actor.accountId],
  );
  return result.rows[0] ?? null;
}

export async function readRecognitionSnapshot(executor: DbPool | DbClient, recognitionId: string): Promise<RecognitionCardSnapshot | null> {
  const result = await executor.query<{ items: unknown }>('SELECT items FROM recognition WHERE id = $1', [recognitionId]);
  const row = result.rows[0];
  if (row === undefined) return null;
  const items = Array.isArray(row.items) ? (row.items as RawRecognitionItem[]) : [];
  return computeCardSnapshotFromItems(items);
}
