// Íconos de la app (docs/fase-2.md, tarea 2) a partir de una sola fuente: icons/icon.svg.
//
//   npm run icons -w @oht/web
//   SHOTS_BROWSER=chrome npm run icons -w @oht/web    otro navegador (msedge por omisión)
//
// Dibuja el SVG con el Edge o Chrome instalado y escribe public/icons/. Los PNG se versionan:
// para cambiar el diseño, reemplaza icons/icon.svg y vuelve a correrlo. No corre en CI.

import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const WEB = join(import.meta.dirname, '..');
const SOURCE = join(WEB, 'icons/icon.svg');
const OUT = join(WEB, 'public/icons');

/** El fondo del SVG llena el cuadro y el dibujo cabe en el 80 % central: sirve también como maskable. */
const SIZES = [
  { file: 'favicon-32.png', size: 32 },
  { file: 'apple-touch-icon.png', size: 180 },
  { file: 'icon-192.png', size: 192 },
  { file: 'icon-512.png', size: 512 },
  { file: 'icon-maskable-512.png', size: 512 },
] as const;

mkdirSync(OUT, { recursive: true });
copyFileSync(SOURCE, join(OUT, 'favicon.svg'));
const svg = readFileSync(SOURCE, 'utf8');

const browser = await chromium.launch({ channel: process.env['SHOTS_BROWSER'] ?? 'msedge' });
try {
  for (const { file, size } of SIZES) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(
      `<style>html,body{margin:0}svg{display:block;width:${String(size)}px;height:${String(size)}px}</style>${svg}`,
    );
    await page.screenshot({ path: join(OUT, file), omitBackground: false });
    await page.close();
    console.log(`public/icons/${file}`);
  }
} finally {
  await browser.close();
}
