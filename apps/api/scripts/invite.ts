// Invitación de un uso, desde la terminal de Alex. No hay registro público (tarea 6).
//
//   npm run invite -w @oht/api -- --env staging --name "Nombre" --email persona@dominio --role owner
//
// Crea al usuario si no existe y una invitación que vence en 72 horas. Si el correo ya existe,
// sirve para registrar otro dispositivo de esa persona. Escribe con
// `wrangler d1 execute --env <ambiente> --remote` (o `--local`) e imprime el enlace.
// El código solo aparece aquí: la base guarda su hash y el enlace lo lleva después del `#`.

import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { buildInvite, INVITE_HOURS, validateInvite, type Role } from './invite-sql.ts';
import { WRANGLER } from './wrangler-cli.ts';

const ENVIRONMENTS = ['local', 'staging', 'production'] as const;
type Environment = (typeof ENVIRONMENTS)[number];

const { values } = parseArgs({
  options: {
    env: { type: 'string' },
    name: { type: 'string' },
    email: { type: 'string' },
    role: { type: 'string' },
    url: { type: 'string' },
  },
});

const errors = validateInvite(values);
if (!ENVIRONMENTS.includes(values.env as Environment))
  errors.unshift('--env: local, staging o production');
if (values.url !== undefined && !/^https?:\/\/[^/]+$/.test(values.url))
  errors.push('--url: origen de la app, sin ruta (https://…)');
if (errors.length > 0) {
  console.error(`Faltan datos o no son válidos:\n  ${errors.join('\n  ')}`);
  process.exit(1);
}

const env = values.env as Environment;
const role = values.role as Role;
const invite = await buildInvite({ name: values.name ?? '', email: values.email ?? '', role });
const target = env === 'local' ? ['--local'] : ['--env', env, '--remote'];

let output: string;
try {
  output = execFileSync(
    'npx',
    [...WRANGLER, 'd1', 'execute', 'DB', ...target, '--json', '--command', invite.sql],
    { cwd: new URL('..', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  );
} catch {
  console.error('wrangler no pudo escribir la invitación; no se creó nada nuevo.');
  process.exit(1);
}

interface Check {
  id: string;
  role: string;
  disabled: number;
  invites: number;
}
const results = JSON.parse(output) as { results: Check[] }[];
const check = results.at(-1)?.results[0];
if (check?.disabled) {
  console.error('Ese usuario está desactivado; no se creó la invitación.');
  process.exit(1);
}
if (check?.invites !== 1) {
  console.error('No se pudo confirmar la invitación. Revisa la base antes de reintentar.');
  process.exit(1);
}
if (check.role !== role) {
  console.warn(`Aviso: el usuario ya existía con rol ${check.role}; el rol no se cambió.`);
}

const origin = values.url ?? (env === 'local' ? 'http://localhost:4200' : '<dirección de la app>');
console.log(`Invitación para ${check.id} (${env}), vence en ${String(INVITE_HOURS)} horas, un solo uso:

  ${origin}/invitacion#${invite.code}

Código, por si se escribe a mano: ${invite.code}
Compártelo por un canal privado; no queda guardado en ningún otro lugar.`);
