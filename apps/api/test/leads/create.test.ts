// Fase 2, tarea 7: agregar a mano y teléfonos repetidos. Datos inventados.

import { env } from 'cloudflare:workers';
import type { LeadChangeResponse, LeadDetail, LeadDuplicateResponse } from '@oht/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../auth/helpers';
import { insertLead, sessionFor, setMode, snapshot } from '../mode/helpers';

const uuid = () => crypto.randomUUID();
const PAOLA = { name: 'Paola Inventada', phone: '55 5555 0199' };

let owner = '';
let logs: string[] = [];

beforeEach(async () => {
  await env.DB.batch(
    ['lead_reads', 'lead_events', 'submissions', 'leads', 'sessions', 'users'].map((t) =>
      env.DB.prepare(`DELETE FROM ${t}`),
    ),
  );
  owner = await sessionFor('u-owner', 'owner');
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

const create = (
  lead: Record<string, unknown>,
  { requestId = uuid(), cookie = owner, ...more }: Record<string, unknown> = {},
) =>
  api('/api/leads', {
    method: 'POST',
    body: { requestId, lead, ...more },
    cookie: String(cookie),
  });
const leadOf = async (res: Response) => (await res.json<LeadChangeResponse>()).lead;
const count = async (table: 'leads' | 'lead_events') =>
  (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())?.n;

describe('POST /api/leads', () => {
  it('con nombre y teléfono queda en Nuevo, abierto, con su evento y sin aviso', async () => {
    const res = await create({ name: ' Paola Inventada ', phone: PAOLA.phone });
    expect(res.status).toBe(201);
    const lead = await leadOf(res);
    expect(lead).toMatchObject({
      name: 'Paola Inventada',
      phone: '55 5555 0199',
      phoneE164: '+525555550199',
      status: 'nuevo',
      unread: false,
      version: 1,
      missingFields: ['destination', 'start_date'],
      answers: [],
      samePhone: [],
      events: [{ type: 'created', toStatus: 'nuevo', userName: 'Usuario owner' }],
    });
    const row = await env.DB.prepare('SELECT origin, track_unread FROM leads').first();
    expect(row).toEqual({ origin: 'manual', track_unread: 0 });
    const pushes = await env.DB.prepare('SELECT COUNT(*) AS n FROM push_deliveries').first();
    expect(pushes).toEqual({ n: 0 });
    expect(logs.join()).toContain(lead.id);
    expect(logs.join()).not.toMatch(/Paola|5555/);
  });

  it('guarda los detalles, también el destino del catálogo', async () => {
    const lead = await leadOf(
      await create({
        ...PAOLA,
        destination: 'Disney Cruise',
        start_date: '2027-07-10',
        end_date: '2027-07-15',
        party_size: 4,
        budget: '5,000 USD',
        email: 'Paola@Example.com',
        channel: 'Instagram',
      }),
    );
    expect(lead).toMatchObject({
      destination: 'Disney Cruise',
      startDate: '2027-07-10',
      endDate: '2027-07-15',
      partySize: 4,
      budget: '5,000 USD',
      email: 'paola@example.com',
      channel: 'Instagram',
      missingFields: [],
    });
    const row = await env.DB.prepare('SELECT destination_id FROM leads').first();
    expect(row).toEqual({ destination_id: 'disney_cruise' });
  });

  it('dos toques a la vez y un reintento crean un solo cliente', async () => {
    const requestId = uuid();
    const both = await Promise.all([create(PAOLA, { requestId }), create(PAOLA, { requestId })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 201]);
    const ids = await Promise.all(both.map(async (r) => (await leadOf(r)).id));
    expect(new Set(ids).size).toBe(1);

    // La respuesta se perdió y se corrigió el nombre antes de reintentar: es el mismo cliente.
    const again = await create({ ...PAOLA, name: 'Paola Corregida' }, { requestId });
    expect(again.status).toBe(200);
    expect(await leadOf(again)).toMatchObject({ id: ids[0], name: 'Paola Inventada' });
    expect([await count('leads'), await count('lead_events')]).toEqual([1, 1]);
  });

  it('el mismo id de otra persona no devuelve a su cliente', async () => {
    const requestId = uuid();
    await create(PAOLA, { requestId });
    const admin = await sessionFor('u-admin', 'admin');
    expect((await create(PAOLA, { requestId, cookie: admin })).status).toBe(400);
    expect(await count('leads')).toBe(1);
  });

  it.each(['5555550199', '+52 55 5555 0199', '521 55 5555 0199', '(55) 5555-0199'])(
    'reconoce %s como el mismo teléfono y no guarda hasta confirmarlo',
    async (phone) => {
      await insertLead('tally_ya_estaba', { phone_raw: 'x', phone_e164: '+525555550199' });
      const before = await snapshot();
      const requestId = uuid();
      const res = await create({ name: 'Otro Viaje', phone }, { requestId });
      expect(res.status).toBe(409);
      expect(await res.json<LeadDuplicateResponse>()).toMatchObject({
        error: 'duplicate_phone',
        matches: [{ id: 'tally_ya_estaba', name: 'Cliente Inventado', status: 'nuevo' }],
      });
      expect(await snapshot()).toBe(before);

      const added = await create(
        { name: 'Otro Viaje', phone },
        { requestId, allowDuplicate: true },
      );
      expect(added.status).toBe(201);
      const lead = await leadOf(added);
      expect(lead.samePhone.map((l) => l.id)).toEqual(['tally_ya_estaba']);
      const other = await api('/api/leads/tally_ya_estaba', { method: 'GET', cookie: owner });
      expect((await other.json<LeadDetail>()).samePhone.map((l) => l.id)).toEqual([lead.id]);
    },
  );

  it('dos personas con el mismo teléfono a la vez: una recibe el aviso', async () => {
    const admin = await sessionFor('u-admin', 'admin');
    const both = await Promise.all([create(PAOLA), create(PAOLA, { cookie: admin })]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await count('leads')).toBe(1);
  });

  it('dos clientes sin teléfono válido no son el mismo', async () => {
    await insertLead('tally_a', { phone_raw: '123' });
    await insertLead('tally_b', { phone_raw: '123' });
    const res = await api('/api/leads/tally_a', { method: 'GET', cookie: owner });
    expect((await res.json<LeadDetail>()).samePhone).toEqual([]);
  });

  it('rechaza lo que falta o no es válido sin escribir', async () => {
    const before = await snapshot();
    const bad: Record<string, unknown>[] = [
      {},
      { name: 'Sin Teléfono' },
      { phone: PAOLA.phone },
      { ...PAOLA, name: '  ' },
      { ...PAOLA, notes: 'no va aquí' },
      { ...PAOLA, status: 'reservado' },
      { ...PAOLA, party_size: 0 },
      { ...PAOLA, email: 'sin arroba' },
      { ...PAOLA, start_date: '2027-07-10', end_date: '2027-07-01' },
    ];
    for (const lead of bad) {
      expect((await create(lead)).status, JSON.stringify(lead)).toBe(400);
    }
    expect((await create(PAOLA, { requestId: 'x' })).status).toBe(400);
    expect((await create(PAOLA, { allowDuplicate: 'sí' })).status).toBe(400);
    const phone = await create({ ...PAOLA, phone: '123' });
    expect([phone.status, await phone.json()]).toEqual([422, { error: 'invalid_phone' }]);
    expect(await snapshot()).toBe(before);
  });

  it('exige sesión y, en modo hoja, no agrega', async () => {
    expect((await api('/api/leads', { method: 'POST', body: {} })).status).toBe(401);
    await setMode('hoja');
    const res = await create(PAOLA);
    expect([res.status, await res.json()]).toEqual([409, { error: 'sheet_mode' }]);
    expect(await count('leads')).toBe(0);
  });
});
