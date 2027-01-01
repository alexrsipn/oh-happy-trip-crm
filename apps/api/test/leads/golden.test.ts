// Fase 2, tarea 3a: lo que escriben el webhook de Tally y el cron queda fijo en un snapshot.
// Se grabó con el código anterior a la reducción de CPU. Con la cola de envíos, el webhook encola y
// el consumidor interpreta, pero las respuestas y las filas de las cinco tablas (con el JSON
// guardado tal cual) deben quedar idénticas; solo cambian los logs. Se normalizan los uuids, los
// instantes de «ahora» y la espera en la cola (waitedMs), que depende del reloj. Datos inventados.

import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { app } from '../../src/index';
import { deliver, recordingQueue, runCron as runCronWith } from '../queue-helpers';
import { FORM_ID, field, keyFor, payload, removeField, seedAssignments, withId } from './helpers';

const URL_WEBHOOK = 'http://localhost/api/webhooks/tally';
const encoder = new TextEncoder();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

let logs: string[] = [];
let startedAt = '';
let queue = recordingQueue();

beforeEach(async () => {
  startedAt = new Date().toISOString();
  await env.DB.batch([
    ...['submissions', 'lead_events', 'leads', 'form_questions', 'system_alerts'].map((table) =>
      env.DB.prepare(`DELETE FROM ${table}`),
    ),
    ...seedAssignments.map(([key, target]) =>
      env.DB.prepare(
        `INSERT INTO form_questions (form_id, question_key, label, type, field, first_seen_at, last_seen_at)
         VALUES (?, ?, 'asignada', 'INPUT_TEXT', ?, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
      ).bind(FORM_ID, key, target),
    ),
  ]);
  logs = [];
  queue = recordingQueue();
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    logs.push(args.map(String).join(' '));
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await env.DB.prepare('DROP TRIGGER IF EXISTS falla_simulada').run();
});

async function sign(text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(env.TALLY_SIGNING_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(text)));
  return btoa(String.fromCharCode(...mac));
}

/** El webhook y después el consumidor, con lo que haya encolado. */
async function post(text: string, signature?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  headers['tally-signature'] = signature ?? (await sign(text));
  const res = await app.request(
    URL_WEBHOOK,
    { method: 'POST', headers, body: text },
    { ...env, SUBMISSIONS_QUEUE: queue.queue },
  );
  const response = { status: res.status, body: await res.text() };
  await deliverQueued();
  return response;
}

async function deliverQueued() {
  const pending = queue.sent.splice(0);
  await deliver(pending);
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Instantes de esta corrida y uuids cambian en cada vez; lo demás debe ser idéntico. */
async function normalize(value: unknown, column: string): Promise<unknown> {
  if (typeof value !== 'string') return value;
  if (column === 'payload') return `sha256:${await sha256(value)}`;
  if (UUID.test(value)) return '<uuid>';
  if (ISO.test(value) && value >= startedAt) return '<ahora>';
  return value;
}

async function dump(table: string, orderBy: string) {
  const { results } = await env.DB.prepare(`SELECT * FROM ${table} ORDER BY ${orderBy}`).all();
  const rows = [];
  for (const row of results) {
    const entries = [];
    for (const [column, value] of Object.entries(row)) {
      entries.push([column, await normalize(value, column)] as const);
    }
    rows.push(Object.fromEntries(entries));
  }
  return rows;
}

/** El cron, cuando todo lo guardado en esta prueba ya cuenta como viejo, y luego el consumidor. */
async function runCron() {
  await runCronWith(queue.queue, Date.now() + 3 * 60 * 1000);
  await deliverQueued();
}

it('el webhook y el cron escriben exactamente lo mismo que antes de la tarea 3a', async () => {
  const responses: Record<string, { status: number; body: string }> = {};

  // A: pregunta nueva sin campo y destino fuera del catálogo; después, el mismo envío otra vez.
  const a = withId(payload(), 'golden-a');
  a.data.fields.push({
    key: 'question_nueva01',
    label: '¿Celebran algo especial?',
    type: 'INPUT_TEXT',
    value: 'Aniversario',
  });
  const destino = field(a, keyFor('destination'));
  destino.options = [...(destino.options ?? []), { id: 'op-sixflags', text: 'Six Flags México' }];
  destino.value = ['op-sixflags'];
  const bodyA = JSON.stringify(a);
  responses['a'] = await post(bodyA);
  responses['a-repetido'] = await post(bodyA);

  // B: se borró la pregunta del teléfono; JSON con espacios, que se guarda tal como llegó.
  const b = withId(payload(), 'golden-b');
  removeField(b, keyFor('phone'));
  responses['b'] = await post(JSON.stringify(b, null, 2));

  // Respuestas que no guardan nada.
  responses['firma-invalida'] = await post(bodyA, 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
  const sinId = payload() as unknown as { data: Record<string, unknown> };
  delete sinId.data['submissionId'];
  responses['sin-id'] = await post(JSON.stringify(sinId));
  const otroEvento = { ...withId(payload(), 'golden-otro'), eventType: 'FORM_UPDATED' };
  responses['otro-evento'] = await post(JSON.stringify(otroEvento));

  // C: la interpretación falla; el envío queda guardado con su error y Tally recibe 200.
  await env.DB.prepare(
    `CREATE TRIGGER falla_simulada BEFORE INSERT ON lead_events
     BEGIN SELECT RAISE(ABORT, 'falla simulada'); END`,
  ).run();
  responses['c-falla'] = await post(JSON.stringify(withId(payload(), 'golden-c')));
  await env.DB.prepare('DROP TRIGGER falla_simulada').run();
  const afterFailure = {
    submissions: await dump('submissions', 'id'),
    leads: await dump('leads', 'id'),
    systemAlerts: await dump('system_alerts', 'dedupe_key'),
  };

  // D: guardado sin interpretar (como si el Worker se hubiera cortado). El cron toma C y D.
  const d = withId(payload(), 'golden-d');
  await env.DB.prepare(
    `INSERT INTO submissions (id, source, form_id, submitted_at, received_at, payload)
     VALUES (?, 'tally', ?, ?, '2026-12-31T12:00:00.000Z', ?)`,
  )
    .bind(d.data.submissionId, d.data.formId, d.data.createdAt, JSON.stringify(d))
    .run();
  await runCron();
  // Sin pendientes, el cron no cambia nada.
  await runCron();

  // E: falla la lectura del contexto. El error guardado lleva el mensaje de D1 tal cual.
  const e = withId(payload(), 'golden-e');
  await env.DB.prepare(
    `INSERT INTO submissions (id, source, form_id, submitted_at, received_at, payload)
     VALUES (?, 'tally', ?, ?, '2026-12-31T13:00:00.000Z', ?)`,
  )
    .bind(e.data.submissionId, e.data.formId, e.data.createdAt, JSON.stringify(e))
    .run();
  await env.DB.prepare('ALTER TABLE form_questions RENAME TO form_questions_fuera').run();
  try {
    await runCron();
  } finally {
    await env.DB.prepare('ALTER TABLE form_questions_fuera RENAME TO form_questions').run();
  }
  const afterReadFailure = await dump('submissions', 'id');
  await runCron();

  expect({
    responses,
    afterFailure,
    afterReadFailure,
    submissions: await dump('submissions', 'id'),
    leads: await dump('leads', 'id'),
    leadEvents: await dump('lead_events', 'lead_id, type'),
    formQuestions: await dump('form_questions', 'form_id, question_key'),
    systemAlerts: await dump('system_alerts', 'dedupe_key'),
    logs: logs
      .filter((line) => !line.includes('"event":"auth_cleanup"'))
      .map((line) => line.replace(/"waitedMs":\d+/, '"waitedMs":"<ms>"')),
  }).toMatchSnapshot();
});
