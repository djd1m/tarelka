import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import type { ShareCardRenderInput } from '@n4/shared';
import { buildEditorialSvgOverlay, CARD_HEIGHT, CARD_WIDTH, computeCardGeometry, computeEditorialGeometry, computePhotoLayout, renderCardImage, type Rect } from '../../apps/api/src/share/render-card-image';

const input: ShareCardRenderInput = {
  dishName: 'Сыр, хлебец и сало',
  items: [
    { label: 'сыр', massG: 50, kcal: 204, kcalPerGram: 4.08, highestCalorieDensity: false },
    { label: 'сало', massG: 25, kcal: 203, kcalPerGram: 8.12, highestCalorieDensity: true },
    { label: 'хлебец', massG: 20, kcal: 73, kcalPerGram: 3.66, highestCalorieDensity: false },
  ],
  kcal: 480 as never, proteinG: 14 as never, fatG: 39.5 as never, carbG: 17.6 as never,
  sourceLabel: 'USDA FDC · 95 г · 3 позиции', badgeRendered: true, photoUrl: 'https://example.invalid/photo',
};
function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

describe('editorial native card geometry', () => {
  it.each([1, 2, 3, 4, 5])('%i ingredients fit within three columns and stay clear of stats/title/source', (count) => {
    const g = computeEditorialGeometry(count);
    expect(g.ingredientRects).toHaveLength(count);
    const rectangles = [g.calorieRect, ...g.macroRects, ...g.ingredientRects, g.titleRect];
    for (const rect of rectangles) {
      expect(rect.x).toBeGreaterThanOrEqual(64);
      expect(rect.x + rect.width).toBeLessThanOrEqual(CARD_WIDTH - 64);
      expect(rect.y).toBeGreaterThan(64 + computeCardGeometry().badgeRect.height);
      expect(rect.y + rect.height).toBeLessThan(g.sourceLabelY);
      for (const other of rectangles) if (other !== rect) expect(overlaps(rect, other)).toBe(false);
    }
    const rows = new Set(g.ingredientRects.map((rect) => rect.y));
    expect(rows.size).toBe(count <= 3 ? 1 : 2);
    for (const row of rows) expect(g.ingredientRects.filter((rect) => rect.y === row).length).toBeLessThanOrEqual(3);
    expect(g.brandY).toBeLessThan(CARD_HEIGHT - 250);
    expect(g.macroRects.map((rect) => rect.x)).toEqual([480, 480, 480]);
    expect(computePhotoLayout(count).photoHeight).toBeGreaterThan(1100);
  });

  it('keeps the approved brand pill at equal 64px offsets', () => {
    expect(computeCardGeometry().badgeRect).toMatchObject({ x: 64, y: 64, height: 88 });
  });
});

describe('honest density marker and editorial labels', () => {
  it('shows the source marker on salo, not on the largest portion-calorie value', () => {
    const svg = buildEditorialSvgOverlay(input);
    expect(svg).toContain('>480</text>');
    expect(svg).toContain('>204</text>');
    expect(svg).toContain('>203</text>');
    expect(svg).toContain('>73</text>');
    expect(svg).not.toContain('ккал/г');
    expect(svg).not.toContain('8,12');
    expect(svg).not.toContain('★');
    expect(svg.match(/d="M12 1\.8/g)).toHaveLength(1);
    const tile = computeEditorialGeometry(3).ingredientRects[1]!;
    expect(svg).toContain(`transform="translate(${tile.x + tile.width - 38} ${tile.y + 18}) scale(`);
    expect(svg).toContain('39,5 г');
    expect(svg).toContain('17,6 г');
  });

  it.each([undefined, null, NaN, Infinity, 0, -1])('omits a maximum claim for invalid/absent density %s', (kcalPerGram) => {
    const svg = buildEditorialSvgOverlay({ ...input, items: [{ label: 'сало', massG: 25, kcal: 203, highestCalorieDensity: true, kcalPerGram }] });
    expect(svg).not.toContain('макс. ккал/г');
    expect(svg).not.toContain('M12 1.8');
  });

  it('does not infer a maximum from portion numbers or invent metadata for a legacy card', () => {
    const svg = buildEditorialSvgOverlay({ ...input, badgeRendered: false, items: input.items.map(({ label, massG, kcal }) => ({ label, massG, kcal })) });
    expect(svg).not.toContain('ккал/г');
    expect(svg).not.toContain('>Тарелка</text>');
    expect(svg).not.toContain('>ТАРЕЛКА</text>');
  });

  it('escapes external ingredient labels rather than inserting SVG tags', () => {
    const svg = buildEditorialSvgOverlay({ ...input, items: [{ label: '<script>', massG: 25, kcal: 203 }] });
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
  });
});

it('five ingredient tiles keep broad-glyph labels inside their own raster areas', async () => {
  const black = await sharp({ create: { width: 1440, height: 1920, channels: 3, background: '#000000' } }).png().toBuffer();
  const items = Array.from({ length: 5 }, (_, index) => ({ label: 'Щ'.repeat(30), massG: 50, kcal: 9999, kcalPerGram: 8.12, highestCalorieDensity: index === 1 }));
  const card = await renderCardImage({ ...input, items }, { fetchImpl: async () => new Response(new Uint8Array(black)) });
  expect(await sharp(card).metadata()).toMatchObject({ width: 1080, height: 1920 });
  for (const rect of computeEditorialGeometry(5).ingredientRects) {
    const { data, info } = await sharp(card).extract({ left: rect.x, top: rect.y, width: rect.width, height: rect.height }).raw().toBuffer({ resolveWithObject: true });
    const brightXs: number[] = [];
    for (let y = 8; y < info.height - 8; y++) for (let x = 0; x < info.width; x++) {
      const offset = (y * info.width + x) * info.channels;
      if (data[offset]! > 170 && data[offset + 1]! > 85 && data[offset + 2]! > 50) brightXs.push(x);
    }
    expect(brightXs.length).toBeGreaterThan(100);
    expect(Math.min(...brightXs)).toBeGreaterThanOrEqual(12);
    expect(Math.max(...brightXs)).toBeLessThanOrEqual(rect.width - 12);
  }
});
