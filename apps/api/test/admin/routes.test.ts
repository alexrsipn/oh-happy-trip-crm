// Tarea 9: pantalla «Campos». Asignar una pregunta, reprocesar por lotes sin pisar nada y
// revisar avisos. Todo parte del fixture con datos inventados.

import { env } from 'cloudflare:workers';
import type {
  AlertsResponse,
  AssignFieldResponse,
  FormQuestionsResponse,
  LeadDetail,
  ReprocessResponse,
} from '@oht/shared';
import { CUSTOM_NAME_MAX, LEAD_FIELD_NAMES, REPROCESS_BATCH_SIZE } from '@oht/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newSession } from '../../src/auth/session';
import { leadIdFor, processSubmission } from '../../src/leads/process';
import { api } from '../auth/helpers';
import { setMode, snapshot } from '../mode/helpers';
import {
  FORM_ID,
  field,
  keyFor,
  payload,
  seedAssignments,
  withId,
  type FixturePayload,
} from '../leads/helpers';

const NEW_PHONE_KEY = 'question_telNuevo';
const PHONE = '+525500000000';

let admin = '';
let owner = '';
let logs: string[] = [];

async function sessionFor(id: string, role: 'owner' | 'admin'): Promise<string> {
  const session = await newSession(new Date());
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO users (id, name, email, role, created_at) VALUES (?, ?, ?, ?, ?)`,
    ).bind(id, `Usuario ${role}`, `${id}@example.com`, role, session.createdAt),
    env.DB.prepare(
      'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    ).bind(session.tokenHash, id, session.createdAt, session.expiresAt),
  ]);
  return session.token;
}

beforeEach(async () => {
  await env.DB.batch([
    ...[
      'submissions',
      'lead_events',
      'leads',
      'form_questions',
      'system_alerts',
      'sessions',
      'users',
    ].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
    ...seedAssignments.map(([key, target]) =>
      env.DB.prepare(
        `INSERT INTO form_questions (form_id, question_key, label, type, field, first_seen_at, last_seen_at)
         VALUES (?, ?, 'asignada', 'INPUT_TEXT', ?, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
      ).bind(FORM_ID, key, target),
    ),
  ]);
  admin = await sessionFor('u-admin', 'admin');
  owner = await sessionFor('u-owner', 'owner');
  logs = [];
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    logs.push(args.map(String).join(' '));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Un envío con la pregunta del teléfono rehecha: llave nueva, sin asignar. */
function redone(id: string): FixturePayload {
  const p = withId(payload(), id);
  field(p, keyFor('phone')).key = NEW_PHONE_KEY;
  return p;
}

async function store(p: FixturePayload): Promise<string> {
  await env.DB.prepare(
    `INSERT INTO submissions (id, source, form_id, submitted_at, received_at, payload)
     VALUES (?, 'tally', ?, ?, '2026-12-29T12:00:00.000Z', ?)`,
  )
    .bind(p.data.submissionId, p.data.formId, p.data.createdAt, JSON.stringify(p))
    .run();
  return p.data.submissionId;
}

async function arrive(p: FixturePayload): Promise<string> {
  const id = await store(p);
  await processSubmission(env.DB, id);
  return id;
}

const assign = (key: string, body: unknown, cookie = admin) =>
  api(`/api/admin/questions/${FORM_ID}/${key}`, { method: 'PUT', body, cookie });

async function reprocessAll(target = 'phone'): Promise<ReprocessResponse[]> {
  const batches: ReprocessResponse[] = [];
  let cursor: string | null = null;
  do {
    const res = await api('/api/admin/reprocess', {
      body: { formId: FORM_ID, field: target, cursor },
      cookie: admin,
    });
    expect(res.status).toBe(200);
    const batch = await res.json<ReprocessResponse>();
    batches.push(batch);
    cursor = batch.nextCursor;
  } while (cursor);
  return batches;
}

async function leadRow(submissionId: string) {
  return env.DB.prepare('SELECT * FROM leads WHERE id = ?').bind(leadIdFor(submissionId)).first<{
    name: string | null;
    phone_raw: string | null;
    phone_e164: string | null;
    status: string;
    notes: string;
    missing_fields: string;
    version: number;
  }>();
}

async function openAlerts(): Promise<string[]> {
  const { results } = await env.DB.prepare(
    'SELECT dedupe_key FROM system_alerts WHERE resolved_at IS NULL ORDER BY dedupe_key',
  ).all<{ dedupe_key: string }>();
  return results.map((r) => r.dedupe_key);
}

describe('acceso', () => {
  it('sin sesión 401; con la dueña 403; con admin 200', async () => {
    expect((await api('/api/admin/questions', { method: 'GET' })).status).toBe(401);
    expect((await api('/api/admin/questions', { method: 'GET', cookie: owner })).status).toBe(403);
    expect((await api('/api/admin/alerts', { method: 'GET', cookie: owner })).status).toBe(403);
    expect((await assign(NEW_PHONE_KEY, { field: 'phone', previous: null }, owner)).status).toBe(
      403,
    );
    const res = await api('/api/admin/questions', { method: 'GET', cookie: admin });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });
});

describe('preguntas', () => {
  it('lista las preguntas vistas con su texto, última vez y campo', async () => {
    await arrive(redone('lista'));
    const res = await api('/api/admin/questions', { method: 'GET', cookie: admin });
    const { questions } = await res.json<FormQuestionsResponse>();
    const nueva = questions.find((q) => q.key === NEW_PHONE_KEY);
    expect(nueva).toMatchObject({ formId: FORM_ID, field: null });
    expect(nueva?.label).toBe(field(payload(), keyFor('phone')).label);
    const seen = questions.map((q) => q.lastSeenAt);
    expect(seen).toEqual([...seen].sort().reverse());
    expect(questions.find((q) => q.key === keyFor('name'))?.field).toBe('name');
  });

  it('asignar con un campo anterior que ya cambió responde 409 y no cambia nada', async () => {
    await arrive(redone('conflicto'));
    const res = await assign(NEW_PHONE_KEY, { field: 'phone', previous: 'email' });
    expect(res.status).toBe(409);
    const row = await env.DB.prepare(
      'SELECT field FROM form_questions WHERE form_id = ? AND question_key = ?',
    )
      .bind(FORM_ID, NEW_PHONE_KEY)
      .first<{ field: string | null }>();
    expect(row?.field).toBeNull();
    expect(await openAlerts()).toEqual([`unmapped_field:${FORM_ID}:phone`]);
  });

  it('rechaza campos desconocidos y preguntas que no existen', async () => {
    expect((await assign(NEW_PHONE_KEY, { field: 'password', previous: null })).status).toBe(400);
    expect((await assign(NEW_PHONE_KEY, 'phone')).status).toBe(400);
    expect((await assign('question_noExiste', { field: 'phone', previous: null })).status).toBe(
      404,
    );
  });

  it('quitar el campo responde sin pendientes', async () => {
    const res = await assign(keyFor('channel'), { field: null, previous: 'channel' });
    expect(res.status).toBe(200);
    expect(await res.json<AssignFieldResponse>()).toMatchObject({
      question: { field: null },
      pending: 0,
    });
  });
});

describe('aceptación: pregunta del teléfono rehecha', () => {
  it('el lead entra con aviso y, al asignar la pregunta nueva, aparece su teléfono', async () => {
    const id = await arrive(redone('rehecha'));
    expect((await leadRow(id))?.phone_raw).toBeNull();
    expect(await openAlerts()).toEqual([`unmapped_field:${FORM_ID}:phone`]);

    const res = await assign(NEW_PHONE_KEY, { field: 'phone', previous: null });
    expect(res.status).toBe(200);
    expect(await res.json<AssignFieldResponse>()).toMatchObject({
      question: { key: NEW_PHONE_KEY, field: 'phone' },
      pending: 1,
    });
    // El aviso se cierra al asignar, en la misma operación.
    expect(await openAlerts()).toEqual([]);

    const [batch] = await reprocessAll();
    expect(batch).toEqual({ processed: 1, filled: 1, created: 0, failed: 0, nextCursor: null });

    const row = await leadRow(id);
    expect(row?.phone_raw).toBe(PHONE);
    expect(row?.phone_e164).toBe(PHONE);
    expect(JSON.parse(row?.missing_fields ?? '')).toEqual([]);
    const event = await env.DB.prepare(
      `SELECT type, user_id, from_status, to_status, data FROM lead_events
        WHERE lead_id = ? AND type = 'fields_filled'`,
    )
      .bind(leadIdFor(id))
      .first<{ type: string; user_id: string | null; data: string }>();
    expect(event).toMatchObject({ type: 'fields_filled', user_id: null });
    expect(JSON.parse(event?.data ?? '')).toEqual({ submissionId: id, fields: ['phone'] });
  });

  it('no pisa estado, notas ni un dato que ya tiene valor', async () => {
    const id = await arrive(redone('sin-pisar'));
    await env.DB.prepare(
      `UPDATE leads SET status = 'contactado', notes = 'Nota de prueba', name = 'Nombre Corregido',
              version = version + 1 WHERE id = ?`,
    )
      .bind(leadIdFor(id))
      .run();

    await assign(NEW_PHONE_KEY, { field: 'phone', previous: null });
    await reprocessAll();

    const row = await leadRow(id);
    expect(row).toMatchObject({
      status: 'contactado',
      notes: 'Nota de prueba',
      name: 'Nombre Corregido',
      phone_raw: PHONE,
      version: 3,
    });
  });

  it('no cambia un dato corregido a mano ni llena uno que alguien borró', async () => {
    const id = await arrive(redone('a-mano'));
    await setMode('app');
    const res = await api(`/api/leads/${leadIdFor(id)}`, {
      method: 'PATCH',
      body: {
        requestId: crypto.randomUUID(),
        version: 1,
        changes: { name: 'Nombre Corregido', email: null },
      },
      cookie: owner,
    });
    await setMode('hoja');
    expect(res.status).toBe(200);
    const sent = await env.DB.prepare('SELECT payload FROM submissions WHERE id = ?')
      .bind(id)
      .first();

    // El correo está vacío porque alguien lo borró: ni se cuenta ni se llena.
    const assigned = await assign(keyFor('email'), { field: 'email', previous: 'email' });
    expect((await assigned.json<AssignFieldResponse>()).pending).toBe(0);
    await assign(NEW_PHONE_KEY, { field: 'phone', previous: null });
    await reprocessAll();

    expect(await leadRow(id)).toMatchObject({
      name: 'Nombre Corregido',
      email: null,
      phone_raw: PHONE,
      version: 3,
    });
    expect(
      await env.DB.prepare('SELECT payload FROM submissions WHERE id = ?').bind(id).first(),
    ).toEqual(sent);
  });

  it('recorre los envíos por lotes; repetirlo no cambia nada; un envío sin lead se crea', async () => {
    const total = REPROCESS_BATCH_SIZE * 2 + 5;
    for (let i = 0; i < total - 1; i++) {
      await arrive(redone(`lote-${String(i).padStart(3, '0')}`));
    }
    const unprocessed = await store(redone('lote-sin-lead'));

    const res = await assign(NEW_PHONE_KEY, { field: 'phone', previous: null });
    expect((await res.json<AssignFieldResponse>()).pending).toBe(total);

    const batches = await reprocessAll();
    expect(batches.map((b) => b.processed)).toEqual([20, 20, 5]);
    expect(batches.reduce((n, b) => n + b.filled, 0)).toBe(total - 1);
    expect(batches.reduce((n, b) => n + b.created, 0)).toBe(1);
    expect((await leadRow(unprocessed))?.phone_raw).toBe(PHONE);

    // Ya no queda nada por completar.
    const again = await reprocessAll();
    expect(again).toEqual([{ processed: 0, filled: 0, created: 0, failed: 0, nextCursor: null }]);
    const events = await env.DB.prepare(
      "SELECT count(*) AS n FROM lead_events WHERE type = 'fields_filled'",
    ).first<{ n: number }>();
    expect(events?.n).toBe(total - 1);
  });

  it('un envío que no trae la pregunta se revisa y no cambia', async () => {
    const p = withId(payload(), 'sin-telefono');
    p.data.fields = p.data.fields.filter((f) => f.key !== keyFor('phone'));
    const id = await arrive(p);
    await arrive(redone('otro'));
    await assign(NEW_PHONE_KEY, { field: 'phone', previous: null });

    const [batch] = await reprocessAll();
    expect(batch).toMatchObject({ processed: 2, filled: 1 });
    expect((await leadRow(id))?.version).toBe(1);
  });

  it('rechaza un lote mal formado', async () => {
    for (const body of [
      { formId: FORM_ID, field: 'notes', cursor: null },
      { formId: 'mal id', field: 'phone', cursor: null },
      { formId: FORM_ID, field: 'phone', cursor: 3 },
    ]) {
      const res = await api('/api/admin/reprocess', { body, cookie: admin });
      expect(res.status).toBe(400);
    }
  });

  it('los logs solo llevan ids y nombres de campos', async () => {
    const p = redone('logs');
    await arrive(p);
    await assign(NEW_PHONE_KEY, { field: 'phone', previous: null });
    await reprocessAll();

    const text = logs.join('\n');
    expect(text).toContain('admin_question_assigned');
    expect(text).toContain('reprocess_batch');
    expect(text).not.toContain('5500000000');
    const name = field(p, keyFor('name')).value;
    expect(typeof name === 'string' && text.includes(name)).toBe(false);
  });
});

describe('nombres propios (fase 2, tarea 9)', () => {
  const NEW_KEY = 'question_nueva';
  const NEW_LABEL = '¿Viajan con mascota?';

  /** Un envío con una pregunta que se acaba de agregar en Tally. */
  function withNew(id: string, formId = FORM_ID): FixturePayload {
    const p = withId(payload(), id);
    p.data.formId = formId;
    p.data.fields.push({ key: NEW_KEY, label: NEW_LABEL, type: 'INPUT_TEXT', value: 'Un perro' });
    return p;
  }

  const name = (key: string, customName: unknown, previousName: string | null = null) =>
    assign(key, { field: null, customName, previous: null, previousName });

  async function saved(key: string, formId = FORM_ID) {
    return env.DB.prepare(
      'SELECT field, custom_name FROM form_questions WHERE form_id = ? AND question_key = ?',
    )
      .bind(formId, key)
      .first<{ field: string | null; custom_name: string | null }>();
  }

  async function answer(submissionId: string, label = NEW_LABEL) {
    const res = await api(`/api/leads/${leadIdFor(submissionId)}`, {
      method: 'GET',
      cookie: admin,
    });
    const lead = await res.json<LeadDetail>();
    return lead.answers.find((a) => a.label === label);
  }

  it('aceptación: una pregunta nueva se nombra y se renombra sin tocar ningún dato guardado', async () => {
    const before = await arrive(withNew('antes'));
    const after = await arrive(withNew('despues'));
    const untouched = await snapshot();
    expect(await answer(before)).toEqual({ label: NEW_LABEL, name: null, value: 'Un perro' });

    const res = await name(NEW_KEY, '  Viaja   con mascota ');
    expect(res.status).toBe(200);
    expect(await res.json<AssignFieldResponse>()).toMatchObject({
      question: { key: NEW_KEY, label: NEW_LABEL, field: null, customName: 'Viaja con mascota' },
      pending: 0,
    });
    for (const id of [before, after]) {
      expect(await answer(id)).toEqual({
        label: NEW_LABEL,
        name: 'Viaja con mascota',
        value: 'Un perro',
      });
    }

    expect((await name(NEW_KEY, 'Mascotas', 'Viaja con mascota')).status).toBe(200);
    for (const id of [before, after]) expect((await answer(id))?.name).toBe('Mascotas');

    // Clientes, historial, envíos y marcas de abierto: idénticos.
    expect(await snapshot()).toBe(untouched);
  });

  it('un envío posterior conserva el nombre, también si la pregunta cambió de texto', async () => {
    await arrive(withNew('uno'));
    await name(NEW_KEY, 'Mascotas');
    const p = withNew('dos');
    field(p, NEW_KEY).label = '¿Llevan mascota?';
    const id = await arrive(p);
    expect(await saved(NEW_KEY)).toEqual({ field: null, custom_name: 'Mascotas' });
    expect((await answer(id, '¿Llevan mascota?'))?.name).toBe('Mascotas');
  });

  it('varias preguntas comparten un nombre, y el nombre es de su formulario', async () => {
    const other = 'otro-formulario';
    const id = await arrive(withNew('propio'));
    const foreign = await arrive(withNew('ajeno', other));
    const sharing = payload().data.fields.find((f) => f.type === 'TEXTAREA' && f.value !== null);
    expect((await name(NEW_KEY, 'Extras')).status).toBe(200);
    expect((await name(sharing?.key ?? '', 'Extras')).status).toBe(200);
    expect((await answer(id))?.name).toBe('Extras');
    expect((await answer(id, sharing?.label))?.name).toBe('Extras');
    // La misma llave en otro formulario sigue sin nombre.
    expect(await saved(NEW_KEY, other)).toEqual({ field: null, custom_name: null });
    expect((await answer(foreign))?.name).toBeNull();
  });

  it('una pregunta con campo lleva en el detalle el nombre del campo', async () => {
    const id = await arrive(withNew('con-campo'));
    const label = field(payload(), keyFor('start_date')).label;
    expect((await answer(id, label))?.name).toBe(LEAD_FIELD_NAMES.start_date);
  });

  it('los clientes de la hoja conservan sus encabezados', async () => {
    await arrive(withNew('con-nombre'));
    await name(NEW_KEY, 'Mascotas');
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO leads (id, origin, status_changed_at, created_at, updated_at, answers)
         VALUES ('sheet_1', 'import', ?1, ?1, ?1, ?2)`,
      ).bind(
        '2026-12-01T00:00:00.000Z',
        JSON.stringify([{ key: null, label: NEW_LABEL, type: 'SHEET', value: 'No' }]),
      ),
      env.DB.prepare(
        `INSERT INTO submissions (id, source, form_id, submitted_at, received_at, payload, lead_id)
         VALUES ('fila-1', 'sheet', NULL, ?1, ?1, '{}', 'sheet_1')`,
      ).bind('2026-12-01T00:00:00.000Z'),
    ]);
    const res = await api('/api/leads/sheet_1', { method: 'GET', cookie: admin });
    expect((await res.json<LeadDetail>()).answers).toEqual([
      { label: NEW_LABEL, name: null, value: 'No' },
    ]);
  });

  it('campo y nombre se reemplazan uno al otro; «Sin campo» quita los dos', async () => {
    await arrive(redone('reemplazo'));
    await name(NEW_PHONE_KEY, 'Otro contacto');
    // El aviso de que falta el teléfono sigue abierto: un nombre no lo llena.
    expect(await openAlerts()).toEqual([`unmapped_field:${FORM_ID}:phone`]);

    const toField = await assign(NEW_PHONE_KEY, {
      field: 'phone',
      customName: null,
      previous: null,
      previousName: 'Otro contacto',
    });
    expect(await toField.json<AssignFieldResponse>()).toMatchObject({
      question: { field: 'phone', customName: null },
      pending: 1,
    });
    expect(await openAlerts()).toEqual([]);

    const toName = await assign(NEW_PHONE_KEY, {
      field: null,
      customName: 'Otro contacto',
      previous: 'phone',
      previousName: null,
    });
    expect(toName.status).toBe(200);
    expect(await saved(NEW_PHONE_KEY)).toEqual({ field: null, custom_name: 'Otro contacto' });

    expect((await name(NEW_PHONE_KEY, null, 'Otro contacto')).status).toBe(200);
    expect(await saved(NEW_PHONE_KEY)).toEqual({ field: null, custom_name: null });
  });

  it('si otra sesión ya cambió el nombre, 409 y no cambia nada', async () => {
    await arrive(withNew('choque'));
    await name(NEW_KEY, 'Mascotas');
    expect((await name(NEW_KEY, 'Animales')).status).toBe(409);
    expect((await name(NEW_KEY, 'Animales', 'Perros')).status).toBe(409);
    // Una web anterior no manda los nombres: no puede quitar uno que no vio.
    expect((await assign(NEW_KEY, { field: 'email', previous: null })).status).toBe(409);
    expect(await saved(NEW_KEY)).toEqual({ field: null, custom_name: 'Mascotas' });
  });

  it('si la versión anterior dejó campo y nombre, manda el campo y se puede corregir', async () => {
    await arrive(withNew('los-dos'));
    await name(NEW_KEY, 'Mascotas');
    await env.DB.prepare("UPDATE form_questions SET field = 'channel' WHERE question_key = ?")
      .bind(NEW_KEY)
      .run();
    const res = await api('/api/admin/questions', { method: 'GET', cookie: admin });
    const { questions } = await res.json<FormQuestionsResponse>();
    expect(questions.find((q) => q.key === NEW_KEY)).toMatchObject({
      field: 'channel',
      customName: null,
    });
    expect((await assign(NEW_KEY, { field: null, previous: 'channel' })).status).toBe(200);
    expect(await saved(NEW_KEY)).toEqual({ field: null, custom_name: null });
  });

  it('rechaza el nombre de un campo de la app y los que no sirven', async () => {
    await arrive(withNew('rechazos'));
    for (const reserved of ['Teléfono', ' telefono ', 'CÓMO SE ENTERÓ', 'fecha  de inicio']) {
      const res = await name(NEW_KEY, reserved);
      expect(res.status, reserved).toBe(400);
      expect(await res.json()).toEqual({ error: 'reserved_name' });
    }
    for (const bad of ['', '   ', '¿?', 7, ['Edades'], 'x'.repeat(CUSTOM_NAME_MAX + 1)]) {
      const res = await name(NEW_KEY, bad);
      expect(res.status, String(bad)).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_request' });
    }
    const both = await assign(NEW_KEY, { field: 'email', customName: 'Mascotas', previous: null });
    expect(both.status).toBe(400);
    expect(await saved(NEW_KEY)).toEqual({ field: null, custom_name: null });
    expect((await name(NEW_KEY, 'x'.repeat(CUSTOM_NAME_MAX))).status).toBe(200);
  });

  it('solo admin pone nombres, también en modo app, y el log no lleva el texto', async () => {
    await arrive(withNew('permisos'));
    const body = { field: null, customName: 'Mascotas', previous: null, previousName: null };
    expect((await assign(NEW_KEY, body, owner)).status).toBe(403);
    await setMode('app');
    expect((await assign(NEW_KEY, body)).status).toBe(200);
    await setMode('hoja');
    const text = logs.join('\n');
    expect(text).toContain('"named":true');
    expect(text).not.toContain('Mascotas');
  });
});

describe('avisos', () => {
  it('lista los abiertos y «Resuelto» los cierra', async () => {
    await env.DB.prepare(
      `INSERT INTO system_alerts (id, dedupe_key, message, created_at)
       VALUES ('a1', 'unknown_destination:Lugar Inventado', 'Destino sin catálogo', '2026-12-28T00:00:00.000Z'),
              ('a2', 'processing_failed', 'Hay envíos sin procesar', '2026-12-29T00:00:00.000Z')`,
    ).run();

    const list = async () =>
      (
        await (
          await api('/api/admin/alerts', { method: 'GET', cookie: admin })
        ).json<AlertsResponse>()
      ).alerts.map((a) => a.id);
    expect(await list()).toEqual(['a2', 'a1']);

    const res = await api('/api/admin/alerts/a1/resolve', { cookie: admin });
    expect(res.status).toBe(204);
    expect(await list()).toEqual(['a2']);
    expect((await api('/api/admin/alerts/a1/resolve', { cookie: admin })).status).toBe(404);
    expect((await api('/api/admin/alerts/a2/resolve', { cookie: owner })).status).toBe(403);
  });
});
