// Fase 2, tarea 5: abrir WhatsApp y corregir el teléfono. Datos inventados.

import { env } from 'cloudflare:workers';
import {
  LEAD_STATUSES,
  type LeadChangeResponse,
  type LeadConflictResponse,
  type LeadDetail,
} from '@oht/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../auth/helpers';
import { insertLead, sessionFor, setMode, snapshot } from '../mode/helpers';

const SINCE = '2026-12-30T12:00:00.000Z';
const LEAD = 'tally_contacto';

let owner = '';
let admin = '';
let logs: string[] = [];

beforeEach(async () => {
  await env.DB.batch(
    ['lead_reads', 'lead_events', 'submissions', 'leads', 'sessions', 'users'].map((t) =>
      env.DB.prepare(`DELETE FROM ${t}`),
    ),
  );
  owner = await sessionFor('u-owner', 'owner');
  admin = await sessionFor('u-admin', 'admin');
  await setMode('app');
  logs = [];
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    logs.push(args.map(String).join(' '));
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await setMode('hoja');
});

const uuid = () => crypto.randomUUID();
const open = (body: Record<string, unknown> = {}, { cookie = owner, id = LEAD } = {}) =>
  api(`/api/leads/${id}/whatsapp`, {
    body: { requestId: uuid(), template: 'confirmar', edited: false, ...body },
    cookie,
  });
const undo = (eventId: string) =>
  api(`/api/leads/${LEAD}/undo`, { body: { requestId: uuid(), eventId }, cookie: owner });
const fix = (body: Record<string, unknown> = {}, { cookie = owner, id = LEAD } = {}) =>
  api(`/api/leads/${id}/phone`, {
    method: 'PUT',
    body: { requestId: uuid(), version: 1, phone: '55 5555 0199', ...body },
    cookie,
  });
const leadOf = async (res: Response) => (await res.json<LeadChangeResponse>()).lead;
const detail = async () =>
  (await api(`/api/leads/${LEAD}`, { method: 'GET', cookie: owner })).json<LeadDetail>();
const column = async (name: string) =>
  (
    await env.DB.prepare(`SELECT ${name} AS v FROM leads WHERE id = ?`)
      .bind(LEAD)
      .first<{ v: unknown }>()
  )?.v;

describe('abrir WhatsApp', () => {
  it('desde Nuevo pasa a Contactado con un solo evento, y Deshacer lo regresa', async () => {
    await insertLead(LEAD, { status: 'nuevo', status_changed_at: SINCE });
    const requestId = uuid();
    const res = await open({ requestId, edited: true });
    expect(res.status).toBe(200);
    const lead = await leadOf(res);
    expect(lead).toMatchObject({ status: 'contactado', version: 2 });
    expect(lead.events).toHaveLength(1);
    expect(lead.events[0]).toMatchObject({
      id: requestId,
      type: 'status_changed',
      fromStatus: 'nuevo',
      toStatus: 'contactado',
      whatsapp: { template: 'Confirmar datos', edited: true },
    });
    expect(await column('status_changed_at')).not.toBe(SINCE);

    const back = await undo(requestId);
    expect(back.status).toBe(200);
    expect(await leadOf(back)).toMatchObject({ status: 'nuevo', version: 3 });
    expect(await column('status_changed_at')).toBe(SINCE);
    // Deshacer no borra que se abrió WhatsApp.
    expect((await detail()).events.map((e) => e.type)).toEqual(['status_undone', 'status_changed']);
  });

  it('en los demás estados solo queda el registro: ni estado ni versión', async () => {
    for (const { id: status } of LEAD_STATUSES.filter((s) => s.id !== 'nuevo')) {
      const id = `tally_${status}`;
      await insertLead(id, { status, status_changed_at: SINCE });
      const lead = await leadOf(await open({ template: 'seguimiento' }, { id }));
      expect(lead, status).toMatchObject({ status, version: 1 });
      expect(lead.events, status).toHaveLength(1);
      expect(lead.events[0], status).toMatchObject({
        type: 'whatsapp_opened',
        fromStatus: null,
        toStatus: null,
        whatsapp: { template: 'Dar seguimiento', edited: false },
      });
    }
  });

  it('no invalida el Deshacer de un cambio anterior', async () => {
    await insertLead(LEAD, { status: 'por_cotizar' });
    const requestId = uuid();
    await api(`/api/leads/${LEAD}/actions`, {
      body: { requestId, version: 1, action: 'quoted' },
      cookie: owner,
    });
    expect((await open()).status).toBe(200);
    expect(await leadOf(await undo(requestId))).toMatchObject({ status: 'por_cotizar' });
  });

  it('repetir la petición, seguida o a la vez, no duplica nada', async () => {
    for (const status of ['nuevo', 'contactado']) {
      const id = `tally_doble_${status}`;
      await insertLead(id, { status });
      const requestId = uuid();
      const all = await Promise.all([1, 2, 3].map(() => open({ requestId }, { id })));
      expect(all.map((r) => r.status)).toEqual([200, 200, 200]);
      const last = await leadOf(await open({ requestId }, { id }));
      expect(last.events).toHaveLength(1);
      expect(last).toMatchObject({ status: 'contactado', version: status === 'nuevo' ? 2 : 1 });
    }
  });

  it('un reintento que llega después de Deshacer no vuelve a marcar Contactado', async () => {
    await insertLead(LEAD, { status: 'nuevo' });
    const requestId = uuid();
    await open({ requestId });
    await undo(requestId);
    const late = await open({ requestId });
    expect(late.status).toBe(200);
    expect(await leadOf(late)).toMatchObject({ status: 'nuevo', version: 3 });
  });

  it('si otra persona ya lo movió, no lo regresa a Contactado: solo lo registra', async () => {
    await insertLead(LEAD, { status: 'nuevo' });
    await api(`/api/leads/${LEAD}/actions`, {
      body: { requestId: uuid(), version: 1, action: 'confirmed' },
      cookie: admin,
    });
    const lead = await leadOf(await open());
    expect(lead).toMatchObject({ status: 'por_cotizar', version: 2 });
    expect(lead.events[0]?.type).toBe('whatsapp_opened');
  });

  it('el historial conserva el nombre que tenía la plantilla', async () => {
    await insertLead(LEAD, { status: 'contactado' });
    await open();
    const rename = (name: string) =>
      env.DB.prepare("UPDATE message_templates SET name = ? WHERE id = 'confirmar'")
        .bind(name)
        .run();
    await rename('Otro nombre');
    try {
      expect((await detail()).events[0]?.whatsapp?.template).toBe('Confirmar datos');
    } finally {
      await rename('Confirmar datos');
    }
  });

  it('rechaza lo que no es válido y lo que no existe, sin escribir', async () => {
    await insertLead(LEAD, { status: 'nuevo' });
    await insertLead('tally_otro', { status: 'nuevo' });
    const before = await snapshot();
    for (const bad of [
      { requestId: 'x' },
      { template: 'inventada' },
      { template: undefined },
      { edited: 'true' },
    ]) {
      expect((await open(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await open({}, { id: 'tally_no_existe' })).status).toBe(404);
    expect((await open({}, { cookie: '' })).status).toBe(401);
    await setMode('hoja');
    expect((await open()).status).toBe(409);
    await setMode('app');
    expect(await snapshot()).toBe(before);

    // Un id ya usado no sirve para otro cliente ni para otra plantilla.
    const requestId = uuid();
    await open({ requestId });
    expect((await open({ requestId }, { id: 'tally_otro' })).status).toBe(400);
    expect((await open({ requestId, template: 'apertura' })).status).toBe(400);
  });
});

describe('corregir el teléfono', () => {
  const bad = { status: 'nuevo', phone_raw: '55-123 (casa)', missing_fields: '["phone","name"]' };

  it('reemplaza el que se ve, deja evento sin números y ya se puede escribir', async () => {
    await insertLead(LEAD, bad);
    expect(await detail()).toMatchObject({ phone: '55-123 (casa)', phoneE164: null });
    const res = await fix({ phone: ' 55 5555 0199 ' });
    expect(res.status).toBe(200);
    expect(await leadOf(res)).toMatchObject({
      phone: '55 5555 0199',
      phoneE164: '+525555550199',
      version: 2,
      missingFields: ['name'],
      events: [{ type: 'phone_corrected', fromStatus: null, toStatus: null }],
    });
    const { results } = await env.DB.prepare('SELECT data FROM lead_events').all();
    expect(JSON.stringify(results)).not.toMatch(/5555|123/);
    expect(logs.join('\n')).not.toMatch(/5555|123 \(casa/);
  });

  it('no guarda uno al que no se pueda escribir', async () => {
    await insertLead(LEAD, bad);
    const before = await snapshot();
    for (const phone of ['123', 'casa', '+52 55 1234', '55 5555 01999999999999']) {
      const res = await fix({ phone });
      expect(res.status, phone).toBe(422);
      expect(await res.json()).toEqual({ error: 'invalid_phone' });
    }
    for (const body of [{ phone: ' ' }, { phone: 5 }, { version: 0 }, { phone: '1'.repeat(41) }]) {
      expect((await fix(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await fix({}, { id: 'tally_no_existe' })).status).toBe(404);
    await setMode('hoja');
    expect((await fix()).status).toBe(409);
    await setMode('app');
    expect(await snapshot()).toBe(before);
  });

  it('dos personas no se pisan y repetir no duplica', async () => {
    await insertLead(LEAD, bad);
    const requestId = uuid();
    expect((await fix({ requestId })).status).toBe(200);
    expect((await fix({ requestId })).status).toBe(200);
    const late = await fix({ phone: '55 5555 0188' }, { cookie: admin });
    expect(late.status).toBe(409);
    const conflict = await late.json<LeadConflictResponse>();
    expect(conflict).toMatchObject({ error: 'conflict', lead: { phone: '55 5555 0199' } });
    expect(conflict.lead.events).toHaveLength(1);
  });
});
