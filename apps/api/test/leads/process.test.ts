// Aceptación de la tarea 5: pregunta agregada, renombrada, borrada y rehecha; opción nueva;
// destino nuevo; varias preguntas para un mismo campo; teléfono inválido. En todas, el lead
// se crea y sus respuestas se conservan. Todos los datos son inventados.

import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LeadAnswer } from '../../src/db/schema';
import { app } from '../../src/index';
import { leadIdFor, processSubmission } from '../../src/leads/process';
import {
  enqueuePendingSubmissions,
  PENDING_BATCH_SIZE,
  PENDING_MIN_AGE_MS,
} from '../../src/leads/queue';
import { deliver, recordingQueue, runCron } from '../queue-helpers';
import {
  FORM_ID,
  field,
  keyFor,
  payload,
  removeField,
  seedAssignments,
  withId,
  type FixturePayload,
} from './helpers';

const db = env.DB;

interface LeadRow {
  id: string;
  origin: string;
  name: string | null;
  phone_raw: string | null;
  phone_e164: string | null;
  destination_raw: string | null;
  destination_id: string | null;
  start_date: string | null;
  status: string;
  answers: string;
  missing_fields: string;
  created_at: string;
}

let logs: string[] = [];

beforeEach(async () => {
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
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    logs.push(args.map(String).join(' '));
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await env.DB.prepare('DROP TRIGGER IF EXISTS falla_simulada').run();
});

async function store(p: FixturePayload, receivedAt = '2026-12-29T12:00:00.000Z'): Promise<string> {
  await env.DB.prepare(
    `INSERT INTO submissions (id, source, form_id, submitted_at, received_at, payload)
     VALUES (?, 'tally', ?, ?, ?, ?)`,
  )
    .bind(p.data.submissionId, p.data.formId, p.data.createdAt, receivedAt, JSON.stringify(p))
    .run();
  return p.data.submissionId;
}

async function lead(submissionId: string): Promise<LeadRow & { answersParsed: LeadAnswer[] }> {
  const row = await env.DB.prepare('SELECT * FROM leads WHERE id = ?')
    .bind(leadIdFor(submissionId))
    .first<LeadRow>();
  if (!row) throw new Error('No se creó el lead');
  return { ...row, answersParsed: JSON.parse(row.answers) as LeadAnswer[] };
}

async function count(table: string): Promise<number> {
  const row = await env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>();
  return row?.n ?? 0;
}

async function openAlerts(): Promise<string[]> {
  const { results } = await env.DB.prepare(
    'SELECT dedupe_key FROM system_alerts WHERE resolved_at IS NULL ORDER BY dedupe_key',
  ).all<{ dedupe_key: string }>();
  return results.map((r) => r.dedupe_key);
}

async function question(key: string) {
  return env.DB.prepare('SELECT * FROM form_questions WHERE form_id = ? AND question_key = ?')
    .bind(FORM_ID, key)
    .first<{ label: string; type: string; field: string | null }>();
}

/** Las respuestas del envío quedan en el lead, con el texto de la pregunta. */
function expectAnswersKept(answers: LeadAnswer[], p: FixturePayload) {
  const answered = p.data.fields.filter(
    (f) => typeof f.value === 'string' && f.value !== '' && !f.key.includes('_', 9),
  );
  for (const f of answered) {
    expect(answers).toContainEqual(expect.objectContaining({ key: f.key, label: f.label }));
  }
}

describe('processSubmission', () => {
  it('crea lead, evento de creación, preguntas vistas y enlaza el envío, en un solo paso', async () => {
    const p = payload();
    const id = await store(p);

    expect(await processSubmission(db, id)).toEqual({
      status: 'created',
      leadId: leadIdFor(id),
      notices: 0,
    });

    const row = await lead(id);
    expect(row).toMatchObject({
      origin: 'form',
      status: 'nuevo',
      name: 'Persona de Prueba',
      phone_e164: '+525500000000',
      destination_id: 'disneyland',
      start_date: '2027-02-11',
      missing_fields: '[]',
      created_at: p.data.createdAt,
    });
    expectAnswersKept(row.answersParsed, p);

    const event = await env.DB.prepare('SELECT * FROM lead_events WHERE lead_id = ?')
      .bind(row.id)
      .first<{ type: string; to_status: string; from_status: string | null; data: string }>();
    expect(event).toMatchObject({ type: 'created', to_status: 'nuevo', from_status: null });
    expect(JSON.parse(event?.data ?? '{}')).toEqual({ submissionId: id });

    const submission = await env.DB.prepare('SELECT lead_id, error FROM submissions WHERE id = ?')
      .bind(id)
      .first();
    expect(submission).toEqual({ lead_id: row.id, error: null });

    expect(await count('form_questions')).toBe(28);
    expect(await question(keyFor('phone'))).toMatchObject({
      label: 'contactoTelefono',
      type: 'INPUT_PHONE_NUMBER',
      field: 'phone',
    });
    expect(await openAlerts()).toEqual([]);
  });

  it('procesar dos veces no duplica nada', async () => {
    const id = await store(payload());

    await processSubmission(db, id);
    expect(await processSubmission(db, id)).toEqual({ status: 'already_processed' });

    expect(await count('leads')).toBe(1);
    expect(await count('lead_events')).toBe(1);
  });

  it('pregunta agregada: entra a las respuestas y queda vista sin campo', async () => {
    const p = withId(payload(), 'agregada');
    p.data.fields.push({
      key: 'question_nueva01',
      label: '¿Celebran algo especial?',
      type: 'INPUT_TEXT',
      value: 'Aniversario',
    });
    const id = await store(p);

    await processSubmission(db, id);

    const row = await lead(id);
    expect(row.answersParsed).toContainEqual({
      key: 'question_nueva01',
      label: '¿Celebran algo especial?',
      type: 'INPUT_TEXT',
      value: 'Aniversario',
    });
    expectAnswersKept(row.answersParsed, p);
    expect(await question('question_nueva01')).toMatchObject({ field: null });
    expect(await openAlerts()).toEqual([]);
  });

  it('pregunta renombrada: misma llave, el campo se sigue llenando y el texto se actualiza', async () => {
    const p = withId(payload(), 'renombrada');
    field(p, keyFor('phone')).label = 'WhatsApp para contactarte';
    const id = await store(p);

    await processSubmission(db, id);

    const row = await lead(id);
    expect(row.phone_e164).toBe('+525500000000');
    expect(row.answersParsed).toContainEqual(
      expect.objectContaining({ key: keyFor('phone'), label: 'WhatsApp para contactarte' }),
    );
    expect(await question(keyFor('phone'))).toMatchObject({
      label: 'WhatsApp para contactarte',
      field: 'phone',
    });
  });

  it('pregunta borrada: el lead se crea sin teléfono y con aviso', async () => {
    const p = withId(payload(), 'borrada');
    removeField(p, keyFor('phone'));
    const id = await store(p);

    await processSubmission(db, id);

    const row = await lead(id);
    expect(row.phone_raw).toBeNull();
    expect(JSON.parse(row.missing_fields)).toEqual(['phone']);
    expectAnswersKept(row.answersParsed, p);
    expect(await openAlerts()).toEqual([`unmapped_field:${FORM_ID}:phone`]);
  });

  it('pregunta rehecha: llave nueva sin asignar; el teléfono queda en las respuestas y hay aviso', async () => {
    const p = withId(payload(), 'rehecha');
    field(p, keyFor('phone')).key = 'question_telNuevo';
    const id = await store(p);

    await processSubmission(db, id);

    const row = await lead(id);
    expect(row.phone_raw).toBeNull();
    expect(row.answersParsed).toContainEqual(
      expect.objectContaining({ key: 'question_telNuevo', value: '+525500000000' }),
    );
    expect(await question('question_telNuevo')).toMatchObject({ field: null });
    expect(await openAlerts()).toEqual([`unmapped_field:${FORM_ID}:phone`]);
  });

  it('el mismo problema no abre un segundo aviso', async () => {
    for (const name of ['rehecha-1', 'rehecha-2']) {
      const p = withId(payload(), name);
      removeField(p, keyFor('phone'));
      await processSubmission(db, await store(p));
    }

    expect(await count('leads')).toBe(2);
    expect(await openAlerts()).toEqual([`unmapped_field:${FORM_ID}:phone`]);
  });

  it('opción nueva: se traduce con la lista del propio envío', async () => {
    const p = withId(payload(), 'opcion-nueva');
    const canal = field(p, keyFor('channel'));
    canal.options = [...(canal.options ?? []), { id: 'op-youtube', text: 'YouTube' }];
    canal.value = ['op-youtube'];
    const id = await store(p);

    await processSubmission(db, id);

    const row = await lead(id);
    expect(row.answersParsed).toContainEqual(
      expect.objectContaining({ key: keyFor('channel'), value: ['YouTube'] }),
    );
    expect(
      await env.DB.prepare('SELECT channel FROM leads WHERE id = ?').bind(row.id).first(),
    ).toEqual({
      channel: 'YouTube',
    });
  });

  it('destino nuevo: se guarda el texto, sin destination_id y con aviso', async () => {
    const p = withId(payload(), 'destino-nuevo');
    const destino = field(p, keyFor('destination'));
    destino.options = [...(destino.options ?? []), { id: 'op-sixflags', text: 'Six Flags México' }];
    destino.value = ['op-sixflags'];
    const id = await store(p);

    await processSubmission(db, id);

    const row = await lead(id);
    expect(row).toMatchObject({ destination_raw: 'Six Flags México', destination_id: null });
    expect(JSON.parse(row.missing_fields)).toEqual([]);
    expect(await openAlerts()).toEqual(['unknown_destination:Six Flags México']);
  });

  it('varias preguntas para un mismo campo: si la primera viene vacía, usa la segunda', async () => {
    const p = withId(payload(), 'varias');
    field(p, keyFor('name', 0)).value = null;
    field(p, keyFor('name', 1)).value = 'Nombre Calculado';
    const id = await store(p);

    await processSubmission(db, id);

    const row = await lead(id);
    expect(row.name).toBe('Nombre Calculado');
    expectAnswersKept(row.answersParsed, p);
  });

  it('teléfono inválido: se conserva el original y el lead se crea', async () => {
    const p = withId(payload(), 'telefono-invalido');
    field(p, keyFor('phone')).value = '55-1234';
    const id = await store(p);

    await processSubmission(db, id);

    const row = await lead(id);
    expect(row).toMatchObject({ phone_raw: '55-1234', phone_e164: null });
    expect(JSON.parse(row.missing_fields)).toEqual([]);
    expectAnswersKept(row.answersParsed, p);
  });

  it('si el batch falla no queda nada a medias, se guarda el error y se puede reprocesar', async () => {
    const id = await store(payload());
    await env.DB.prepare(
      `CREATE TRIGGER falla_simulada BEFORE INSERT ON lead_events
       BEGIN SELECT RAISE(ABORT, 'falla simulada'); END`,
    ).run();

    const result = await processSubmission(db, id);

    expect(result).toMatchObject({ status: 'failed' });
    expect(await count('leads')).toBe(0);
    expect(await count('lead_events')).toBe(0);
    expect(await count('form_questions')).toBe(seedAssignments.length);
    const failed = await env.DB.prepare('SELECT lead_id, error FROM submissions WHERE id = ?')
      .bind(id)
      .first<{ lead_id: string | null; error: string }>();
    expect(failed?.lead_id).toBeNull();
    expect(failed?.error).toMatch(/^store_failed: .*falla simulada/);
    expect(await openAlerts()).toEqual(['processing_failed']);

    await env.DB.prepare('DROP TRIGGER falla_simulada').run();
    expect(await processSubmission(db, id)).toMatchObject({ status: 'created' });
    expect(
      await env.DB.prepare('SELECT error FROM submissions WHERE id = ?').bind(id).first(),
    ).toEqual({ error: null });
  });

  it('los logs solo llevan ids y nombres de campos', async () => {
    const p = payload();
    await processSubmission(db, await store(p));

    const texts = p.data.fields
      .flatMap((f) => [f.value, ...(f.options ?? []).map((o) => o.text)])
      .filter((v): v is string => typeof v === 'string' && v.length > 3);
    expect(logs.length).toBeGreaterThan(0);
    for (const line of logs) for (const text of texts) expect(line).not.toContain(text);
  });
});

describe('webhook, cola e interpretación (tarea 3a)', () => {
  async function sign(text: string): Promise<string> {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(env.TALLY_SIGNING_SECRET),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const mac = new Uint8Array(
      await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)),
    );
    return btoa(String.fromCharCode(...mac));
  }

  async function postWith(queue: Queue, text: string) {
    return app.request(
      'http://localhost/api/webhooks/tally',
      { method: 'POST', headers: { 'tally-signature': await sign(text) }, body: text },
      { ...env, SUBMISSIONS_QUEUE: queue },
    );
  }

  it('un envío nuevo se guarda y se encola; el consumidor crea su lead y confirma el mensaje', async () => {
    const { queue, sent } = recordingQueue();
    const p = payload();

    const res = await postWith(queue, JSON.stringify(p));
    expect(await res.json()).toEqual({ status: 'stored' });
    expect(await count('leads')).toBe(0);

    const [result] = await deliver(sent);
    expect(await count('leads')).toBe(1);
    expect(result?.explicitAcks).toEqual([result?.id]);
    expect(result?.retryMessages).toEqual([]);
    expect(logs).toContainEqual(
      expect.stringContaining(
        `"event":"queue_message","submissionId":"${p.data.submissionId}","status":"created"`,
      ),
    );
  });

  it('si la interpretación falla, el envío queda con su error, el mensaje se confirma y Tally recibió 200', async () => {
    const { queue, sent } = recordingQueue();
    await env.DB.prepare(
      `CREATE TRIGGER falla_simulada BEFORE INSERT ON lead_events
       BEGIN SELECT RAISE(ABORT, 'falla simulada'); END`,
    ).run();

    const res = await postWith(queue, JSON.stringify(payload()));
    const [result] = await deliver(sent);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'stored' });
    expect(await count('leads')).toBe(0);
    const row = await env.DB.prepare('SELECT lead_id, error FROM submissions').first<{
      lead_id: string | null;
      error: string | null;
    }>();
    expect(row?.lead_id).toBeNull();
    expect(row?.error).toMatch(/^store_failed: .*falla simulada/);
    // El cron lo vuelve a encolar; la cola no lo reintenta por su cuenta.
    expect(result?.explicitAcks).toEqual([result?.id]);
  });

  it('el mismo mensaje dos veces no duplica nada', async () => {
    const id = await store(payload());

    await deliver([{ submissionId: id }]);
    await deliver([{ submissionId: id }], 2);

    expect(await count('leads')).toBe(1);
    expect(await count('lead_events')).toBe(1);
    expect(logs).toContainEqual(
      expect.stringContaining(`"submissionId":"${id}","status":"already_processed","attempts":2`),
    );
  });

  it('un mensaje sin submissionId o de un envío que no existe se confirma sin hacer nada', async () => {
    const results = await deliver([{ otro: 'dato' }, 'texto', { submissionId: 'no-existe' }]);

    expect(results.map((r) => r.explicitAcks)).toEqual(results.map((r) => [r.id]));
    expect(await count('leads')).toBe(0);
    expect(logs.filter((line) => line.includes('"status":"invalid"'))).toHaveLength(2);
    expect(logs).toContainEqual(
      expect.stringContaining('"submissionId":"no-existe","status":"not_found"'),
    );
  });
});

describe('cron (tarea 3a)', () => {
  const NOW = new Date('2026-12-29T12:10:00.000Z');

  it(`encola hasta ${String(PENDING_BATCH_SIZE)} pendientes viejos, los sin error primero, y no procesa nada`, async () => {
    const ids: string[] = [];
    for (let i = 0; i < PENDING_BATCH_SIZE + 2; i++) {
      const second = String(i).padStart(2, '0');
      ids.push(
        await store(withId(payload(), `pendiente-${second}`), `2026-12-29T12:00:${second}.000Z`),
      );
    }
    await env.DB.prepare("UPDATE submissions SET error = 'store_failed: antes' WHERE id = ?")
      .bind(ids[0])
      .run();
    const { queue, sent } = recordingQueue();

    await enqueuePendingSubmissions(env.DB, queue, NOW);

    expect(sent).toEqual(ids.slice(1, PENDING_BATCH_SIZE + 1).map((id) => ({ submissionId: id })));
    expect(await count('leads')).toBe(0);
  });

  it(`no encola los envíos de menos de ${String(PENDING_MIN_AGE_MS / 60000)} minutos: siguen en la cola`, async () => {
    const cutoff = new Date(NOW.getTime() - PENDING_MIN_AGE_MS);
    const viejo = await store(
      withId(payload(), 'viejo'),
      new Date(cutoff.getTime() - 1).toISOString(),
    );
    await store(withId(payload(), 'reciente'), cutoff.toISOString());
    const { queue, sent } = recordingQueue();

    await enqueuePendingSubmissions(env.DB, queue, NOW);

    expect(sent).toEqual([{ submissionId: viejo }]);
  });

  it('si la cola falla, procesa uno directamente para no detener los leads', async () => {
    const primero = await store(withId(payload(), 'primero'), '2026-12-29T12:00:00.000Z');
    await store(withId(payload(), 'segundo'), '2026-12-29T12:00:01.000Z');
    const { queue } = recordingQueue({ fail: true });

    const summary = await enqueuePendingSubmissions(env.DB, queue, NOW);

    expect(summary).toEqual({ found: 2, queued: 0, processedInline: 1 });
    expect(await count('leads')).toBe(1);
    await lead(primero);
    expect(logs).toContainEqual(
      expect.stringContaining('"event":"queue_send_failed","submissionIds":"primero,segundo"'),
    );
  });

  it('el cron programado encola con su hora programada y limpia la sesión de siempre', async () => {
    const id = await store(payload(), '2026-12-29T12:00:00.000Z');
    const { queue, sent } = recordingQueue();

    await runCron(queue, NOW.getTime());

    expect(sent).toEqual([{ submissionId: id }]);
    expect(logs).toContainEqual(expect.stringContaining('"event":"auth_cleanup"'));
  });
});
