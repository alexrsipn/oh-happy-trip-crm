// La compilación que se publica se puede instalar y su service worker solo guarda la app
// (docs/fase-2.md, tarea 2). Corre dentro de `test:csp`, en CI y en los flujos de publicación.
//
//   npm run build && npm run test:csp -w @oht/web

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const PUBLISHED = join(import.meta.dirname, '..', 'dist/web/browser');

function read(name: string): Buffer {
  const file = join(PUBLISHED, name);
  assert.ok(existsSync(file), `Falta dist/web/browser/${name}: corre npm run build`);
  return readFileSync(file);
}

/** Ancho y alto del encabezado IHDR de un PNG. */
function pngSize(name: string): [number, number] {
  const png = read(name);
  assert.equal(png.toString('latin1', 1, 4), 'PNG', `${name} no es PNG`);
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
}

interface Manifest {
  name?: string;
  short_name?: string;
  start_url?: string;
  scope?: string;
  display?: string;
  icons?: { src: string; sizes: string; purpose?: string }[];
}

test('el manifiesto abre la app sin barra del navegador, con sus íconos', () => {
  const manifest = JSON.parse(read('manifest.webmanifest').toString('utf8')) as Manifest;
  assert.equal(manifest.name, 'Oh Happy Trip');
  assert.ok(manifest.short_name);
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  const icons = manifest.icons ?? [];
  for (const size of ['192x192', '512x512']) {
    assert.ok(
      icons.some((i) => i.sizes === size && (i.purpose ?? 'any') === 'any'),
      size,
    );
  }
  assert.ok(
    icons.some((i) => i.purpose === 'maskable'),
    'maskable',
  );
  for (const icon of icons) {
    assert.equal(pngSize(icon.src.replace(/^\//, '')).join('x'), icon.sizes, icon.src);
  }
  assert.deepEqual(pngSize('icons/apple-touch-icon.png'), [180, 180]);
});

test('index.html enlaza el manifiesto y el ícono del iPhone', () => {
  const html = read('index.html').toString('utf8');
  assert.match(html, /<link rel="manifest" href="manifest\.webmanifest"/);
  assert.match(html, /<link rel="apple-touch-icon" href="icons\/apple-touch-icon\.png"/);
  assert.doesNotMatch(html, /favicon\.ico/, 'el favicon de Angular');
});

interface NgswManifest {
  dataGroups?: unknown[];
  assetGroups?: { urls: string[]; patterns: string[] }[];
  hashTable?: Record<string, string>;
  navigationUrls?: { positive: boolean; regex: string }[];
}

test('el service worker nunca guarda /api/', () => {
  read('ngsw-worker.js');
  const ngsw = JSON.parse(read('ngsw.json').toString('utf8')) as NgswManifest;
  // Sin dataGroups, ninguna respuesta de la API entra a la caché.
  assert.deepEqual(ngsw.dataGroups ?? [], []);
  const cached = [
    ...Object.keys(ngsw.hashTable ?? {}),
    ...(ngsw.assetGroups ?? []).flatMap((g) => [...g.urls, ...g.patterns]),
  ];
  assert.ok(cached.length > 0);
  for (const url of cached) assert.doesNotMatch(url, /api/, url);
  // Una navegación a /api/ no recibe index.html.
  const navigation = ngsw.navigationUrls ?? [];
  assert.ok(navigation.some((n) => !n.positive && new RegExp(n.regex).test('/api/leads')));
  assert.ok(navigation.some((n) => n.positive && new RegExp(n.regex).test('/clientes/x')));
});
