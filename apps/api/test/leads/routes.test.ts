// /api/leads/*: lista paginada, filtro, búsqueda, conteos y detalle. Datos inventados.

import { env } from 'cloudflare:workers';
import {
  LEAD_STATUSES,
  normalizeSearch,
  type LeadDetail,
  type LeadListResponse,
  type LeadSummary,
} from '@oht/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeCursor, encodeCursor } from '../../src/leads/routes';
import { newSession } from '../../src/auth/session';
import { api } from '../auth/helpers';

interface FakeLead {
  id: string;
  name?: string | null;
  destination?: string | null;
  phoneRaw?: string | null;
  phoneE164?: string | null;
  status?: string;
  createdAt: string;
  answers?: unknown[];
  notes?: string;
}

function insertLead(l: FakeLead): D1PreparedStatement {
  return env.DB.prepare(
    `INSERT INTO leads (id, origin, name, phone_raw, phone_e164, destination_raw, start_date, end_date,
       party_size, status, status_changed_at, notes, answers, missing_fields, created_at, updated_at)
     VALUES (?, 'form', ?, ?, ?, ?, '2027-07-19', '2027-07-25', 4, ?, ?, ?, ?, '["email"]', ?, ?)`,
  ).bind(
    l.id,
    l.name ?? null,
    l.phoneRaw ?? null,
    l.phoneE164 ?? null,
    l.destination ?? null,
    l.status ?? 'nuevo',
    l.createdAt,
    l.notes ?? '',
    JSON.stringify(l.answers ?? []),
    l.createdAt,
    l.createdAt,
  );
}

let cookie = '';

beforeEach(async () => {
  await env.DB.batch(
    ['lead_events', 'submissions', 'leads', 'sessions', 'users'].map((t) =>
      env.DB.prepare(`DELETE FROM ${t}`),
    ),
  );
  const session = await newSession(new Date());
  cookie = session.token;
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO users (id, name, email, role, created_at) VALUES ('u1', 'Dueña de Prueba', 'duena@example.com', 'owner', ?)`,
    ).bind(session.createdAt),
    env.DB.prepare(
      'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    ).bind(session.tokenHash, 'u1', session.createdAt, session.expiresAt),
  ]);
});

const get = (path: string) => api(path, { method: 'GET', cookie });

async function list(query = ''): Promise<LeadListResponse> {
  const res = await get(`/api/leads${query}`);
  expect(res.status).toBe(200);
  return res.json<LeadListResponse>();
}

describe('GET /api/leads', () => {
  it('sin sesión responde 401', async () => {
    const res = await api('/api/leads', { method: 'GET' });
    expect(res.status).toBe(401);
  });

  it('del más reciente al más antiguo, sin repetir ni saltar renglones entre páginas', async () => {
    // Tres con el mismo instante: el desempate es el id.
    const leads: FakeLead[] = Array.from({ length: 7 }, (_, i) => ({
      id: `tally_l${String(i)}`,
      name: `Cliente ${String(i)}`,
      createdAt: i < 3 ? '2026-12-01T10:00:00.000Z' : `2026-12-0${String(i)}T10:00:00.000Z`,
    }));
    await env.DB.batch(leads.map(insertLead));

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page: LeadListResponse = await list(`?limit=3${cursor ? `&cursor=${cursor}` : ''}`);
      seen.push(...page.items.map((x) => x.id));
      cursor = page.nextCursor;
      pages++;
    } while (cursor);

    expect(pages).toBe(3);
    expect(seen).toEqual([
      'tally_l6',
      'tally_l5',
      'tally_l4',
      'tally_l3',
      'tally_l2',
      'tally_l1',
      'tally_l0',
    ]);
  });

  it('un lead nuevo entre páginas no repite renglones', async () => {
    await env.DB.batch(
      [1, 2, 3, 4].map((d) =>
        insertLead({ id: `tally_a${String(d)}`, createdAt: `2026-12-0${String(d)}T00:00:00.000Z` }),
      ),
    );
    const first = await list('?limit=2');
    await insertLead({ id: 'tally_new', createdAt: '2026-12-09T00:00:00.000Z' }).run();
    const second = await list(`?limit=2&cursor=${first.nextCursor ?? ''}`);
    expect([...first.items, ...second.items].map((x) => x.id)).toEqual([
      'tally_a4',
      'tally_a3',
      'tally_a2',
      'tally_a1',
    ]);
    expect(second.nextCursor).toBeNull();
  });

  it('devuelve los campos del renglón', async () => {
    await insertLead({
      id: 'tally_x',
      name: 'Mariana Torres',
      destination: 'Disney World, FL',
      status: 'por_cotizar',
      createdAt: '2026-12-28T15:00:00.000Z',
    }).run();
    const { items } = await list();
    expect(items).toEqual([
      {
        id: 'tally_x',
        name: 'Mariana Torres',
        destination: 'Disney World, FL',
        startDate: '2027-07-19',
        endDate: '2027-07-25',
        partySize: 4,
        nextContactOn: null,
        statusChangedAt: '2026-12-28T15:00:00.000Z',
        status: 'por_cotizar',
        createdAt: '2026-12-28T15:00:00.000Z',
        unread: false,
      },
    ]);
  });

  it('filtra por estado', async () => {
    await env.DB.batch([
      insertLead({ id: 'tally_1', status: 'nuevo', createdAt: '2026-12-01T00:00:00.000Z' }),
      insertLead({ id: 'tally_2', status: 'en_espera', createdAt: '2026-12-02T00:00:00.000Z' }),
    ]);
    const { items } = await list('?status=en_espera');
    expect(items.map((x) => x.id)).toEqual(['tally_2']);
  });

  describe('búsqueda', () => {
    beforeEach(async () => {
      await env.DB.batch([
        insertLead({
          id: 'tally_1',
          name: 'MARÍA José Núñez',
          destination: 'Disney World, FL',
          phoneRaw: '55 5555 0101',
          phoneE164: '+525555550101',
          createdAt: '2026-12-01T00:00:00.000Z',
        }),
        insertLead({
          id: 'tally_2',
          name: 'Jorge Salas',
          destination: 'Hoteles Xcaret',
          phoneRaw: '(33) 1234-0202',
          phoneE164: '+523312340202',
          createdAt: '2026-12-02T00:00:00.000Z',
        }),
        insertLead({ id: 'tally_3', name: null, createdAt: '2026-12-03T00:00:00.000Z' }),
      ]);
    });

    const ids = async (q: string) =>
      (await list(`?q=${encodeURIComponent(q)}`)).items.map((x) => x.id);

    it('sin importar acentos ni mayúsculas', async () => {
      expect(await ids('maria')).toEqual(['tally_1']);
      expect(await ids('NUÑEZ')).toEqual(['tally_1']);
      expect(await ids('núnez')).toEqual(['tally_1']);
    });

    it('por destino y con varias palabras', async () => {
      expect(await ids('xcaret')).toEqual(['tally_2']);
      expect(await ids('jose disney')).toEqual(['tally_1']);
      expect(await ids('jose xcaret')).toEqual([]);
    });

    it('por teléfono, con o sin espacios', async () => {
      expect(await ids('1234-0202')).toEqual(['tally_2']);
      expect(await ids('3312340202')).toEqual(['tally_2']);
      expect(await ids('5555 0101')).toEqual(['tally_1']);
    });

    it('los comodines de LIKE se buscan como texto', async () => {
      expect(await ids('%')).toEqual([]);
      expect(await ids('_')).toEqual([]);
    });

    it('combina con el filtro de estado', async () => {
      expect((await list('?q=maria&status=perdido')).items).toEqual([]);
    });
  });

  it('rechaza parámetros inválidos con 400', async () => {
    for (const query of [
      '?status=comisionado',
      '?limit=0',
      '?limit=201',
      '?limit=abc',
      '?cursor=%%%',
      `?cursor=${btoa('no-es-un-cursor')}`,
      `?q=${'a'.repeat(101)}`,
    ]) {
      const res = await get(`/api/leads${query}`);
      expect(res.status, query).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_request' });
    }
  });

  it('no permite que el navegador guarde copia', async () => {
    const res = await get('/api/leads');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });
});

describe('cursor', () => {
  it('ida y vuelta', () => {
    const cursor = { at: '2026-12-01T10:00:00.000Z', id: 'tally_vX7l4Md' };
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
  });

  it('rechaza cursores alterados', () => {
    expect(decodeCursor(encodeCursor({ at: 'ayer', id: 'x' }))).toBeNull();
    expect(
      decodeCursor(encodeCursor({ at: '2026-12-01T10:00:00.000Z', id: "x' OR 1" })),
    ).toBeNull();
  });
});

describe('GET /api/leads/summary', () => {
  it('cuenta por estado, con cero en los que no tienen leads', async () => {
    await env.DB.batch([
      insertLead({ id: 'tally_1', status: 'nuevo', createdAt: '2026-12-01T00:00:00.000Z' }),
      insertLead({ id: 'tally_2', status: 'nuevo', createdAt: '2026-12-02T00:00:00.000Z' }),
      insertLead({ id: 'tally_3', status: 'en_espera', createdAt: '2026-12-03T00:00:00.000Z' }),
    ]);
    const res = await get('/api/leads/summary');
    expect(res.status).toBe(200);
    const summary = await res.json<LeadSummary>();
    expect(summary.total).toBe(3);
    expect(Object.keys(summary.counts)).toEqual(LEAD_STATUSES.map((s) => s.id));
    expect(summary.counts.nuevo).toBe(2);
    expect(summary.counts.en_espera).toBe(1);
    expect(summary.counts.reservado).toBe(0);
  });

  it('con búsqueda, cuenta solo los que coinciden', async () => {
    await env.DB.batch([
      insertLead({
        id: 'tally_1',
        name: 'Mariana Torres',
        status: 'nuevo',
        createdAt: '2026-12-01T00:00:00.000Z',
      }),
      insertLead({
        id: 'tally_2',
        name: 'Marina López',
        status: 'en_espera',
        createdAt: '2026-12-02T00:00:00.000Z',
      }),
      insertLead({
        id: 'tally_3',
        name: 'Paola Ríos',
        status: 'nuevo',
        createdAt: '2026-12-03T00:00:00.000Z',
      }),
    ]);
    const summary = await (await get('/api/leads/summary?q=mariana')).json<LeadSummary>();
    expect(summary.total).toBe(1);
    expect(summary.counts.nuevo).toBe(1);
    expect(summary.counts.en_espera).toBe(0);
  });

  it('rechaza una búsqueda demasiado larga', async () => {
    const res = await get(`/api/leads/summary?q=${'a'.repeat(101)}`);
    expect(res.status).toBe(400);
  });
});

describe('GET /api/leads/:id', () => {
  it('trae datos, respuestas e historial, del evento más reciente al más antiguo', async () => {
    await env.DB.batch([
      insertLead({
        id: 'tally_d',
        name: 'Paola Ríos',
        phoneRaw: '55 5555 0303',
        phoneE164: '+525555550303',
        status: 'contactado',
        createdAt: '2026-12-01T00:00:00.000Z',
        notes: 'Prefiere dos habitaciones.',
        answers: [
          { key: 'q1', label: '¿Cuántas personas viajan?', type: 'INPUT_TEXT', value: '4' },
          { key: 'q2', label: 'Parques', type: 'CHECKBOXES', value: ['Epcot', 'Magic Kingdom'] },
        ],
      }),
      env.DB.prepare(
        `INSERT INTO lead_events (id, lead_id, user_id, type, from_status, to_status, created_at) VALUES
          ('e1', 'tally_d', NULL, 'created', NULL, 'nuevo', '2026-12-01T00:00:00.000Z'),
          ('e2', 'tally_d', 'u1', 'status_changed', 'nuevo', 'contactado', '2026-12-02T00:00:00.000Z')`,
      ),
    ]);
    const res = await get('/api/leads/tally_d');
    expect(res.status).toBe(200);
    const lead = await res.json<LeadDetail>();
    expect(lead).toMatchObject({
      id: 'tally_d',
      name: 'Paola Ríos',
      phone: '55 5555 0303',
      status: 'contactado',
      notes: 'Prefiere dos habitaciones.',
      missingFields: ['email'],
      answers: [
        { label: '¿Cuántas personas viajan?', value: '4' },
        { label: 'Parques', value: ['Epcot', 'Magic Kingdom'] },
      ],
    });
    expect(lead.events).toEqual([
      {
        id: 'e2',
        type: 'status_changed',
        fromStatus: 'nuevo',
        toStatus: 'contactado',
        userName: 'Dueña de Prueba',
        createdAt: '2026-12-02T00:00:00.000Z',
      },
      {
        id: 'e1',
        type: 'created',
        fromStatus: null,
        toStatus: 'nuevo',
        userName: null,
        createdAt: '2026-12-01T00:00:00.000Z',
      },
    ]);
  });

  it('un id que no existe o no es válido responde 404', async () => {
    for (const id of ['tally_nadie', 'a%20b', 'x'.repeat(101)]) {
      const res = await get(`/api/leads/${id}`);
      expect(res.status, id).toBe(404);
      expect(await res.json()).toEqual({ error: 'not_found' });
    }
  });

  it('un error de la base no llega al cliente, y el log no lleva lo que se buscó', async () => {
    const logs: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      logs.push(args.map(String).join(' '));
    });
    await env.DB.prepare('ALTER TABLE leads RENAME TO leads_off').run();
    try {
      const res = await get('/api/leads?q=Mariana');
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: 'internal_error' });
      expect(logs.join('\n')).toContain('unhandled_error');
      expect(logs.join('\n')).not.toContain('Mariana');
    } finally {
      vi.restoreAllMocks();
      await env.DB.prepare('ALTER TABLE leads_off RENAME TO leads').run();
    }
  });
});

describe('normalizeSearch', () => {
  it('quita acentos, mayúsculas y espacios de más', () => {
    expect(normalizeSearch('  MARÍA   Núñez ')).toBe('maria nunez');
  });
});

describe('LEAD_STATUSES', () => {
  it('coincide con lead_statuses de la migración, en el mismo orden', async () => {
    const { results } = await env.DB.prepare(
      'SELECT id, name FROM lead_statuses ORDER BY position',
    ).all<{ id: string; name: string }>();
    expect(results).toEqual(LEAD_STATUSES.map((s) => ({ id: s.id, name: s.name })));
  });
});
