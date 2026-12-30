// La compilación que se publica cumple su propia CSP (tarea 10).
//
//   npm run build && npm run test:csp -w @oht/web
//
// Cloudflare toma los encabezados de las páginas de dist/web/browser/_headers (copia de
// public/_headers). La CSP exige `script-src 'self'`: un <script> en línea, como el que agrega
// Angular al incrustar el CSS crítico (`inlineCritical`), quedaría bloqueado y la página sin estilos.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const PUBLISHED = join(import.meta.dirname, '..', 'dist/web/browser');

function read(name: string): string {
  const file = join(PUBLISHED, name);
  assert.ok(existsSync(file), `Falta dist/web/browser/${name}: corre npm run build`);
  return readFileSync(file, 'utf8');
}

/** Encabezados de la regla `/*`. */
function headersForAll(text: string): Map<string, string> {
  const headers = new Map<string, string>();
  let inRule = false;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    if (!/^\s/.test(line)) {
      inRule = line.trim() === '/*';
      continue;
    }
    if (!inRule) continue;
    const at = line.indexOf(':');
    headers.set(line.slice(0, at).trim().toLowerCase(), line.slice(at + 1).trim());
  }
  return headers;
}

test('_headers da a todas las páginas la CSP y los demás encabezados', () => {
  const headers = headersForAll(read('_headers'));
  const csp = headers.get('content-security-policy') ?? '';
  for (const directive of [
    "default-src 'self'",
    "script-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
  ]) {
    assert.ok(
      csp
        .split(';')
        .map((d) => d.trim())
        .includes(directive),
      directive,
    );
  }
  assert.equal(headers.get('x-content-type-options'), 'nosniff');
  assert.equal(headers.get('x-frame-options'), 'DENY');
  // Sin Referer, la búsqueda de la dirección (?buscar=) no viaja en cada llamada a la API.
  assert.equal(headers.get('referrer-policy'), 'no-referrer');
  // El mismo valor que pone secureHeaders de Hono en /api/* (hallazgo N2).
  assert.equal(headers.get('strict-transport-security'), 'max-age=15552000; includeSubDomains');
});

test('index.html no trae scripts en línea, manejadores ni recursos de otro origen', () => {
  const html = read('index.html');
  const scripts = [...html.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1] ?? '');
  assert.ok(scripts.length > 0);
  for (const attributes of scripts) assert.match(attributes, /\bsrc="[^"]+"/, 'script en línea');
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, 'manejador en línea');
  assert.doesNotMatch(html, /\b(?:src|href)="(?:https?:)?\/\//, 'recurso de otro origen');
});
