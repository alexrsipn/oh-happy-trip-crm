// Genera las llaves VAPID de un ambiente y las carga como secretos (fase 2, tarea 3), desde la
// terminal de Alex. La llave privada nunca se imprime ni se escribe en un archivo del repositorio.
//
//   npm run vapid -w @oht/api -- --env staging --subject mailto:<correo>
//   npm run vapid -w @oht/api -- --env production --subject mailto:<correo>
//   npm run vapid -w @oht/api -- --env local --subject mailto:<correo>   # agrega a .dev.vars
//
// Sin --subject lo pregunta. En producción pide escribir `production`.
// Si el ambiente ya tiene llave, se detiene: cambiarla deja sin avisos a cada dispositivo
// suscrito hasta que vuelva a activarlos. Para cambiarla de todos modos, --replace.

import { execFileSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { WRANGLER } from './wrangler-cli.ts';

const ENVIRONMENTS = ['local', 'staging', 'production'] as const;
type Environment = (typeof ENVIRONMENTS)[number];
const NAMES = ['VAPID_PRIVATE_JWK', 'VAPID_SUBJECT'] as const;
/** RFC 8292: un `mailto:` o una dirección `https:` de contacto. */
const SUBJECT = /^(mailto:[^\s@]+@[^\s@]+\.[^\s@]+|https:\/\/\S+)$/;

const { values } = parseArgs({
  options: {
    env: { type: 'string' },
    subject: { type: 'string' },
    replace: { type: 'boolean', default: false },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

if (!ENVIRONMENTS.includes(values.env as Environment)) fail('--env: local, staging o production');
const env = values.env as Environment;

async function ask(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(question);
  rl.close();
  return answer.trim();
}

const subject = values.subject ?? (await ask('Remitente de los avisos (mailto:correo): '));
if (!SUBJECT.test(subject)) fail('El remitente debe ser mailto:correo o una dirección https:');

const apiDir = new URL('..', import.meta.url);
const wranglerEnv = {
  ...process.env,
  WRANGLER_HIDE_BANNER: 'true',
  WRANGLER_SEND_METRICS: 'false',
};

function wrangler(args: string[], input?: string): string {
  return execFileSync('npx', [...WRANGLER, ...args], {
    cwd: apiDir,
    encoding: 'utf8',
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'inherit'],
    env: wranglerEnv,
    ...(input === undefined ? {} : { input }),
  });
}

/** Secretos que ya tiene el Worker del ambiente; solo nombres. */
function existingSecrets(): string[] {
  try {
    const listed = JSON.parse(wrangler(['secret', 'list', '--env', env, '--format', 'json'])) as {
      name: string;
    }[];
    return listed.map((s) => s.name);
  } catch {
    fail(`No se pudieron leer los secretos de ${env}. ¿Existe su Worker y hay sesión de Wrangler?`);
  }
}

function generateJwk(): string {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { kty, crv, d, x, y } = privateKey.export({ format: 'jwk' });
  return JSON.stringify({ kty, crv, d, x, y });
}

if (env === 'local') {
  const file = new URL('.dev.vars', apiDir);
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const present = NAMES.filter((name) => new RegExp(`^${name}=`, 'm').test(text));
  if (present.length > 0 && !values.replace)
    fail(`.dev.vars ya tiene ${present.join(' y ')}; no se cambió nada (usa --replace).`);
  const kept = text
    .split('\n')
    .filter((line) => !NAMES.some((name) => line.startsWith(`${name}=`)))
    .join('\n')
    .replace(/\n*$/, '\n');
  writeFileSync(file, `${kept}VAPID_PRIVATE_JWK=${generateJwk()}\nVAPID_SUBJECT=${subject}\n`);
  console.log('Listo: .dev.vars tiene una llave VAPID nueva, solo para desarrollo local.');
  process.exit(0);
}

const present = existingSecrets().filter((name) => (NAMES as readonly string[]).includes(name));
if (present.includes('VAPID_PRIVATE_JWK') && !values.replace)
  fail(
    `${env} ya tiene VAPID_PRIVATE_JWK; no se cambió nada. Cambiarla deja sin avisos a cada ` +
      'dispositivo hasta que los vuelva a activar. Si es lo que quieres, usa --replace.',
  );

if (env === 'production') {
  const answer = await ask(
    'Vas a cargar las llaves de avisos de producción. Escribe "production" para seguir: ',
  );
  if (answer !== 'production') fail('Cancelado; no se cambió nada.');
}

// Una sola petición para los dos secretos: el Worker no queda con uno y sin el otro.
const body = JSON.stringify({ VAPID_PRIVATE_JWK: generateJwk(), VAPID_SUBJECT: subject });
try {
  wrangler(['secret', 'bulk', '--env', env], body);
} catch {
  fail('Wrangler no pudo cargar los secretos. Se puede repetir: vuelve a correrlo.');
}

const after = existingSecrets();
const missing = NAMES.filter((name) => !after.includes(name));
if (missing.length > 0)
  fail(`No se confirmaron en ${env}: ${missing.join(', ')}. Repite el comando.`);
console.log(`Listo: ${env} tiene ${NAMES.join(' y ')}. La llave privada no se mostró.`);
