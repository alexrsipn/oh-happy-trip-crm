// Fase 2, tarea 8: filtros, orden, «Más de un año» y En espera por grupos. Datos inventados.

import { env } from 'cloudflare:workers';
import {
  addDays,
  destinationId,
  DESTINATIONS,
  LEAD_STATUSES,
  isFarTrip,
  type GroupsChangedResponse,
  type GroupsOpenedResponse,
  type GroupsUndoResponse,
  type LeadDetail,
  type LeadListResponse,
  type LeadSummary,
  matchesFilters,
  parseLeadFilters,
  yearAfter,
  businessDate,
} from '@oht/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../auth/helpers';
import { insertLead, sessionFor, setMode, snapshot } from '../mode/helpers';

const uuid = () => crypto.randomUUID();
let owner = '';

beforeEach(async () => {
  await env.DB.batch(
    ['lead_reads', 'lead_events', 'submissions', 'leads', 'sessions', 'users'].map((t) =>
      env.DB.prepare(`DELETE FROM ${t}`),
    ),
  );
  owner = await sessionFor('u-owner', 'owner');
  await setMode('app');
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await setMode('hoja');
});

const get = (path: string) => api(path, { method: 'GET', cookie: owner });
async function list(query: string): Promise<LeadListResponse> {
  const res = await get(`/api/leads?${query}`);
  expect(res.status, query).toBe(200);
  return res.json<LeadListResponse>();
}
const ids = async (query: string) => (await list(query)).items.map((l) => l.id);

describe('más de un año', () => {
  it.each([
    ['2026-12-30', '2027-12-30'],
    ['2028-02-29', '2029-02-28'],
    ['2027-02-28', '2028-02-28'],
    ['2026-12-31', '2027-12-31'],
  ])('desde %s, el límite es %s', (today, limit) => {
    expect(yearAfter(today)).toBe(limit);
  });

  it('un día antes, el mismo día y un día después, a las 23:30 de México', async () => {
    // En UTC ya es 31 de diciembre.
    vi.useFakeTimers({ now: new Date('2026-12-31T05:30:00.000Z'), toFake: ['Date'] });
    owner = await sessionFor('u-owner', 'owner');
    const today = businessDate(new Date());
    expect(today).toBe('2026-12-30');
    for (const day of ['2027-12-29', '2027-12-30', '2027-12-31']) {
      await insertLead(`l-${day}`, { start_date: day });
      expect(isFarTrip({ startDate: day, status: 'nuevo' }, today)).toBe(day === '2027-12-31');
    }
    await insertLead('l-sin');
    expect(await ids('trip=lejos')).toEqual(['l-2027-12-31']);
    expect(isFarTrip({ startDate: '2028-12-31', status: 'en_espera' }, today)).toBe(false);
    expect(isFarTrip({ startDate: null, status: 'nuevo' }, today)).toBe(false);
  });
});

describe('orden', () => {
  it('Nuevo y Cotización enviada: primero quien lleva más en ese estado, también por páginas', async () => {
    const at = (day: number) => `2026-12-0${String(day)}T12:00:00.000Z`;
    for (const status of ['nuevo', 'cotizacion_enviada', 'contactado']) {
      // El que llegó primero es el que menos lleva en el estado.
      await insertLead(`${status}-a`, { status, created_at: at(1), status_changed_at: at(6) });
      await insertLead(`${status}-b`, { status, created_at: at(2), status_changed_at: at(5) });
      await insertLead(`${status}-c`, { status, created_at: at(3), status_changed_at: at(5) });
    }
    for (const status of ['nuevo', 'cotizacion_enviada']) {
      const first = await list(`status=${status}&limit=2`);
      expect(first.items.map((l) => l.id)).toEqual([`${status}-b`, `${status}-c`]);
      expect(await ids(`status=${status}&limit=2&cursor=${first.nextCursor ?? ''}`)).toEqual([
        `${status}-a`,
      ]);
    }
    expect(await ids('status=contactado')).toEqual([
      'contactado-c',
      'contactado-b',
      'contactado-a',
    ]);
    // Hoy pide los más recientes.
    expect(await ids('status=nuevo&order=recent&limit=1')).toEqual(['nuevo-c']);
  });
});

/** 1,000 clientes inventados, con destino, prioridad y fechas variadas. */
async function insertThousand() {
  // Números primos para cada dato: así se cruzan todas las combinaciones.
  const leads = Array.from({ length: 1000 }, (_, i) => ({
    id: `inventado-${String(i).padStart(4, '0')}`,
    name: `${['Ana', 'Luis', 'Pilar'][i % 3] ?? ''} Inventada ${String(i)}`,
    destination:
      i % 23 === 0
        ? 'Crucero por Alaska'
        : i % 29 === 0
          ? null
          : (DESTINATIONS[i % DESTINATIONS.length]?.name ?? null),
    startDate: i % 11 === 0 ? null : addDays('2026-06-01', (i * 37) % 900),
    status: LEAD_STATUSES[(i * 5) % LEAD_STATUSES.length]?.id ?? 'nuevo',
    priority: (['alta', 'media', 'baja', null] as const)[(i >> 2) % 4] ?? null,
    createdAt: new Date(Date.UTC(2026, 0, 1 + (i % 300))).toISOString(),
  }));
  for (let i = 0; i < leads.length; i += 250) {
    const rows = leads.slice(i, i + 250).map((l) => ({
      ...l,
      destinationId: destinationId(l.destination),
    }));
    await env.DB.prepare(
      `INSERT INTO leads (id, origin, name, destination_raw, destination_id, start_date, status, status_changed_at, priority, created_at, updated_at)
       SELECT value->>'id', 'form', value->>'name', value->>'destination',
              value->>'destinationId', value->>'startDate', value->>'status', value->>'createdAt', value->>'priority',
              value->>'createdAt', value->>'createdAt' FROM json_each(?)`,
    )
      .bind(JSON.stringify(rows))
      .run();
  }
  return leads;
}

describe('filtros', () => {
  it('cada combinación coincide con la misma regla en la web, sin repetir entre páginas', async () => {
    const leads = await insertThousand();
    const today = businessDate(new Date());
    const combos = [
      'destination=disney_cruise',
      'destination=otro',
      'destination=sin',
      'priority=alta&destination=xcaret',
      'priority=sin',
      'from=2027-01-01&to=2027-03-31',
      'trip=lejos',
      'trip=sin_fecha&priority=baja',
      'destination=disney_world&from=2026-06-01&priority=media&q=pilar',
    ];
    for (const combo of combos) {
      const params = new URLSearchParams(combo);
      const { filters, valid } = parseLeadFilters((key) => params.get(key));
      expect(valid).toBe(true);
      const expected = leads.filter(
        (l) =>
          matchesFilters(l, filters, today) &&
          (!params.has('q') || /pilar/i.test(`${l.name} ${l.destination ?? ''}`)),
      );
      expect(expected.length, combo).toBeGreaterThan(0);
      for (const status of [null, 'nuevo', 'en_espera'] as const) {
        const want = expected.filter((l) => status === null || l.status === status);
        const seen: string[] = [];
        let cursor: string | null = '';
        while (cursor !== null) {
          const query = `${combo}&limit=40${status ? `&status=${status}` : ''}`;
          const page: LeadListResponse = await list(
            cursor ? `${query}&cursor=${encodeURIComponent(cursor)}` : query,
          );
          seen.push(...page.items.map((l) => l.id));
          cursor = page.nextCursor;
        }
        expect(new Set(seen).size, combo).toBe(seen.length);
        expect(seen.sort(), combo).toEqual(want.map((l) => l.id).sort());
      }
      const summary = await (await get(`/api/leads/summary?${combo}`)).json<LeadSummary>();
      expect(summary.total, combo).toBe(expected.length);
    }
  });

  it('rechaza lo que no es válido', async () => {
    for (const bad of [
      'destination=marte',
      'priority=urgente',
      'trip=hoy',
      'from=2027-02-30',
      'from=2027-03-01&to=2027-02-01',
      'order=viejos',
      'status=en_espera&cursor=x',
      'status=en_espera&cursor=%5B1%2C2%5D',
    ]) {
      expect((await get(`/api/leads?${bad}`)).status, bad).toBe(400);
    }
    expect((await get('/api/leads/summary?trip=hoy')).status).toBe(400);
  });
});

describe('En espera por grupos', () => {
  const far = `${yearAfter(businessDate(new Date())).slice(0, 4)}-12-31`;
  const farYear = far.slice(0, 4);
  const disney = { destination_raw: 'Disney World, FL', destination_id: 'disney_world' };
  const waiting = (id: string, more: Record<string, string | number> = {}) =>
    insertLead(id, {
      status: 'en_espera',
      status_changed_at: '2026-11-01T12:00:00.000Z',
      ...disney,
      start_date: far,
      ...more,
    });
  const KEY = `${farYear}|Disney World, FL`;
  const open = (body: object) =>
    api('/api/leads/waiting/opened', { method: 'POST', body, cookie: owner });
  const undo = (body: object, cookie = owner) =>
    api('/api/leads/waiting/undo', { method: 'POST', body, cookie });
  const statuses = async () =>
    (await env.DB.prepare('SELECT status, COUNT(*) AS n FROM leads GROUP BY 1 ORDER BY 1').all())
      .results;

  it('van por año y destino; dentro, por fecha; sin fecha, al final', async () => {
    await insertLead('sin', { status: 'en_espera', ...disney });
    await waiting('b');
    await waiting('a', { start_date: `${farYear}-12-30` });
    await insertLead('alaska', {
      status: 'en_espera',
      destination_raw: ' Crucero por Alaska ',
      start_date: far,
    });
    await waiting('pronto', { start_date: '2027-01-05' });
    await insertLead('otro-estado', { start_date: far, ...disney });
    const { items, groups } = await list('status=en_espera');
    expect(items.map((l) => l.id)).toEqual(['pronto', 'alaska', 'a', 'b', 'sin']);
    expect(items[2]?.group).toBe(KEY);
    expect(groups).toEqual([
      expect.objectContaining({ destination: 'Disney World, FL', year: '2027', review: true }),
      expect.objectContaining({ destination: 'Crucero por Alaska', year: farYear, count: 1 }),
      { key: KEY, destination: 'Disney World, FL', year: farYear, count: 2, review: false },
      { key: 'sin_fecha', destination: null, year: null, count: 1, review: false },
    ]);
  });

  it('60 clientes cambian completos una sola vez, aunque la petición se repita', async () => {
    for (let i = 0; i < 60; i++) await waiting(`w-${String(i)}`);
    await waiting('otro-grupo', { start_date: '2027-01-05' });
    const body = { requestId: uuid(), groups: [KEY], expected: 60 };
    const both = await Promise.all([open(body), open(body)]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    const after = await snapshot();
    const again = await open(body);
    expect(await again.json<GroupsOpenedResponse>()).toEqual({ moved: 60 });
    expect(await snapshot()).toBe(after);
    expect(await statuses()).toEqual([
      { status: 'en_espera', n: 1 },
      { status: 'por_cotizar', n: 60 },
    ]);
    const events = await env.DB.prepare(
      `SELECT COUNT(*) AS n, COUNT(DISTINCT lead_id) AS leads FROM lead_events
        WHERE from_status = 'en_espera' AND to_status = 'por_cotizar' AND user_id = 'u-owner'`,
    ).first();
    expect(events).toEqual({ n: 60, leads: 60 });
    const lead = await (await get('/api/leads/w-7')).json<LeadDetail>();
    expect(lead).toMatchObject({ status: 'por_cotizar', version: 2 });
  });

  it('un reintento tardío no mueve a quien regresó a En espera', async () => {
    await waiting('w');
    const body = { requestId: uuid(), groups: [KEY], expected: 1 };
    await open(body);
    await env.DB.prepare("UPDATE leads SET status = 'en_espera', version = 3").run();
    await open(body);
    expect(await statuses()).toEqual([{ status: 'en_espera', n: 1 }]);
  });

  it('si ya no son los que se vieron, no cambia nadie y responde los grupos', async () => {
    await waiting('w-1');
    await waiting('w-2');
    const before = await snapshot();
    const res = await open({ requestId: uuid(), groups: [KEY], expected: 1 });
    expect(res.status).toBe(409);
    expect(await res.json<GroupsChangedResponse>()).toMatchObject({
      error: 'groups_changed',
      groups: [{ key: KEY, count: 2 }],
    });
    expect(await snapshot()).toBe(before);
  });

  it('Deshacer regresa a todos con su antigüedad, menos a quien cambió después', async () => {
    for (const id of ['w-1', 'w-2', 'w-3']) await waiting(id);
    const openedId = uuid();
    await open({ requestId: openedId, groups: [KEY], expected: 3 });
    const quoted = await api('/api/leads/w-2/actions', {
      method: 'POST',
      body: { requestId: uuid(), version: 2, action: 'quoted' },
      cookie: owner,
    });
    expect(quoted.status).toBe(200);
    const body = { requestId: uuid(), openedId };
    const admin = await sessionFor('u-admin', 'admin');
    expect((await undo(body, admin)).status).toBe(404);
    const first = await (await undo(body)).json<GroupsUndoResponse>();
    expect(first).toEqual({ restored: 2, kept: 1 });
    const after = await snapshot();
    expect(await (await undo(body)).json<GroupsUndoResponse>()).toEqual(first);
    expect(await snapshot()).toBe(after);
    const { results } = await env.DB.prepare(
      'SELECT id, status, status_changed_at, version FROM leads ORDER BY id',
    ).all();
    const back = { status: 'en_espera', status_changed_at: '2026-11-01T12:00:00.000Z', version: 3 };
    expect(results).toMatchObject([
      { id: 'w-1', ...back },
      { id: 'w-2', status: 'cotizacion_enviada' },
      { id: 'w-3', ...back },
    ]);
  });

  it('rechaza sin escribir: sin fecha, sin grupos, ids y modo hoja', async () => {
    await insertLead('sin', { status: 'en_espera' });
    const before = await snapshot();
    const good = { requestId: uuid(), groups: [KEY], expected: 1 };
    for (const bad of [
      { ...good, groups: ['sin_fecha'] },
      { ...good, groups: [] },
      { ...good, groups: [KEY, 3] },
      { ...good, expected: 0 },
      { ...good, requestId: 'x' },
    ]) {
      expect((await open(bad)).status).toBe(400);
    }
    await setMode('hoja');
    expect(await (await open(good)).json()).toEqual({ error: 'sheet_mode' });
    expect(await snapshot()).toBe(before);
  });
});
