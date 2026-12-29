// Aceptación de la tarea 5: pregunta agregada, renombrada, borrada y rehecha; opción nueva;
// destino nuevo; varias preguntas para un mismo campo; teléfono inválido. En todas, el lead
// se crea y sus respuestas se conservan. Todos los datos son inventados.

import {
  createExecutionContext,
  createScheduledController,
  waitOnExecutionContext,
} from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LeadAnswer } from '../../src/db/schema';
import worker from '../../src/index';
import { createDb } from '../../src/db/client';
import { leadIdFor, PENDING_BATCH_SIZE, processSubmission } from '../../src/leads/process';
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

const db = createDb(env.DB);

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

    expect(await processSubmission(db, id)).toEqual({ status: 'created', leadId: leadIdFor(id) });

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

describe('webhook + interpretación', () => {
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

  it('un envío nuevo crea su lead al momento', async () => {
    const body = JSON.stringify(payload());

    const res = await exports.default.fetch('http://localhost/api/webhooks/tally', {
      method: 'POST',
      headers: { 'tally-signature': await sign(body) },
      body,
    });

    expect(res.status).toBe(200);
    expect(await count('leads')).toBe(1);
  });

  it('si la interpretación falla, el envío queda guardado con su error y Tally recibe 200', async () => {
    await env.DB.prepare(
      `CREATE TRIGGER falla_simulada BEFORE INSERT ON lead_events
       BEGIN SELECT RAISE(ABORT, 'falla simulada'); END`,
    ).run();
    const body = JSON.stringify(payload());

    const res = await exports.default.fetch('http://localhost/api/webhooks/tally', {
      method: 'POST',
      headers: { 'tally-signature': await sign(body) },
      body,
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'stored' });
    expect(await count('submissions')).toBe(1);
    expect(await count('leads')).toBe(0);
  });
});

describe('cron', () => {
  it(`procesa hasta ${String(PENDING_BATCH_SIZE)} pendientes por corrida, los sin error primero`, async () => {
    const ids: string[] = [];
    for (let i = 0; i < 7; i++) {
      ids.push(
        await store(
          withId(payload(), `pendiente-${String(i)}`),
          `2026-12-29T12:00:0${String(i)}.000Z`,
        ),
      );
    }
    await env.DB.prepare("UPDATE submissions SET error = 'store_failed: antes' WHERE id = ?")
      .bind(ids[0])
      .run();

    const ctx = createExecutionContext();
    worker.scheduled(createScheduledController({ cron: '*/10 * * * *' }), env, ctx);
    await waitOnExecutionContext(ctx);

    expect(await count('leads')).toBe(PENDING_BATCH_SIZE);
    const { results } = await env.DB.prepare(
      'SELECT id FROM submissions WHERE lead_id IS NULL ORDER BY id',
    ).all<{ id: string }>();
    expect(results.map((r) => r.id)).toEqual(['pendiente-0', 'pendiente-6']);
  });
});
