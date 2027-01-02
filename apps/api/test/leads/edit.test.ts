// Fase 2, tarea 6: editar, próximo contacto y Volver a escribir. Datos inventados.

import { env } from 'cloudflare:workers';
import {
  addDays,
  businessDate,
  DESTINATIONS,
  type LeadChangeResponse,
  type LeadConflictResponse,
  type LeadListResponse,
  type LeadSummary,
} from '@oht/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseEdit } from '../../src/leads/edit';
import { api } from '../auth/helpers';
import { insertLead, sessionFor, setMode, snapshot } from '../mode/helpers';

const LEAD = 'tally_edicion';
const uuid = () => crypto.randomUUID();
const today = () => businessDate(new Date());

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

const edit = (
  changes: Record<string, unknown>,
  { cookie = owner, id = LEAD, requestId = uuid(), version = 1 } = {},
) => api(`/api/leads/${id}`, { method: 'PATCH', body: { requestId, version, changes }, cookie });
const leadOf = async (res: Response) => (await res.json<LeadChangeResponse>()).lead;
const row = () => env.DB.prepare('SELECT * FROM leads WHERE id = ?').bind(LEAD).first();

describe('PATCH /api/leads/:id', () => {
  it('guarda cada dato, su versión normalizada y un evento sin valores', async () => {
    const answers = '[{"key":"q","label":"Nombre","type":"INPUT_TEXT","value":"Como llegó"}]';
    await insertLead(LEAD, { answers, missing_fields: '["phone","destination","start_date"]' });
    const res = await edit({
      name: '  Paola Inventada ',
      phone: '55 5555 0199',
      email: 'Paola@Example.com',
      destination: 'Disney World, FL',
      start_date: '2027-07-10',
      end_date: '2027-07-15',
      party_size: 4,
      budget: '5,000 USD',
      channel: 'Instagram',
      priority: 'alta',
      notes: 'Quiere\ndos cuartos 🏰',
    });
    expect(res.status).toBe(200);
    expect(await leadOf(res)).toMatchObject({
      name: 'Paola Inventada',
      phone: '55 5555 0199',
      phoneE164: '+525555550199',
      email: 'paola@example.com',
      destination: 'Disney World, FL',
      startDate: '2027-07-10',
      endDate: '2027-07-15',
      partySize: 4,
      budget: '5,000 USD',
      channel: 'Instagram',
      priority: 'alta',
      notes: 'Quiere\ndos cuartos 🏰',
      missingFields: [],
      version: 2,
      status: 'nuevo',
    });
    expect(await row()).toMatchObject({ destination_id: 'disney_world', answers });
    const { results } = await env.DB.prepare('SELECT * FROM lead_events').all();
    expect(results).toHaveLength(1);
    expect(`${JSON.stringify(results)}${logs.join()}`).not.toMatch(/Paola|5555|cuartos|Instagram/);
  });

  it('borrar un dato lo deja vacío y lo cuenta como faltante', async () => {
    await insertLead(LEAD, {
      phone_raw: '5555550199',
      phone_e164: '+525555550199',
      destination_raw: 'Disney Cruise',
      destination_id: 'disney_cruise',
      start_date: '2027-07-10',
    });
    const lead = await leadOf(await edit({ phone: ' ', destination: null }));
    expect(lead).toMatchObject({ phone: null, phoneE164: null, destination: null });
    expect(lead.missingFields).toEqual(['phone', 'destination']);
    expect((await row())?.['destination_id']).toBeNull();
  });

  it('rechaza lo que no es válido sin escribir', async () => {
    await insertLead(LEAD, { start_date: '2027-07-10' });
    const before = await snapshot();
    const bad: Record<string, unknown>[] = [
      {},
      { status: 'perdido' },
      { answers: '[]' },
      { name: 5 },
      { name: 'x'.repeat(201) },
      { email: 'sin arroba' },
      { start_date: '2027-02-30' },
      { end_date: '2027-07-09' },
      { party_size: 0 },
      { party_size: 2.5 },
      { priority: 'urgente' },
      { notes: null },
      { notes: 'x'.repeat(10_001) },
      { reserved_on: null },
      { reserved_on: addDays(today(), 1) },
      { next_contact: addDays(today(), -1) },
    ];
    for (const changes of bad) {
      expect((await edit(changes)).status, JSON.stringify(changes).slice(0, 60)).toBe(400);
    }
    expect((await edit({ name: 'X' }, { version: 0 })).status).toBe(400);
    expect((await edit({ name: 'X' }, { requestId: 'x' })).status).toBe(400);
    expect((await edit({ phone: '123' })).status).toBe(422);
    expect((await edit({ reserved_on: '2026-12-01' })).status).toBe(422);
    expect((await edit({ name: 'X' }, { id: 'tally_no_existe' })).status).toBe(404);
    expect((await edit({ name: 'X' }, { cookie: '' })).status).toBe(401);
    await setMode('hoja');
    expect((await edit({ name: 'X' })).status).toBe(409);
    await setMode('app');
    expect(await snapshot()).toBe(before);
  });

  it('un teléfono inválido que no se toca no impide guardar lo demás', async () => {
    await insertLead(LEAD, { phone_raw: '55-123 (casa)' });
    expect(await leadOf(await edit({ name: 'Otro Nombre' }))).toMatchObject({
      phone: '55-123 (casa)',
      name: 'Otro Nombre',
    });
  });

  it('corrige la fecha de reservación solo en Reservado', async () => {
    await insertLead(LEAD, { status: 'reservado', reserved_on: '2026-12-20' });
    expect(await leadOf(await edit({ reserved_on: '2026-12-15' }))).toMatchObject({
      reservedOn: '2026-12-15',
      status: 'reservado',
    });
  });

  it('dos personas a la vez: gana una y la otra recibe al cliente como quedó', async () => {
    await insertLead(LEAD);
    const both = await Promise.all([
      edit({ notes: 'De la dueña' }),
      edit({ notes: 'Del admin' }, { cookie: admin }),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const won = await both.find((r) => r.status === 200)?.json<LeadChangeResponse>();
    const lost = await both.find((r) => r.status === 409)?.json<LeadConflictResponse>();
    expect(lost).toMatchObject({ error: 'conflict', lead: { notes: won?.lead.notes, version: 2 } });
    expect(lost?.lead.events).toHaveLength(1);
  });

  it('repetir la petición, seguida o a la vez, no duplica; con otro cambio responde 400', async () => {
    await insertLead(LEAD);
    const requestId = uuid();
    const same = () => edit({ name: 'Una Vez' }, { requestId });
    expect((await Promise.all([same(), same()])).map((r) => r.status)).toEqual([200, 200]);
    const again = await same();
    expect(await leadOf(again)).toMatchObject({ version: 2, events: [{ type: 'lead_edited' }] });
    expect((await edit({ notes: 'otra' }, { requestId })).status).toBe(400);
    expect((await row())?.['version']).toBe(2);
  });

  it('el catálogo de destinos compartido es el de la base', async () => {
    const { results } = await env.DB.prepare(
      'SELECT id, form_text AS name FROM destinations ORDER BY rowid',
    ).all();
    expect(results).toEqual(DESTINATIONS);
  });
});

describe('próximo contacto', () => {
  it('se guarda y se quita, y el historial dice la fecha', async () => {
    await insertLead(LEAD);
    const day = addDays(today(), 3);
    const set = await leadOf(await edit({ next_contact: day }));
    expect(set).toMatchObject({
      nextContactOn: day,
      events: [{ edited: { fields: ['next_contact'], nextContactOn: day } }],
    });
    const removed = await leadOf(await edit({ next_contact: null }, { version: 2 }));
    expect(removed.nextContactOn).toBeNull();
    expect(removed.events[0]?.edited).toEqual({ fields: ['next_contact'], nextContactOn: null });
  });

  it('a las 23:30 en México, «mañana» es el día siguiente del calendario', () => {
    // 23:30 del 31 de diciembre en México; en UTC ya es 1 de enero.
    const late = new Date('2027-01-01T05:30:00.000Z');
    expect(addDays(businessDate(late), 1)).toBe('2027-01-01');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-12-28', 7)).toBe('2027-01-04');
    const at = (next_contact: string) =>
      parseEdit({ requestId: uuid(), version: 1, changes: { next_contact } }, late);
    expect(at('2026-12-31')).not.toBeNull();
    expect(at('2026-12-30')).toBeNull();
  });
});

describe('Volver a escribir', () => {
  const list = async (query = '') => {
    const res = await api(`/api/leads?followUp=1${query}`, { method: 'GET', cookie: owner });
    expect(res.status).toBe(200);
    return res.json<LeadListResponse>();
  };

  it('trae los atrasados primero y los de hoy después, sin Perdido ni futuros', async () => {
    const days: [id: string, offset: number | null, status?: string][] = [
      ['hoy', 0],
      ['ayer_b', -1, 'reservado'],
      ['ayer_a', -1],
      ['viejo', -40, 'en_espera'],
      ['manana', 1],
      ['perdido', -2, 'perdido'],
      ['nunca', null],
    ];
    for (const [id, offset, status = 'contactado'] of days) {
      await insertLead(id, {
        status,
        name: id === 'viejo' ? 'Buscada Inventada' : 'Cliente Inventado',
        ...(offset === null ? {} : { next_contact_on: addDays(today(), offset) }),
      });
    }
    const expected = ['viejo', 'ayer_a', 'ayer_b', 'hoy'];
    expect((await list()).items.map((l) => l.id)).toEqual(expected);

    const seen: string[] = [];
    let cursor: string | null = '';
    while (cursor !== null) {
      const page: LeadListResponse = await list(`&limit=1${cursor && `&cursor=${cursor}`}`);
      seen.push(...page.items.map((l) => l.id));
      cursor = page.nextCursor;
    }
    expect(seen).toEqual(expected);

    expect((await list('&q=buscada')).items.map((l) => l.id)).toEqual(['viejo']);
    const summary = async (q = '') =>
      (await api(`/api/leads/summary${q}`, { method: 'GET', cookie: owner })).json<LeadSummary>();
    expect(await summary()).toMatchObject({ total: 7, followUps: 4 });
    expect(await summary('?q=buscada')).toMatchObject({ total: 1, followUps: 1 });
  });

  it('rechaza un filtro o un cursor de otra lista', async () => {
    const status = async (query: string) =>
      (await api(`/api/leads?${query}`, { method: 'GET', cookie: owner })).status;
    expect(await status('followUp=si')).toBe(400);
    const byArrival = btoa('2026-12-01T10:00:00.000Z|x').replace(/=+$/, '');
    expect(await status(`followUp=1&cursor=${byArrival}`)).toBe(400);
    expect(await status(`cursor=${btoa('2026-12-01|x').replace(/=+$/, '')}`)).toBe(400);
  });
});
