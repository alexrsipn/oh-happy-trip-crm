// Dar de baja un teléfono perdido o a una persona, desde la terminal de Alex (tarea 10).
//
//   npm run revoke -w @oht/api -- --env production --email persona@dominio --list
//   npm run revoke -w @oht/api -- --env production --email persona@dominio --passkey <id>
//
// --list solo muestra sus llaves (para elegir cuál borrar) y no escribe nada.
// Sin --list cierra todas sus sesiones y, si se pide, además:
//   --passkey <id> (se puede repetir) o --all-passkeys   borra esas llaves
//   --codes                                             borra invitaciones y códigos sin usar
//   --disable                                           la desactiva por completo
// Con --env local, --persist-to <carpeta> usa otra base local en lugar de la de `npm run dev`.
// Escribe con `wrangler d1 execute --env <ambiente> --remote` (o `--local`). La salida lleva
// ids y conteos, nunca nombres ni correos.

import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import {
  listStatements,
  revokeStatements,
  summary,
  validateRevoke,
  type Statement,
} from './revoke-sql.ts';
import { WRANGLER } from './wrangler-cli.ts';

const ENVIRONMENTS = ['local', 'staging', 'production'] as const;
type Environment = (typeof ENVIRONMENTS)[number];

const { values } = parseArgs({
  options: {
    env: { type: 'string' },
    email: { type: 'string' },
    list: { type: 'boolean', default: false },
    passkey: { type: 'string', multiple: true, default: [] },
    'all-passkeys': { type: 'boolean', default: false },
    codes: { type: 'boolean', default: false },
    disable: { type: 'boolean', default: false },
    'persist-to': { type: 'string' },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const input = {
  email: values.email ?? '',
  passkeys: values.passkey,
  allPasskeys: values['all-passkeys'],
  codes: values.codes,
  disable: values.disable,
};
const errors = validateRevoke(input);
if (!ENVIRONMENTS.includes(values.env as Environment))
  errors.unshift('--env: local, staging o production');
if (values['persist-to'] !== undefined && values.env !== 'local')
  errors.push('--persist-to: solo con --env local');
if (errors.length > 0) fail(`Faltan datos o no son válidos:\n  ${errors.join('\n  ')}`);

const env = values.env as Environment;
const persist = values['persist-to'];
const target =
  env === 'local'
    ? ['--local', ...(persist ? ['--persist-to', persist] : [])]
    : ['--env', env, '--remote'];

interface Result {
  results: unknown[];
}

function run(statements: Statement[]): Result[] {
  try {
    const output = execFileSync(
      'npx',
      [
        ...WRANGLER,
        'd1',
        'execute',
        'DB',
        ...target,
        '--json',
        '--command',
        statements.map((s) => s.sql).join('\n'),
      ],
      {
        cwd: new URL('..', import.meta.url),
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'inherit'],
        env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_SEND_METRICS: 'false' },
      },
    );
    return JSON.parse(output) as Result[];
  } catch {
    fail('wrangler no pudo completar la operación. Cada paso se puede repetir: vuelve a correrla.');
  }
}

interface Summary {
  id: string;
  disabled: number;
  passkeys: number;
  sessions: number;
  codes: number;
  /** Dispositivos con avisos de cliente nuevo; se borran con sus sesiones. */
  push: number;
}

function describe(s: Summary): string {
  return `${s.id} (${env}): ${String(s.passkeys)} llaves, ${String(s.sessions)} sesiones abiertas, ${String(s.codes)} códigos sin usar, ${String(s.push)} con avisos${s.disabled ? ', desactivada' : ''}`;
}

interface KeyRow {
  credential_id: string;
  created_at: string;
  last_used_at: string | null;
}

if (values.list) {
  const [keys, totals] = run(listStatements(input.email));
  const user = totals?.results[0] as Summary | undefined;
  if (!user) fail('No hay ninguna persona con ese correo.');
  console.log(describe(user));
  for (const key of (keys?.results ?? []) as KeyRow[])
    console.log(
      `  llave ${key.credential_id}  creada ${key.created_at}  último uso ${key.last_used_at ?? 'nunca'}`,
    );
  process.exit(0);
}

// Lo que tiene antes: wrangler --json no dice cuántas filas cambió cada sentencia.
const before = run([summary(input.email)])[0]?.results[0] as Summary | undefined;
if (!before) fail('No hay ninguna persona con ese correo; no se cambió nada.');
console.log(`Antes: ${describe(before)}`);

if (env === 'production') {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(
    'Vas a cerrar sesiones o borrar llaves en producción. Escribe "production" para seguir: ',
  );
  rl.close();
  if (answer.trim() !== 'production') fail('Cancelado; no se cambió nada.');
}

const after = run(revokeStatements(input)).at(-1)?.results[0] as Summary | undefined;
if (!after) fail('No se pudo leer el resultado. Revisa con --list antes de repetir.');
console.log(`Ahora: ${describe(after)}`);
const removed = before.passkeys - after.passkeys;
if (!input.allPasskeys && removed < input.passkeys.length)
  console.warn('Aviso: alguna llave no era de esta persona o ya no existía. Revisa con --list.');
