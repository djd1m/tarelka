// Native 1080×1920 share card: source photo, glass calorie panel, vertical macro chips,
// ingredient tiles and an explicit energy-density legend. Only the original photograph is
// resized/cropped; glass extracts and blurs that same image. Badge position and contrast
// remain the owner-approved 64px offsets and the existing darkened photo-glass treatment.

import type { ShareCardItem, ShareCardRenderInput } from '@n4/shared';
import { escapeSvgText } from '@n4/shared';

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1920;

/** Исторические границы сторис. Бейдж с 02.12.2026 размещается у края по решению владельца. */
export const SAFE_TOP = 250;
export const SAFE_BOTTOM = CARD_HEIGHT - 250;

/** Фото — на ВЕСЬ холст. Константа сохранена: на неё ссылаются тесты геометрии. */
export const PHOTO_HEIGHT = CARD_HEIGHT;

const SIDE_MARGIN = 64;
export const AVAILABLE_TEXT_WIDTH_PX = CARD_WIDTH - 2 * SIDE_MARGIN;

/** 1920 × 0,08 = 153,6 — верхняя граница FR-3. Фактическая высота вдвое меньше. */
export const BADGE_MAX_HEIGHT = Math.floor(CARD_HEIGHT * 0.08);
export const BADGE_HEIGHT = 88;
const BADGE_ICON_SIZE = 46;
const BADGE_PADDING_X = 28;
/**
 * Справа отступ БОЛЬШЕ левого и равен радиусу торца. Слева у пилюли круглый знак — он повторяет
 * форму дуги и смотрится в ней естественно; справа стоит буква, и при отступе «как слева» она
 * зрительно упирается в скругление (владелец: «слово целиком внутри — НО ВПРИТЫК»). Отступ,
 * равный радиусу, гарантирует, что последний глиф не заходит в дугу вовсе.
 */
const BADGE_PADDING_RIGHT = BADGE_HEIGHT / 2;
const BADGE_GAP = 14;
const BADGE_TEXT = 'Тарелка';
const BADGE_TEXT_FONT_PX = 38;

/** Editorial footer stays inside the historical readable Stories region. */
export const SOURCE_LABEL_Y = 1570;
const DISH_NAME_FONT_PX = 58;
const HERO_FONT_PX = 116;
const GRID_BOTTOM = 1436;
const GRID_GAP = 16;
const INK_TILE = '#F9EDD6';
const ITEM_GOLD = '#FFD077';
const DENSITY_ACCENT = '#FF79AA';

export const SOURCE_LABEL_MIN_FONT_PX = 16;
export const SOURCE_LABEL_START_FONT_PX = 26;
export const DISH_NAME_MIN_FONT_PX = 32;
export const DISH_NAME_START_FONT_PX = DISH_NAME_FONT_PX;

const INK = '#F6EEDF';
const MUTED = '#B9B0A2';
const ACCENT = '#FFC531';

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface CardGeometry {
  readonly badgeRect: Rect;
  /** Чипы макронутриентов — то, что прежде было «плитками чисел». */
  readonly tileRects: readonly Rect[];
  readonly heroBaselineY: number;
  readonly sourceLabelY: number;
}

/** Ширина бейджа считается по тексту: пилюля обнимает содержимое, а не растянута на глазок. */
function badgeWidth(): number {
  return BADGE_PADDING_X + BADGE_ICON_SIZE + BADGE_GAP + BADGE_TEXT_WIDTH_PX + BADGE_PADDING_RIGHT;
}

/**
 * Бейдж — сверху слева с равными отступами; числа — внизу: диапазоны Y не пересекаются
 * по построению, а не «на глаз» (`04_refinement.md`, «Стражи…»).
 */
export interface EditorialCardGeometry {
  readonly calorieRect: Rect;
  readonly macroRects: readonly Rect[];
  readonly ingredientRects: readonly Rect[];
  readonly titleRect: Rect;
  readonly dishNameY: number;
  readonly sourceLabelY: number;
  readonly densityLegendY: number;
  readonly brandY: number;
}

/** One to five source items: at most three columns, short second row centred. */
export function computeEditorialGeometry(itemCount: number = 3): EditorialCardGeometry {
  const count = Math.max(1, Math.min(5, Math.trunc(itemCount) || 1));
  const columns = Math.min(3, count);
  const rows = Math.ceil(count / 3);
  const height = rows === 1 ? 208 : 164;
  const gridTop = GRID_BOTTOM - rows * height - (rows - 1) * GRID_GAP;
  const width = Math.floor((AVAILABLE_TEXT_WIDTH_PX - (columns - 1) * GRID_GAP) / columns);
  const ingredientRects = Array.from({ length: count }, (_, index): Rect => {
    const row = Math.floor(index / 3);
    const inRow = Math.min(3, count - row * 3);
    const rowWidth = inRow * width + (inRow - 1) * GRID_GAP;
    return { x: Math.floor((CARD_WIDTH - rowWidth) / 2) + (index % 3) * (width + GRID_GAP), y: gridTop + row * (height + GRID_GAP), width, height };
  });
  const statsTop = gridTop - 260;
  return {
    calorieRect: { x: SIDE_MARGIN, y: statsTop, width: 392, height: 236 },
    macroRects: [0, 1, 2].map((index) => ({ x: 480, y: statsTop + index * 84, width: CARD_WIDTH - SIDE_MARGIN - 480, height: 68 })),
    ingredientRects,
    titleRect: { x: SIDE_MARGIN, y: 1456, width: AVAILABLE_TEXT_WIDTH_PX, height: 72 },
    dishNameY: 1518,
    sourceLabelY: SOURCE_LABEL_Y,
    densityLegendY: 1612,
    brandY: 1660,
  };
}

export function computeCardGeometry(itemCount: number = 3): CardGeometry {
  const layout = computeEditorialGeometry(itemCount);
  const badgeRect: Rect = { x: SIDE_MARGIN, y: SIDE_MARGIN, width: badgeWidth(), height: BADGE_HEIGHT };
  return { badgeRect, tileRects: layout.macroRects, heroBaselineY: layout.calorieRect.y + 142, sourceLabelY: SOURCE_LABEL_Y };
}

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

/** Инвариант геометрии — проверяется тестом; функция экспортируется, чтобы страж мог её вызвать. */
export function badgeOverlapsAnyTile(geometry: CardGeometry): boolean {
  return geometry.tileRects.some((tile) => rectsOverlap(geometry.badgeRect, tile));
}

/**
 * Оценка ширины строки без метрик шрифта (у проекта НОЛЬ зависимостей ради этого): средняя
 * ширина глифа как доля кегля.
 *
 * ЗАМЕРЕНО 16.09.2026 растеризацией обоих шрифтов (владелец: «слово Тарелка должно быть целиком
 * внутри бейджа»). Прежний единый коэффициент 0,58 был ЗАНИЖЕН, а комментарий рядом с ним
 * утверждал обратное — «намеренно завышена». Из-за этого пилюля бейджа оказалась на 25 px уже
 * своего текста, и последняя буква вылезала за край.
 *
 *   Unbounded 700 38px «Тарелка»                 → 180 px, коэффициент 0,677
 *   Unbounded 800 58px «огурец, помидор и хлеб»  → 808 px, коэффициент 0,633
 *   Onest     400 34px «огурец · 95 г»           → 226 px, коэффициент 0,511
 *   Onest     400 26px «USDA FDC · 230 г · …»    → 392 px, коэффициент 0,538
 *
 * Единый безопасный коэффициент невозможен: строка из широких глифов («ЩЩЩ…») даёт 1,32 у
 * Unbounded и 1,09 у Onest. Поэтому оценка остаётся ОЦЕНКОЙ для подгонки кегля, а фактическое
 * непопадание текста за края ловится ИЗМЕРЕНИЕМ РАСТРА (`share-card-text-fits.test.ts`) — то
 * есть на слое 1, а не доверием к формуле.
 */
export const CHAR_WIDTH_FACTOR_DISPLAY = 0.72;
export const CHAR_WIDTH_FACTOR_TEXT = 0.6;

export function estimateTextWidthPx(text: string, fontSizePx: number, factor: number = CHAR_WIDTH_FACTOR_DISPLAY): number {
  return text.length * fontSizePx * factor;
}

/**
 * Ширина слова «Тарелка» в Unbounded 700 на 38 px — ЗАМЕРЕНА, а не оценена: это константа
 * бренда, она не меняется от карточки к карточке, и пилюля обязана обнимать её точно.
 * С текущими shipped variable fonts (02.12.2026) измеренный растр занимает 208 px,
 * включая `letter-spacing="0.5"`; прежняя константа 184 оставляла слово ближе радиуса
 * правого торца. Строгий raster-страж и сам отступ сохранены. Интервал добавляется
 * ПОСЛЕ каждого глифа, включая последний, и без него замер оказывается на 3-4 px короче
 * фактического растра. Тест `share-card-text-fits` перемеряет это растром и падает, если
 * поменялись шрифт, кегль, интервал или само слово.
 */
export const BADGE_TEXT_WIDTH_PX = 208;

export interface FittedText {
  readonly text: string;
  readonly fontSizePx: number;
}

export function fitTextToWidth(
  text: string,
  maxWidthPx: number,
  startFontSizePx: number,
  minFontSizePx: number,
  factor: number = CHAR_WIDTH_FACTOR_DISPLAY,
): FittedText {
  let fontSizePx = startFontSizePx;
  while (fontSizePx > minFontSizePx && estimateTextWidthPx(text, fontSizePx, factor) > maxWidthPx) {
    fontSizePx -= 2;
  }
  let candidate = text;
  while (candidate.length > 1 && estimateTextWidthPx(candidate, fontSizePx, factor) > maxWidthPx) {
    // На длине 2 отрезать «два символа и добавить многоточие» НЕЛЬЗЯ: `slice(0, max(1, 0))`
    // возвращает тот же один символ, к нему снова приписывается «…», и строка становится
    // НЕПОДВИЖНОЙ ТОЧКОЙ — цикл крутится вечно. Это латентный дефект прежней редакции: он не
    // проявлялся, пока подобранный кегль успевал уложить строку раньше, чем она доходила до
    // длины 2, и вскрылся при новой ширине колонки (OWN-013). Сравнение с предыдущим значением
    // оставлено ВТОРЫМ рубежом: оно делает завершение свойством кода, а не расчёта границ.
    const next = candidate.length <= 2 ? candidate.slice(0, 1) : `${candidate.slice(0, candidate.length - 2)}…`;
    if (next === candidate) break;
    candidate = next;
  }
  return { text: candidate, fontSizePx };
}

// Шрифты — ТЕ ЖЕ два семейства, что у `web` (`apps/web/app/globals.css`): 'Unbounded' на
// заголовке/числах, 'Onest' на обычном тексте. `font-family` в SVG раньше не указывался вовсе —
// на стенде `api` в образе `node:*-slim` нет НИ ОДНОГО шрифта и `fontconfig` не установлен
// (`fc-list` в контейнере → 0 строк), рисовать текст librsvg было нечем, и он молча пропускался
// (пустой глиф, а не ошибка). Дублирование строки — не опечатка: SVG не поддерживает CSS custom
// properties (`var(--font-display)`), и `--font-display` из `globals.css` здесь физически
// недоступен — этот файл рендерится СЕРВЕРОМ, вне DOM.
const FONT_FAMILY_DISPLAY = "'Unbounded', 'Onest', sans-serif";
const FONT_FAMILY_TEXT = "'Onest', sans-serif";

/** Знак «Тарелка»: тарелка с бликом. Своя геометрия, без внешних ресурсов. */
function badgeIconMarkup(x: number, y: number, size: number): string {
  const cx = x + size / 2;
  const cy = y + size / 2;
  const r = size / 2;
  return `
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${INK}" stroke-width="3" opacity="0.9" />
    <circle cx="${cx}" cy="${cy}" r="${(r * 0.52).toFixed(1)}" fill="${ACCENT}" />
    <path d="M ${(cx - r * 0.62).toFixed(1)} ${(cy - r * 0.18).toFixed(1)} a ${(r * 0.64).toFixed(1)} ${(r * 0.64).toFixed(1)} 0 0 1 ${(r * 0.52).toFixed(1)} ${(-r * 0.5).toFixed(1)}"
          fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round" opacity="0.65" />
  `;
}

function badgeMarkup(rect: Rect): string {
  const iconX = rect.x + BADGE_PADDING_X;
  const iconY = rect.y + (rect.height - BADGE_ICON_SIZE) / 2;
  const textX = iconX + BADGE_ICON_SIZE + BADGE_GAP;
  const textY = rect.y + rect.height / 2 + BADGE_TEXT_FONT_PX * 0.35;
  // Заливка и обводка — поверх УЖЕ размытого участка фото (`frostedPillLayers`): вместе это и
  // есть матовое стекло. Светлая линия по верхней кромке — «пойманный свет», приём, который
  // отличает стекло от полупрозрачного прямоугольника.
  return `
    <rect x="${rect.x}" y="${rect.y}" width="${rect.width}" height="${rect.height}" rx="${rect.height / 2}"
          fill="#15101C" fill-opacity="0.30" stroke="#FFFFFF" stroke-opacity="0.30" stroke-width="1.5" />
    <path d="M ${rect.x + rect.height / 2} ${rect.y + 1.5} H ${rect.x + rect.width - rect.height / 2}"
          stroke="#FFFFFF" stroke-opacity="0.5" stroke-width="1.5" stroke-linecap="round" fill="none" />
    ${badgeIconMarkup(iconX, iconY, BADGE_ICON_SIZE)}
    <text x="${textX}" y="${textY}" font-family="${FONT_FAMILY_DISPLAY}" font-size="${BADGE_TEXT_FONT_PX}"
          font-weight="700" letter-spacing="0.5" fill="${INK}">${escapeSvgText(BADGE_TEXT)}</text>
  `;
}

/** Vector marker, deliberately paired with a density label rather than a favourite action. */
function densityStar(x: number, y: number, size: number): string {
  return `<path d="M12 1.8 15.1 8.1 22 9.1 17 14 18.2 20.9 12 17.6 5.8 20.9 7 14 2 9.1 8.9 8.1Z" transform="translate(${x} ${y}) scale(${size / 24})" fill="${DENSITY_ACCENT}" />`;
}

function labelWidthFactor(value: string, base: number, broadExtra: number): number {
  const broad = [...value].filter((letter) => /[ЩШЖЮФWM]/u.test(letter)).length;
  return base + (broad / Math.max(1, value.length)) * broadExtra;
}

function hasDensityMark(item: ShareCardItem): item is ShareCardItem & { readonly kcalPerGram: number } {
  return item.highestCalorieDensity === true && typeof item.kcalPerGram === 'number' && Number.isFinite(item.kcalPerGram) && item.kcalPerGram > 0 && Number.isFinite(item.massG) && item.massG > 0;
}

function glassFrame(rect: Rect, radius: number): string {
  return `<rect x="${rect.x}" y="${rect.y}" width="${rect.width}" height="${rect.height}" rx="${radius}" fill="#FFFFFF" fill-opacity="0.065" stroke="#FFFFFF" stroke-opacity="0.24" stroke-width="1.5" />`;
}

function ingredientTilesMarkup(items: readonly ShareCardItem[], rects: readonly Rect[]): string {
  return items.slice(0, 5).map((item, index) => {
    const rect = rects[index]!;
    const compact = rect.height < 200;
    const cx = rect.x + rect.width / 2;
    const number = fitTextToWidth(String(item.kcal), rect.width - 44, compact ? 48 : 58, 30, 0.82);
    // Broad Cyrillic capitals need more space than ordinary ingredient labels.
    const labelFactor = labelWidthFactor(item.label, 0.72, 0.43);
    const label = fitTextToWidth(item.label, rect.width - 36, compact ? 30 : 34, 24, labelFactor);
    const mass = fitTextToWidth(`${item.massG} г`, rect.width - 36, compact ? 26 : 29, 22, CHAR_WIDTH_FACTOR_TEXT);
    const density = hasDensityMark(item) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(item.kcalPerGram) : null;
    const densityText = density === null ? null : `${density} ккал/г`;
    const densityY = rect.y + (compact ? 145 : 187);
    const densityWidth = densityText === null ? 0 : estimateTextWidthPx(densityText, 24, CHAR_WIDTH_FACTOR_TEXT);
    const densityLeft = cx - (densityWidth + 32) / 2;
    return `${glassFrame(rect, 30)}
      <text x="${cx}" y="${rect.y + (compact ? 48 : 62)}" text-anchor="middle" font-family="${FONT_FAMILY_DISPLAY}" font-size="${number.fontSizePx}" font-weight="600" fill="${ITEM_GOLD}">${escapeSvgText(number.text)}</text>
      <text x="${cx}" y="${rect.y + (compact ? 85 : 109)}" text-anchor="middle" font-family="${FONT_FAMILY_TEXT}" font-size="${label.fontSizePx}" font-weight="500" fill="${INK_TILE}">${escapeSvgText(label.text)}</text>
      <text x="${cx}" y="${rect.y + (compact ? 117 : 150)}" text-anchor="middle" font-family="${FONT_FAMILY_TEXT}" font-size="${mass.fontSizePx}" fill="${MUTED}">${escapeSvgText(mass.text)}</text>
      ${densityText === null ? '' : `${densityStar(densityLeft, densityY - 21, 22)}<text x="${densityLeft + 31}" y="${densityY}" font-family="${FONT_FAMILY_TEXT}" font-size="24" font-weight="500" fill="${DENSITY_ACCENT}">${escapeSvgText(densityText)}</text>`}`;
  }).join('\n');
}

/** The actual photo keeps its upper attention crop; only its lower text transition moves. */
export function computePhotoLayout(itemCount: number, titleFontSizePx: number = DISH_NAME_START_FONT_PX) {
  const layout = computeEditorialGeometry(itemCount);
  const titleTop = layout.dishNameY - titleFontSizePx;
  return { itemsBlockTop: layout.ingredientRects[0]!.y, dishNameY: layout.dishNameY,
    scrimTop: Math.max(SAFE_TOP, Math.min(layout.calorieRect.y - 130, titleTop - 150)),
    fadeStart: layout.calorieRect.y + 80,
    photoHeight: layout.calorieRect.y + 360 };
}

/** Public for deterministic vector/geometry tests; raster production uses the same SVG. */
export function buildEditorialSvgOverlay(input: ShareCardRenderInput): string {
  const geometry = computeCardGeometry(input.items.length);
  const layout = computeEditorialGeometry(input.items.length);
  const fittedTitle = fitTextToWidth(input.dishName, AVAILABLE_TEXT_WIDTH_PX, DISH_NAME_START_FONT_PX, DISH_NAME_MIN_FONT_PX, labelWidthFactor(input.dishName, CHAR_WIDTH_FACTOR_DISPLAY, 0.65));
  const source = fitTextToWidth(input.sourceLabel, AVAILABLE_TEXT_WIDTH_PX, SOURCE_LABEL_START_FONT_PX, SOURCE_LABEL_MIN_FONT_PX, labelWidthFactor(input.sourceLabel, CHAR_WIDTH_FACTOR_TEXT, 0.55));
  const hero = fitTextToWidth(String(input.kcal), layout.calorieRect.width - 48, HERO_FONT_PX, 64, 0.82);
  const formatMacro = (value: number): string => `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(value)} г`;
  const macros = [
    { label: 'белки', value: formatMacro(input.proteinG), colour: '#F78391' },
    { label: 'жиры', value: formatMacro(input.fatG), colour: '#F4DE5D' },
    { label: 'углеводы', value: formatMacro(input.carbG), colour: '#8EE572' },
  ];
  const macroMarkup = layout.macroRects.map((rect, index) => {
    const macro = macros[index]!;
    const value = fitTextToWidth(macro.value, 172, 34, 24);
    return `${glassFrame(rect, 34)}<rect x="${rect.x + 8}" y="${rect.y + 8}" width="194" height="52" rx="26" fill="${macro.colour}" />
      <text x="${rect.x + 105}" y="${rect.y + 44}" text-anchor="middle" font-family="${FONT_FAMILY_DISPLAY}" font-size="${value.fontSizePx}" font-weight="700" fill="#211821">${escapeSvgText(value.text)}</text>
      <text x="${rect.x + 222}" y="${rect.y + 45}" font-family="${FONT_FAMILY_TEXT}" font-size="32" fill="${INK}">${macro.label}</text>`;
  }).join('\n');
  const densityShown = input.items.slice(0, 5).some(hasDensityMark);
  const { scrimTop } = computePhotoLayout(input.items.length, fittedTitle.fontSizePx);
  const calorie = layout.calorieRect;
  return `<svg width="${CARD_WIDTH}" height="${CARD_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="scrim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#15101C" stop-opacity="0"/><stop offset="0.3" stop-color="#15101C" stop-opacity="0.35"/><stop offset="0.65" stop-color="#15101C" stop-opacity="0.86"/><stop offset="1" stop-color="#15101C" stop-opacity="0.985"/></linearGradient>
      <linearGradient id="topScrim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#15101C" stop-opacity="0.12"/><stop offset="1" stop-color="#15101C" stop-opacity="0"/></linearGradient>
    </defs>
    <rect x="0" y="0" width="${CARD_WIDTH}" height="${SIDE_MARGIN + BADGE_HEIGHT + 80}" fill="url(#topScrim)"/>
    <rect x="0" y="${scrimTop}" width="${CARD_WIDTH}" height="${CARD_HEIGHT - scrimTop}" fill="url(#scrim)"/>
    ${input.badgeRendered ? badgeMarkup(geometry.badgeRect) : ''}
    ${glassFrame(calorie, 34)}
    <text x="${calorie.x + calorie.width / 2}" y="${geometry.heroBaselineY}" text-anchor="middle" font-family="${FONT_FAMILY_DISPLAY}" font-size="${hero.fontSizePx}" font-weight="800" fill="${INK}">${escapeSvgText(hero.text)}</text>
    <text x="${calorie.x + calorie.width / 2}" y="${calorie.y + 198}" text-anchor="middle" font-family="${FONT_FAMILY_TEXT}" font-size="38" fill="${ITEM_GOLD}">калорий</text>
    ${macroMarkup}
    ${ingredientTilesMarkup(input.items, layout.ingredientRects)}
    <text x="${SIDE_MARGIN}" y="${layout.dishNameY}" font-family="${FONT_FAMILY_DISPLAY}" font-size="${fittedTitle.fontSizePx}" font-weight="800" fill="${INK}">${escapeSvgText(fittedTitle.text)}</text>
    <text x="${SIDE_MARGIN}" y="${layout.sourceLabelY}" font-family="${FONT_FAMILY_TEXT}" font-size="${source.fontSizePx}" fill="${MUTED}">${escapeSvgText(source.text)}</text>
    ${densityShown ? `${densityStar(SIDE_MARGIN, layout.densityLegendY - 22, 24)}<text x="${SIDE_MARGIN + 34}" y="${layout.densityLegendY}" font-family="${FONT_FAMILY_TEXT}" font-size="24" fill="${MUTED}">макс. ккал/г</text>` : ''}
    ${input.badgeRendered ? `<text x="${SIDE_MARGIN}" y="${layout.brandY}" font-family="${FONT_FAMILY_DISPLAY}" font-size="25" font-weight="700" letter-spacing="3" fill="${ACCENT}">ТАРЕЛКА</text>` : ''}
  </svg>`;
}

export interface RenderCardImageDeps {
  /** Внедряется тестами: `fetch` реальной presigned-ссылки — сеть, но локальная (MinIO той же сети compose). */
  readonly fetchImpl?: typeof fetch;
}

/**
 * Матовое стекло под бейджем: участок УЖЕ готового фото вырезается, размывается и кладётся
 * обратно через маску со скруглением. В SVG это невозможно (`backdrop-filter` librsvg не
 * поддерживает), а без размытия пилюля выглядит наклейкой, а не стеклом.
 */
async function frostedPillLayers(
  sharpModule: typeof import('sharp').default,
  photo: Buffer,
  rect: Rect,
): Promise<{ readonly input: Buffer; readonly top: number; readonly left: number }[]> {
  const region = {
    left: Math.max(0, rect.x - 2),
    top: Math.max(0, rect.y - 2),
    width: Math.min(CARD_WIDTH, rect.width + 4),
    height: Math.min(CARD_HEIGHT, rect.height + 4),
  };
  const mask = Buffer.from(
    `<svg width="${region.width}" height="${region.height}" xmlns="http://www.w3.org/2000/svg">
       <rect x="2" y="2" width="${rect.width}" height="${rect.height}" rx="${rect.height / 2}" fill="#fff" />
     </svg>`,
  );
  // Яркость УМЕНЬШАЕТСЯ, а не увеличивается. Единственный формальный порог, найденный
  // исследованием, — контраст WCAG AA: 3:1 для крупного текста. Замер на живой карточке:
  // светлое фото (белая тарелка) под пилюлей давало 1,5:1 на самых ярких пикселях — текст
  // бейджа на таком фото нечитаем. Полупрозрачной заливки для гарантии мало: чтобы закрыть
  // белое фото только ею, нужна непрозрачность ≈0,76, и стекло превращается обратно в плашку.
  // Поэтому затемняется САМ размытый слой, а заливка остаётся лёгкой — стекло сохраняется,
  // а нижняя граница контраста перестаёт зависеть от того, что на фото.
  const frosted = await sharpModule(photo)
    .extract(region)
    .blur(18)
    .modulate({ saturation: 1.25, brightness: 0.5 })
    .composite([{ input: mask, blend: 'dest-in' }])
    .png()
    .toBuffer();
  return [{ input: frosted, top: region.top, left: region.left }];
}

async function frostedEditorialLayers(sharpModule: typeof import('sharp').default, photo: Buffer, rect: Rect): Promise<{ readonly input: Buffer; readonly top: number; readonly left: number }> {
  const mask = Buffer.from(`<svg width="${rect.width}" height="${rect.height}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" rx="30" fill="white"/></svg>`);
  const input = await sharpModule(photo).extract({ left: rect.x, top: rect.y, width: rect.width, height: rect.height }).blur(18).modulate({ brightness: 0.42 }).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  return { input, top: rect.y, left: rect.x };
}

export async function renderCardImage(input: ShareCardRenderInput, deps: RenderCardImageDeps = {}): Promise<Buffer> {
  const sharpModule = (await import('sharp')).default;
  const doFetch = deps.fetchImpl ?? fetch;

  const photoResponse = await doFetch(input.photoUrl);
  if (!photoResponse.ok) throw new Error(`фото недоступно для рендера карточки: ${photoResponse.status}`);
  const photoBuffer = Buffer.from(await photoResponse.arrayBuffer());

  const geometry = computeCardGeometry(input.items.length);
  const editorial = computeEditorialGeometry(input.items.length);
  const svg = buildEditorialSvgOverlay(input);

  const fittedTitle = fitTextToWidth(input.dishName, AVAILABLE_TEXT_WIDTH_PX, DISH_NAME_START_FONT_PX, DISH_NAME_MIN_FONT_PX, labelWidthFactor(input.dishName, CHAR_WIDTH_FACTOR_DISPLAY, 0.65));
  const photoLayout = computePhotoLayout(input.items.length, fittedTitle.fontSizePx);
  // Кадрируем для открытой фотозоны, а не для всего вертикального холста. Нижний
  // слой — тот же снимок, размытый под текстом; содержимое еды не дорисовывается.
  const background = await sharpModule(photoBuffer)
    .resize(CARD_WIDTH, CARD_HEIGHT, { fit: 'cover', position: 'attention' })
    .blur(18)
    .png()
    .toBuffer();
  const fadeMask = Buffer.from(`<svg width="${CARD_WIDTH}" height="${photoLayout.photoHeight}" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="fade" gradientUnits="userSpaceOnUse" x1="0" y1="${photoLayout.fadeStart}" x2="0" y2="${photoLayout.photoHeight}">
      <stop offset="0" stop-color="white" stop-opacity="1"/><stop offset="1" stop-color="white" stop-opacity="0"/>
    </linearGradient></defs><rect width="100%" height="100%" fill="url(#fade)"/></svg>`);
  const foreground = await sharpModule(photoBuffer)
    .resize(CARD_WIDTH, photoLayout.photoHeight, { fit: 'cover', position: 'attention' })
    .ensureAlpha()
    .composite([{ input: fadeMask, blend: 'dest-in' }])
    .png()
    .toBuffer();
  const photoFull = await sharpModule(background)
    .composite([{ input: foreground, left: 0, top: 0 }])
    .png()
    .toBuffer();

  const brandGlass = input.badgeRendered ? await frostedPillLayers(sharpModule, photoFull, geometry.badgeRect) : [];
  const panelGlass = await Promise.all([editorial.calorieRect, ...editorial.macroRects, ...editorial.ingredientRects.slice(0, input.items.length)].map((rect) => frostedEditorialLayers(sharpModule, photoFull, rect)));
  const glass = [...brandGlass, ...panelGlass];

  return sharpModule(photoFull)
    .composite([...glass, { input: Buffer.from(svg), top: 0, left: 0 }])
    .jpeg({ quality: 90, chromaSubsampling: '4:4:4' })
    .toBuffer();
}
