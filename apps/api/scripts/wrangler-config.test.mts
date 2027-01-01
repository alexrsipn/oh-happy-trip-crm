// Ninguna rama puede elegir otra configuración de Wrangler (hallazgo N1 de la tarea 10).
//
//   npm run test:config -w @oht/api      (también dentro de npm test y npm run check)
//
// Sin --config, Wrangler busca wrangler.json, luego wrangler.jsonc, luego wrangler.toml, cada uno
// también en las carpetas de arriba, y `deploy` obedece la redirección .wrangler/deploy/config.json.
// Un archivo así, agregado por una rama, decidía a qué base publicaba Deploy staging (branch).
// Esta prueba revisa el repositorio y los flujos, y corre la revisión de ese flujo contra ramas
// de prueba en repositorios git desechables. No usa red ni Cloudflare.
// También fija que producción solo responda en app.ohhappytrip.com, sin workers.dev.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { unstable_readConfig } from 'wrangler';

const ROOT = execFileSync('git', ['rev-parse', '--show-toplevel'], {
  cwd: import.meta.dirname,
  encoding: 'utf8',
}).trim();
const CONFIG = 'apps/api/wrangler.jsonc';
const FLAG = '--config wrangler.jsonc';
const WORKFLOWS = join(ROOT, '.github/workflows');
const BRANCH_WORKFLOW = join(WORKFLOWS, 'deploy-staging-branch.yml');
const GUARD_STEP = 'Comprobar que la rama no cambia la publicación ni las dependencias';
/** Las mismas rutas que busca la revisión del flujo. */
const OTHER_CONFIGS = [
  ':(glob)**/wrangler.json',
  ':(glob)**/wrangler.jsonc',
  ':(glob)**/wrangler.toml',
  ':(glob)**/.wrangler/**',
];

function read(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8');
}

function workflowFiles(): string[] {
  return readdirSync(WORKFLOWS)
    .filter((name) => /\.ya?ml$/.test(name))
    .map((name) => `.github/workflows/${name}`);
}

/** Un comando de Wrangler: `wrangler` seguido de un subcomando (no `wrangler.jsonc`). */
const COMMAND = /\bwrangler\s+[a-z]/;

/** Líneas de código (sin comentarios de YAML o shell) con un comando de Wrangler. */
function commandLines(text: string): string[] {
  return text
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .filter((line) => COMMAND.test(line));
}

/** Los trabajos de un flujo, por nombre, con su texto. Basta para los flujos de este repositorio. */
function jobs(text: string): Map<string, string> {
  const lines = text.split('\n');
  const start = lines.indexOf('jobs:');
  assert.ok(start >= 0, 'El flujo no tiene jobs:');
  const result = new Map<string, string>();
  let name: string | undefined;
  let body: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const header = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (header || /^\S/.test(line)) {
      if (name) result.set(name, body.join('\n'));
      name = header?.[1];
      body = [];
      if (!header) break;
      continue;
    }
    body.push(line);
  }
  if (name) result.set(name, body.join('\n'));
  return result;
}

/** El script `run: |` del paso con ese nombre, sin la sangría. */
function stepScript(text: string, stepName: string): string {
  const lines = text.split('\n');
  const at = lines.findIndex((line) => line.trim() === `- name: ${stepName}`);
  assert.ok(at >= 0, `No está el paso «${stepName}»`);
  const runAt = lines.findIndex((line, i) => i > at && /^\s+run: \|\s*$/.test(line));
  assert.ok(runAt > at, `El paso «${stepName}» no tiene run: |`);
  const runIndent = /^\s*/.exec(lines[runAt] ?? '')?.[0].length ?? 0;
  const body: string[] = [];
  for (const line of lines.slice(runAt + 1)) {
    if (line.trim() && (/^\s*/.exec(line)?.[0].length ?? 0) <= runIndent) break;
    body.push(line);
  }
  const indent = Math.min(
    ...body.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)?.[0].length ?? 0),
  );
  return body.map((l) => l.slice(indent)).join('\n');
}

describe('el repositorio tiene una sola configuración de Wrangler', () => {
  test(`git solo sigue ${CONFIG} y nada dentro de .wrangler/`, () => {
    const found = execFileSync('git', ['ls-files', '--', ...OTHER_CONFIGS], {
      cwd: ROOT,
      encoding: 'utf8',
    })
      .split('\n')
      .filter(Boolean);
    assert.deepEqual(found, [CONFIG]);
  });
});

describe(`todo comando de Wrangler lleva ${FLAG}`, () => {
  test('en los flujos de GitHub Actions', () => {
    let seen = 0;
    for (const file of workflowFiles()) {
      for (const line of commandLines(read(file))) {
        seen++;
        assert.ok(line.includes(FLAG), `${file}: ${line.trim()}`);
      }
      assert.doesNotMatch(read(file), /cloudflare\/wrangler-action/, `${file} usa wrangler-action`);
    }
    assert.ok(seen >= 8, `Se esperaban los comandos de los cuatro flujos; hay ${String(seen)}`);
  });

  test('en los scripts de npm', () => {
    for (const file of [
      'package.json',
      'apps/api/package.json',
      'apps/web/package.json',
      'packages/shared/package.json',
    ]) {
      const { scripts = {} } = JSON.parse(read(file)) as { scripts?: Record<string, string> };
      for (const [name, command] of Object.entries(scripts)) {
        if (COMMAND.test(command))
          assert.ok(command.includes(FLAG), `${file} › ${name}: ${command}`);
      }
    }
  });

  test('en los scripts que escriben en una base: solo por scripts/wrangler-cli.ts', () => {
    const dir = join(ROOT, 'apps/api/scripts');
    for (const name of readdirSync(dir).filter((n) => /\.m?ts$/.test(n))) {
      if (name === 'wrangler-cli.ts' || name.endsWith('.test.mts')) continue;
      const text = readFileSync(join(dir, name), 'utf8');
      assert.doesNotMatch(
        text,
        /['"`]wrangler['"`]/,
        `scripts/${name} llama a wrangler sin WRANGLER`,
      );
    }
    assert.match(
      read('apps/api/scripts/wrangler-cli.ts'),
      /\['wrangler', '--config', 'wrangler\.jsonc'\]/,
    );
  });

  test('en los comandos que muestran el README y los comentarios', () => {
    const files = [
      'README.md',
      ...readdirSync(join(ROOT, 'apps/api/scripts'))
        .filter((n) => !n.endsWith('.test.mts'))
        .map((n) => `apps/api/scripts/${n}`),
      ...readdirSync(join(ROOT, 'apps/api/seeds')).map((n) => `apps/api/seeds/${n}`),
    ];
    for (const file of files) {
      for (const command of read(file).match(/npx wrangler [^`\n]*/g) ?? []) {
        assert.ok(command.includes(FLAG), `${file}: ${command}`);
      }
    }
  });
});

describe('producción solo responde en su dominio propio', () => {
  const read = (env?: string) =>
    unstable_readConfig(
      { config: join(ROOT, CONFIG), ...(env ? { env } : {}) },
      { hideWarnings: true },
    );
  const production = read('production');
  const workflow = readFileSync(join(WORKFLOWS, 'deploy-production.yml'), 'utf8');

  test('env.production: dominio propio, sin workers.dev ni URLs de vista previa', () => {
    // Con workers.dev abierto, alguien podría registrar su llave en la dirección equivocada.
    assert.equal(production.workers_dev, false);
    assert.equal(production.preview_urls, false);
    assert.deepEqual(production.routes, [{ pattern: 'app.ohhappytrip.com', custom_domain: true }]);
    assert.equal(production.route, undefined);
  });

  test('staging y local siguen en workers.dev, sin rutas', () => {
    for (const env of ['staging', undefined]) {
      const config = read(env);
      assert.equal(config.workers_dev, true, env ?? 'local');
      assert.equal(config.routes, undefined, env ?? 'local');
    }
  });

  test('Deploy production prueba ese dominio y revisa la zona y el secreto antes de migrar', () => {
    const [route] = (production.routes ?? []) as { pattern: string }[];
    assert.ok(workflow.split('\n').includes(`  APP_HOST: ${route?.pattern ?? ''}`), 'APP_HOST');
    assert.ok(
      workflow.includes('"https://$APP_HOST/api/health"'),
      'prueba /api/health del dominio',
    );
    assert.ok(!workflow.includes('workers\\.dev'), 'sigue buscando una dirección workers.dev');
    const check = workflow.indexOf('- name: Comprobar el dominio y los secretos antes de migrar');
    const migrate = workflow.indexOf('- name: Aplicar migraciones en producción');
    assert.ok(check > 0 && check < migrate, 'la revisión va antes de las migraciones');
    for (const step of ['test:csp', 'test:no-demo']) {
      const at = workflow.indexOf(`npm run ${step} -w @oht/web`);
      assert.ok(at > 0 && at < migrate, `${step} corre antes de las migraciones`);
    }
  });
});

describe('Deploy staging (branch) no corre el código de la rama donde está el token', () => {
  const workflow = readFileSync(BRANCH_WORKFLOW, 'utf8');
  const all = jobs(workflow);

  test('el trabajo que hace checkout de la rama no recibe secretos', () => {
    const withBranch = [...all].filter(([, body]) => /ref:.*inputs\.branch/.test(body));
    assert.equal(withBranch.length, 1, 'Un solo trabajo hace checkout de la rama');
    const [[name, body] = ['', '']] = withBranch;
    assert.doesNotMatch(body, /secrets\./, `${name} recibe secretos`);
  });

  test('el trabajo con el token hace checkout de main y publica sin compilar', () => {
    const withSecrets = [...all].filter(([, body]) => /secrets\./.test(body));
    assert.equal(withSecrets.length, 1, 'Un solo trabajo recibe secretos');
    const [[name, body] = ['', '']] = withSecrets;
    assert.match(body, /actions\/checkout@/, `${name} no hace checkout`);
    assert.doesNotMatch(body, /^\s+ref:/m, `${name} hace checkout de otra ref`);
    assert.match(body, /needs: build/, `${name} no espera a build`);
    assert.doesNotMatch(body, /npm run /, `${name} corre scripts de npm`);
    const deploy = commandLines(body).filter((line) => /wrangler deploy/.test(line));
    assert.ok(deploy.length > 0, `${name} no publica`);
    for (const line of deploy) assert.match(line, /--no-bundle/, `${name}: ${line.trim()}`);
  });

  test('ningún flujo hace checkout de una ref elegida a mano en un trabajo con secretos', () => {
    for (const file of workflowFiles()) {
      for (const [name, body] of jobs(read(file))) {
        if (/secrets\./.test(body)) {
          assert.doesNotMatch(body, /ref:.*inputs\./, `${file} › ${name}`);
        }
      }
    }
  });
});

describe('la revisión de Deploy staging (branch) detiene una rama que cambia la publicación', () => {
  const script = stepScript(readFileSync(BRANCH_WORKFLOW, 'utf8'), GUARD_STEP);
  const work = mkdtempSync(join(tmpdir(), 'oht-guard-'));
  after(() => {
    rmSync(work, { recursive: true, force: true });
  });
  // Sin la configuración de git de quien corre la prueba (firmas, hooks).
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Prueba',
    GIT_AUTHOR_EMAIL: 'prueba@example.invalid',
    GIT_COMMITTER_NAME: 'Prueba',
    GIT_COMMITTER_EMAIL: 'prueba@example.invalid',
  };
  let count = 0;

  /** Un repositorio con un `main` mínimo y una rama con `change` encima. */
  function branch(change: (write: (path: string, text: string) => void) => string[]): string {
    const dir = join(work, String(count++));
    const write = (path: string, text: string): void => {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    };
    const git = (...args: string[]): void => {
      execFileSync('git', args, { cwd: dir, env, stdio: 'pipe' });
    };
    mkdirSync(dir);
    git('init', '-q', '-b', 'main');
    write('.gitignore', '.wrangler/\nnode_modules/\n');
    write(CONFIG, '{ "name": "oh-happy-trip" }\n');
    write('package.json', '{}\n');
    write('package-lock.json', '{}\n');
    write('migrations/0001_fase1.sql', 'SELECT 1;\n');
    write('apps/web/src/texto.ts', "export const saludo = 'Hola';\n");
    write('.github/workflows/ci.yml', 'name: CI\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'main');
    git('switch', '-q', '-c', 'rama');
    const forced = change(write);
    git('add', '-A');
    if (forced.length) git('add', '-f', '--', ...forced);
    git('commit', '-q', '--allow-empty', '-m', 'rama');
    return dir;
  }

  function guard(dir: string): { ok: boolean; out: string } {
    const run = spawnSync('bash', ['-e', '-c', script], {
      cwd: dir,
      env: { ...env, BASE: 'main' },
      encoding: 'utf8',
    });
    return { ok: run.status === 0, out: `${run.stdout}${run.stderr}` };
  }

  test('pasa una rama que solo cambia un texto de la web', () => {
    const result = guard(
      branch((write) => {
        write('apps/web/src/texto.ts', "export const saludo = 'Hola, Andy';\n");
        return [];
      }),
    );
    assert.ok(result.ok, result.out);
  });

  const stopped: [string, (write: (path: string, text: string) => void) => string[], RegExp][] = [
    [
      'agrega apps/api/wrangler.json',
      (write) => {
        write('apps/api/wrangler.json', '{ "name": "oh-happy-trip" }\n');
        return [];
      },
      /otra configuración de Wrangler: apps\/api\/wrangler\.json/,
    ],
    [
      'agrega wrangler.json en la raíz',
      (write) => {
        write('wrangler.json', '{}\n');
        return [];
      },
      /otra configuración de Wrangler: wrangler\.json/,
    ],
    [
      'agrega wrangler.toml en la raíz',
      (write) => {
        write('wrangler.toml', 'name = "x"\n');
        return [];
      },
      /otra configuración de Wrangler: wrangler\.toml/,
    ],
    [
      'agrega la redirección .wrangler/deploy/config.json con git add -f',
      (write) => {
        write('apps/api/.wrangler/deploy/config.json', '{ "configPath": "../otra.json" }\n');
        return ['apps/api/.wrangler/deploy/config.json'];
      },
      /otra configuración de Wrangler: apps\/api\/\.wrangler\/deploy\/config\.json/,
    ],
    [
      'cambia wrangler.jsonc',
      (write) => {
        write(CONFIG, '{ "name": "otro" }\n');
        return [];
      },
      /solo llegan por main: apps\/api\/wrangler\.jsonc/,
    ],
    [
      'agrega una migración',
      (write) => {
        write('migrations/0002_otra.sql', 'SELECT 2;\n');
        return [];
      },
      /solo llegan por main: migrations\/0002_otra\.sql/,
    ],
    [
      'cambia el lockfile',
      (write) => {
        write('package-lock.json', '{ "lockfileVersion": 3 }\n');
        return [];
      },
      /solo llegan por main: package-lock\.json/,
    ],
    [
      'cambia .github/',
      (write) => {
        write('.github/workflows/ci.yml', 'name: Otro\n');
        return [];
      },
      /solo llegan por main: \.github\/workflows\/ci\.yml/,
    ],
  ];

  for (const [name, change, message] of stopped) {
    test(`se detiene si la rama ${name}`, () => {
      const result = guard(branch(change));
      assert.equal(result.ok, false, `Pasó: ${result.out}`);
      assert.match(result.out, message);
    });
  }
});

describe('cola de envíos (fase 2, tarea 3a)', () => {
  const read = (env?: string) =>
    unstable_readConfig(
      { config: join(ROOT, CONFIG), ...(env ? { env } : {}) },
      { hideWarnings: true },
    );
  const expected = {
    local: 'oh-happy-trip-submissions',
    staging: 'oh-happy-trip-submissions-staging',
    production: 'oh-happy-trip-submissions-production',
  };

  test('cada ambiente encola y consume su propia cola, un envío por invocación', () => {
    for (const [env, queue] of Object.entries(expected)) {
      const config = read(env === 'local' ? undefined : env);
      assert.deepEqual(config.queues.producers, [{ binding: 'SUBMISSIONS_QUEUE', queue }], env);
      const consumers = config.queues.consumers ?? [];
      assert.equal(consumers.length, 1, env);
      // Más de uno por invocación podría rebasar los 10 ms de CPU del plan gratuito.
      assert.equal(consumers[0]?.queue, queue, env);
      assert.equal(consumers[0]?.max_batch_size, 1, env);
    }
  });
});

describe('los flujos revisan los secretos antes de migrar (fase 2, tarea 3)', () => {
  const cases = [
    {
      file: 'deploy-staging.yml',
      env: 'staging',
      migrate: '- name: Aplicar migraciones en staging',
    },
    {
      file: 'deploy-production.yml',
      env: 'production',
      migrate: '- name: Aplicar migraciones en producción',
    },
  ];

  for (const { file, env, migrate } of cases) {
    test(`${file} revisa exactamente secrets.required de env.${env}`, () => {
      const workflow = readFileSync(join(WORKFLOWS, file), 'utf8');
      const required = [
        ...(unstable_readConfig({ config: join(ROOT, CONFIG), env }, { hideWarnings: true }).secrets
          ?.required ?? []),
      ].sort();
      assert.ok(required.includes('VAPID_PRIVATE_JWK') && required.includes('VAPID_SUBJECT'));
      const loop = /for name in ([A-Z_ ]+); do/.exec(workflow);
      assert.ok(loop?.[1], 'falta la revisión de secretos');
      assert.deepEqual(loop[1].trim().split(/\s+/).sort(), required);
      assert.ok(
        workflow.includes(`npx wrangler secret list --env ${env} --config wrangler.jsonc`),
        'lee los secretos del ambiente',
      );
      const at = workflow.indexOf(loop[0]);
      assert.ok(at > 0 && at < workflow.indexOf(migrate), 'la revisión va antes de migrar');
    });
  }
});
