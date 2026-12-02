import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { CARD_HEIGHT, CARD_WIDTH, computeCardGeometry, computePhotoLayout, renderCardImage } from '../../apps/api/src/share/render-card-image.js';

const input = {
  dishName: 'Сыр, хлебец и сало',
  items: [{ label: 'сыр', massG: 50, kcal: 204 }, { label: 'сало', massG: 25, kcal: 203 }, { label: 'хлебец', massG: 20, kcal: 73 }],
  kcal: 480 as never, proteinG: 14 as never, fatG: 39.5 as never, carbG: 17.6 as never,
  sourceLabel: 'USDA FDC · 95 г · 3 позиции', badgeRendered: false, photoUrl: 'https://example.invalid/photo',
};

it('шильдик находится в верхнем левом углу с одинаковыми отступами 64 px', () => {
  const { badgeRect } = computeCardGeometry();
  expect(badgeRect.x).toBe(64);
  expect(badgeRect.y).toBe(64);
});

describe('показ блюда над текстом', () => {
  it('сохраняет обе боковые части блюда, которые full-height cover обрезал бы', async () => {
    // Два края условного блюда на портретном снимке. Одно окно 1080×1920 физически
    // не сохранит оба маркера целиком: их размах 1280 px. Требуем >30 000
    // зелёных пикселей с каждого края (целиком при масштабе 0.75 — около 35 400).
    const photo = await sharp(Buffer.from(`<svg width="1440" height="1920" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="white"/>
      <rect x="80" y="600" width="180" height="350" fill="#159736"/>
      <rect x="1180" y="600" width="180" height="350" fill="#159736"/>
      <circle cx="720" cy="850" r="200" fill="#bb3322"/></svg>`)).png().toBuffer();
    const card = await renderCardImage(input, { fetchImpl: async () => new Response(new Uint8Array(photo)) });
    for (const left of [0, CARD_WIDTH - 220]) {
      const { data, info } = await sharp(card).extract({ left, top: 180, width: 220, height: 720 }).raw().toBuffer({ resolveWithObject: true });
      let green = 0;
      for (let i = 0; i < data.length; i += info.channels) {
        if (data[i + 1]! > 100 && data[i + 1]! > data[i]! * 1.7 && data[i + 1]! > data[i + 2]! * 1.7) green++;
      }
      expect(green, `видимый край блюда x=${left}`).toBeGreaterThan(30_000);
    }
  });

  it.each([[1600, 900, 1], [900, 1600, 1], [1000, 1000, 1], [1600, 900, 5], [900, 1600, 5], [1000, 1000, 5]])('снимок %i×%i, %i позиций: холст и переход без пустых пикселей', async (width, height, count) => {
    const photo = await sharp({ create: { width, height, channels: 3, background: '#8f4e32' } }).png().toBuffer();
    const items = Array.from({ length: count }, (_, n) => input.items[n % input.items.length]!);
    const card = await renderCardImage({ ...input, items }, { fetchImpl: async () => new Response(new Uint8Array(photo)) });
    const metadata = await sharp(card).metadata();
    expect([metadata.width, metadata.height]).toEqual([CARD_WIDTH, CARD_HEIGHT]);
    // На стыке слоёв должна оставаться фотография, а не белый/прозрачный зазор.
    const y = computePhotoLayout(count).photoHeight;
    const { data, info } = await sharp(card).extract({ left: 0, top: y - 2, width: 24, height: 4 }).raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += info.channels) {
      expect(data[i]).toBeGreaterThan(10);
      expect(data[i]).toBeLessThan(150);
    }
  });
});
