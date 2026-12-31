// Ver o cambiar el modo de trabajo de un ambiente (fase 2, tarea 1), desde la terminal de Alex.
//
//   npm run mode -w @oht/api -- --env staging              # muestra el modo; no escribe
//   npm run mode -w @oht/api -- --env staging --set app    # lo cambia
//
// `hoja`: la hoja es la oficial y la API rechaza lo que edita clientes. `app`: Andy trabaja en
// la app y la importación queda bloqueada. Cambiarlo no requiere publicar. En producción pide
// escribir `production`. Con --env local, --persist-to <carpeta> usa otra base local en lugar
// de la de `npm run dev`.

import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { isMode, MODE_NOTES, MODES, READ_MODE_SQL, setModeSql } from './mode-sql.ts';
import { WRANGLER } from './wrangler-cli.ts';

const ENVIRONMENTS = ['local', 'staging', 'production'] as const;
type Environment = (typeof ENVIRONMENTS)[number];

const { values } = parseArgs({
  options: {
    env: { type: 'string' },
    set: { type: 'string' },
    'persist-to': { type: 'string' },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const errors: string[] = [];
if (!ENVIRONMENTS.includes(values.env as Environment))
  errors.push('--env: local, staging o production');
if (values.set !== undefined && !isMode(values.set)) errors.push(`--set: ${MODES.join(' o ')}`);
if (values['persist-to'] !== undefined && values.env !== 'local')
  errors.push('--persist-to: solo con --env local');
if (errors.length > 0) fail(`Faltan datos o no son válidos:\n  ${errors.join('\n  ')}`);

const env = values.env as Environment;
const persist = values['persist-to'];
const target =
  env === 'local'
    ? ['--local', ...(persist ? ['--persist-to', persist] : [])]
    : ['--env', env, '--remote'];

interface Row {
  work_mode: string;
  work_mode_changed_at: string;
}

/** La fila de ajustes que devuelve la última sentencia. */
function run(sql: string): Row | undefined {
  try {
    const output = execFileSync(
      'npx',
      [...WRANGLER, 'd1', 'execute', 'DB', ...target, '--json', '--command', sql],
      {
        cwd: new URL('..', import.meta.url),
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'inherit'],
        env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_SEND_METRICS: 'false' },
      },
    );
    const results = JSON.parse(output) as { results: Row[] }[];
    return results.at(-1)?.results[0];
  } catch {
    fail('wrangler no pudo completar la operación. Se puede repetir: vuelve a correrla.');
  }
}

const describe = (row: Row) => `${env}: modo ${row.work_mode} desde ${row.work_mode_changed_at}`;

// Lo que tiene antes: wrangler --json no dice cuántas filas cambió.
const before = run(READ_MODE_SQL);
if (!before) fail(`${env} no tiene el ajuste de modo. ¿Falta aplicar la migración 0002?`);
console.log(describe(before));

const next = values.set;
if (next === undefined || !isMode(next)) process.exit(0);
if (before.work_mode === next) {
  console.log('Ya estaba en ese modo; no se cambió nada.');
  process.exit(0);
}

if (env === 'production') {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(
    `Vas a pasar producción a modo ${next}. Escribe "production" para seguir: `,
  );
  rl.close();
  if (answer.trim() !== 'production') fail('Cancelado; no se cambió nada.');
}

const after = run(setModeSql(next, new Date().toISOString()));
if (after?.work_mode !== next)
  fail('No se pudo confirmar el cambio. Revisa el modo antes de repetir.');
console.log(`Ahora: ${describe(after)}\n${MODE_NOTES[next]}`);
