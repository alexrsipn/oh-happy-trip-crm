// Importa la hoja de Andy (tarea 7), desde la terminal de Alex.
//
//   npm run import:sheet -w @oht/api -- --env local            # modo de prueba: no escribe
//   npm run import:sheet -w @oht/api -- --env local --apply    # escribe
//
// Con --env local, --persist-to <carpeta> usa otra base local en lugar de la de `npm run dev`.
//
// Lee los CSV de `private/` (o --tally y --seguimiento), los une por Submission ID y muestra
// totales. Con --apply escribe con `wrangler d1 execute` y comprueba que los totales por
// estado de la base coincidan con la hoja. Repetible: la segunda corrida no crea leads.
// La salida solo lleva totales e ids: nunca nombres, teléfonos ni correos.
// En modo app se niega a correr, también en modo de prueba: Andy ya trabaja en la app y la hoja
// pisaría su trabajo. Además, cada sentencia lleva la condición del modo (src/mode/guard-sql.ts).

import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { readTable } from '../src/import/csv.ts';
import {
  buildImportSql,
  formatErrors,
  formatSummary,
  joinSheets,
  summarize,
  type ExistingLead,
} from '../src/import/sheet.ts';
import { WRANGLER } from './wrangler-cli.ts';

const ENVIRONMENTS = ['local', 'staging', 'production'] as const;
type Environment = (typeof ENVIRONMENTS)[number];
const REPO = new URL('../../../', import.meta.url);
const API_DIR = new URL('..', import.meta.url);

const { values } = parseArgs({
  options: {
    env: { type: 'string' },
    apply: { type: 'boolean', default: false },
    'persist-to': { type: 'string' },
    tally: {
      type: 'string',
      default: fileURLToPath(
        new URL('private/OhHappyTrip_Gestion_Comercial_v2 - Tally(ReadOnly).csv', REPO),
      ),
    },
    seguimiento: {
      type: 'string',
      default: fileURLToPath(
        new URL('private/OhHappyTrip_Gestion_Comercial_v2 - Seguimiento.csv', REPO),
      ),
    },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

if (!ENVIRONMENTS.includes(values.env as Environment)) {
  fail('--env: local, staging o production');
}
const env = values.env as Environment;
const persist = values['persist-to'];
if (persist !== undefined && env !== 'local') fail('--persist-to: solo con --env local');
const target =
  env === 'local'
    ? ['--local', ...(persist ? ['--persist-to', persist] : [])]
    : ['--env', env, '--remote'];

function wrangler(args: string[]): string {
  return execFileSync('npx', [...WRANGLER, 'd1', 'execute', 'DB', ...target, ...args], {
    cwd: API_DIR,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_SEND_METRICS: 'false' },
  });
}

/** Solo lectura: la primera tabla de resultados de una consulta. */
function query<T>(sql: string): T[] {
  const output = JSON.parse(wrangler(['--json', '--command', sql])) as { results: T[] }[];
  return output[0]?.results ?? [];
}

const quoteList = (ids: string[]) => ids.map((id) => `'${id.replaceAll("'", "''")}'`).join(', ');

function read(path: string) {
  try {
    return readTable(readFileSync(path, 'utf8'));
  } catch (error) {
    fail(`No se pudo leer ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** El modo de la base; sin el ajuste, null. */
function workMode(): string | null {
  return (
    query<{ work_mode: string }>("SELECT work_mode FROM app_settings WHERE id = 'settings'")[0]
      ?.work_mode ?? null
  );
}

const mode = workMode();
if (mode !== 'hoja') {
  fail(
    mode === 'app'
      ? `${env} está en modo app: la importación pisaría el trabajo de Andy. No se escribió nada.`
      : `${env} no tiene el ajuste de modo (¿falta la migración 0002?). No se escribió nada.`,
  );
}

const tally = read(values.tally);
const seguimiento = read(values.seguimiento);
const destinations = query<{ id: string; form_text: string }>(
  'SELECT id, form_text FROM destinations',
).map((d) => ({ id: d.id, formText: d.form_text }));

const { rows, errors } = joinSheets(tally, seguimiento, destinations);
if (errors.length > 0) {
  fail(`La hoja tiene problemas; no se escribió nada:\n${formatErrors(errors)}`);
}
if (rows.length === 0) fail('La hoja no tiene filas.');

const leadIds = rows.map((r) => r.leadId);
const existing = new Map(
  query<ExistingLead & { id: string }>(
    `SELECT id, status, notes, priority FROM leads WHERE id IN (${quoteList(leadIds)})`,
  ).map(({ id, ...lead }) => [id, lead]),
);
const summary = summarize(rows, existing);
console.log(`Base: ${env}\n${formatSummary(summary)}`);

if (!values.apply) {
  console.log('\nModo de prueba: no se escribió nada. Agrega --apply para escribir.');
  process.exit(0);
}

if (env === 'production') {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(
    '\nVas a escribir datos reales en producción. Escribe "production" para seguir: ',
  );
  rl.close();
  if (answer.trim() !== 'production') fail('Cancelado; no se escribió nada.');
}

// El SQL lleva datos reales: archivo temporal privado que se borra pase lo que pase.
const dir = mkdtempSync(join(tmpdir(), 'oht-import-'));
const file = join(dir, 'import.sql');
try {
  writeFileSync(file, buildImportSql(rows, new Date().toISOString()).join('\n'), { mode: 0o600 });
  chmodSync(file, 0o600);
  wrangler(['--yes', '--file', file]);
} catch {
  fail('wrangler no pudo aplicar la importación. Corrígelo y vuelve a correrla: es repetible.');
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// Comprobación: por estado, la base tiene lo mismo que la hoja.
const inDb = Object.fromEntries(
  query<{ status: string; n: number }>(
    `SELECT status, count(*) AS n FROM leads WHERE id IN (${quoteList(leadIds)}) GROUP BY status`,
  ).map((r) => [r.status, r.n]),
);
const statuses = new Set([...Object.keys(inDb), ...Object.keys(summary.byStatus)]);
const mismatches = [...statuses].filter((s) => inDb[s] !== summary.byStatus[s]);
if (mismatches.length > 0) {
  // Si el modo cambió mientras corría, las sentencias no escribieron nada.
  if (workMode() !== 'hoja') console.error(`${env} ya no está en modo hoja.`);
  fail(
    `Los totales no coinciden: ${mismatches.map((s) => `${s} hoja=${String(summary.byStatus[s] ?? 0)} base=${String(inDb[s] ?? 0)}`).join(', ')}`,
  );
}
console.log(
  `\nListo. Totales por estado en la base iguales a la hoja: ${Object.entries(inDb)
    .map(([s, n]) => `${s} ${String(n)}`)
    .join(', ')}`,
);
