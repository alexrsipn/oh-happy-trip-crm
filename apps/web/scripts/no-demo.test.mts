// El modo demo no entra en la compilación que se publica.
//
//   npm run build && npm run test:no-demo -w @oht/web
//
// Revisa dist/web/browser, la carpeta que Wrangler sube (apps/api/wrangler.jsonc,
// assets.directory), tal como la dejó `npm run build`: la misma para staging y producción.
// Como control, compila el demo en dist/demo y confirma que ahí sí aparecen las marcas; si
// no, la búsqueda no estaría probando nada.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const WEB = join(import.meta.dirname, '..');
const PUBLISHED = join(WEB, 'dist/web/browser');
const DEMO = join(WEB, 'dist/demo/browser');

/** Lo que solo trae el demo: su marca, el usuario inventado y los ids y nombres del generador. */
const MARKS = ['OHT_DEMO_BUILD', 'Andy Demo', 'fake_', 'Nota inventada para la prueba'];

function files(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && /\.(js|mjs|html|css|json|txt)$/.test(f.name))
    .map((f) => join(f.parentPath, f.name));
}

function marksIn(dir: string): string[] {
  const found = new Set<string>();
  for (const file of files(dir)) {
    const text = readFileSync(file, 'utf8');
    for (const mark of MARKS) if (text.includes(mark)) found.add(mark);
  }
  return [...found];
}

test('la compilación que se publica no trae el modo demo', () => {
  assert.ok(
    existsSync(join(PUBLISHED, 'index.html')),
    'Falta dist/web/browser: corre npm run build',
  );
  assert.ok(files(PUBLISHED).length > 1);
  assert.deepEqual(marksIn(PUBLISHED), []);
});

test('la compilación del demo sí las trae (control de la prueba anterior)', () => {
  execFileSync('npx', ['ng', 'build', '--configuration', 'demo'], { cwd: WEB, stdio: 'inherit' });
  assert.deepEqual(marksIn(DEMO).sort(), [...MARKS].sort());
});
