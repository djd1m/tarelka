/* Compile the dark PWA mockup into opaque home screen assets. Run the worker generator afterwards. */
import { readFile } from 'node:fs/promises';
import { URL, fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = new URL('../../', import.meta.url);
const art = await readFile(new URL('docs/mockups/pwa-2026-12-09/assets/icon-dark.svg', root));
for (const [file, size] of [['icon-192', 192], ['icon-512', 512], ['apple-touch-icon', 180]]) {
  const path = new URL('apps/web/public/icons/' + file + '.png', root);
  await sharp(art).resize(size, size).flatten({ background: '#17121f' }).png().toFile(fileURLToPath(path));
}
