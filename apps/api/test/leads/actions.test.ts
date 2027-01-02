// Fase 2, tarea 4: cambios de estado, historial y Deshacer. Datos inventados.

import { env } from 'cloudflare:workers';
import {
  canApply,
  LEAD_ACTIONS,
  LEAD_STATUSES,
  type LeadAction,
  type LeadChangeResponse,
  type LeadConflictResponse,
  type LeadDetail,
  type LeadStatusId,
} from '@oht/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseAction } from '../../src/leads/actions';
import { api } from '../auth/helpers';
import { insertLead, sessionFor, setMode, snapshot } from '../mode/helpers';

const SINCE = '2026-12-30T12:00:00.000Z';
const LEAD = 'tally_cambio';
const ACTIONS = Object.keys(LEAD_ACTIONS) as LeadAction[];
/** Lo que cada acción exige además de la versión. */
const extra = (action: LeadAction) => (action === 'reserved' ? { reservedOn: '2026-12-30' } : {});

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

const act = (body: Record<string, unknown>, { cookie = owner, id = LEAD } = {}) =>
  api(`/api/leads/${id}/actions`, {
    body: { requestId: crypto.randomUUID(), version: 1, ...body },
    cookie,
  });
const undo = (body: Record<string, unknown>, { cookie = owner, id = LEAD } = {}) =>
  api(`/api/leads/${id}/undo`, { body: { requestId: crypto.randomUUID(), ...body }, cookie });

/** Aplica la acción sobre la versión actual, exige que salga bien y devuelve cliente e id. */
async function done(action: LeadAction, body: Record<string, unknown> = {}) {
  const { version } = await row();
  const requestId = crypto.randomUUID();
  const res = await act({ requestId, version, action, ...extra(action), ...body });
  expect(res.status, action).toBe(200);
  return { requestId, lead: (await res.json<LeadChangeResponse>()).lead };
}

interface LeadRow {
  status: LeadStatusId;
  status_changed_at: string;
  reserved_on: string | null;
  lost_reason: string | null;
  version: number;
}
async function row(id = LEAD): Promise<LeadRow> {
  const found = await env.DB.prepare(
    'SELECT status, status_changed_at, reserved_on, lost_reason, version FROM leads WHERE id = ?',
  )
    .bind(id)
    .first<LeadRow>();
  if (!found) throw new Error('sin lead');
  return found;
}

async function events(id = LEAD) {
  const { results } = await env.DB.prepare(
    'SELECT type, from_status, to_status, user_id FROM lead_events WHERE lead_id = ? ORDER BY rowid',
  )
    .bind(id)
    .all<{ type: string; from_status: string; to_status: string; user_id: string }>();
  return results.map((e) => `${e.type}:${e.from_status}>${e.to_status}:${e.user_id}`);
}

describe('la tabla de acciones', () => {
  // Escrita a mano, aparte del código: es la de docs/diseno.md, Detalle.
  const ALLOWED: Record<LeadStatusId, Partial<Record<LeadAction, LeadStatusId>>> = {
    nuevo: { confirmed: 'por_cotizar', wait: 'en_espera', lost: 'perdido' },
    contactado: { confirmed: 'por_cotizar', wait: 'en_espera', lost: 'perdido' },
    por_cotizar: { quoted: 'cotizacion_enviada', wait: 'en_espera', lost: 'perdido' },
    cotizacion_enviada: { reserved: 'reservado', wait: 'en_espera', lost: 'perdido' },
    reservado: { cancelled: 'perdido' },
    en_espera: { opened: 'por_cotizar', lost: 'perdido' },
    perdido: { reopened: 'nuevo' },
  };

  for (const { id: from } of LEAD_STATUSES) {
    it(`desde ${from}: cada acción permitida cambia el estado y las demás no tocan nada`, async () => {
      for (const action of ACTIONS) {
        const id = `tally_${from}_${action}`;
        await insertLead(id, { status: from });
        const before = await snapshot();
        const res = await act({ action, ...extra(action) }, { id });
        const to = ALLOWED[from][action];
        expect(canApply(action, from), `${from} ${action}`).toBe(to !== undefined);
        if (to === undefined) {
          expect(res.status, `${from} ${action}`).toBe(422);
          expect(await res.json()).toEqual({ error: 'not_allowed' });
          expect(await snapshot()).toBe(before);
        } else {
          expect(res.status, `${from} ${action}`).toBe(200);
          expect((await row(id)).status).toBe(to);
          expect(await events(id)).toEqual([`status_changed:${from}>${to}:u-owner`]);
        }
      }
    });
  }
});

describe('POST /api/leads/:id/actions', () => {
  beforeEach(() => insertLead(LEAD, { phone_raw: '55 5555 0101' }));

  it('responde con el cliente como quedó, su versión nueva y el evento en el historial', async () => {
    const { lead, requestId } = await done('confirmed');
    expect(lead).toMatchObject({ id: LEAD, status: 'por_cotizar', version: 2 });
    expect(lead.events[0]).toMatchObject({
      id: requestId,
      type: 'status_changed',
      fromStatus: 'nuevo',
      toStatus: 'por_cotizar',
      userName: 'Usuario owner',
    });
    expect((await row()).status_changed_at > SINCE).toBe(true);
  });

  it('el admin también puede, y el evento dice quién fue', async () => {
    expect((await act({ action: 'confirmed' }, { cookie: admin })).status).toBe(200);
    expect(await events()).toEqual(['status_changed:nuevo>por_cotizar:u-admin']);
  });

  it('repetir la misma petición responde igual y no duplica el evento', async () => {
    const requestId = crypto.randomUUID();
    const first = await act({ requestId, action: 'confirmed' });
    const again = await act({ requestId, action: 'confirmed' });
    expect([first.status, again.status]).toEqual([200, 200]);
    expect(await again.json()).toEqual(await first.json());
    expect(await events()).toHaveLength(1);
    expect((await row()).version).toBe(2);
  });

  it('la misma petición dos veces a la vez aplica una', async () => {
    const requestId = crypto.randomUUID();
    const both = await Promise.all([
      act({ requestId, action: 'confirmed' }),
      act({ requestId, action: 'confirmed' }),
    ]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(await events()).toHaveLength(1);
    expect((await row()).version).toBe(2);
  });

  it('un reintento tardío no repite el cambio ni pisa lo que vino después', async () => {
    const { requestId } = await done('confirmed');
    await done('quoted');
    const late = await act({ requestId, action: 'confirmed' });
    expect(late.status).toBe(200);
    expect((await late.json<LeadChangeResponse>()).lead.status).toBe('cotizacion_enviada');
    expect(await events()).toHaveLength(2);
  });

  it('un id de petición ya usado para otra cosa responde 400', async () => {
    const { requestId } = await done('confirmed');
    await insertLead('tally_otro');
    const before = await snapshot();
    expect((await act({ requestId, version: 2, action: 'quoted' })).status).toBe(400);
    expect((await act({ requestId, action: 'confirmed' }, { id: 'tally_otro' })).status).toBe(400);
    expect((await act({ requestId, action: 'confirmed' }, { cookie: admin })).status).toBe(400);
    expect(await snapshot()).toBe(before);
  });

  it('dos cambios simultáneos: gana uno y el otro recibe 409 con el cliente como quedó', async () => {
    const both = await Promise.all([
      act({ action: 'confirmed' }),
      act({ action: 'lost' }, { cookie: admin }),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const loser = both.find((r) => r.status === 409);
    const body = await loser?.json<LeadConflictResponse>();
    const now = await row();
    expect(body).toMatchObject({ error: 'conflict', lead: { status: now.status, version: 2 } });
    expect(await events()).toHaveLength(1);
  });

  it('con una versión vieja responde 409 y no cambia nada', async () => {
    await done('confirmed');
    const before = await snapshot();
    const res = await act({ version: 1, action: 'quoted' }, { cookie: admin });
    expect(res.status).toBe(409);
    expect((await res.json<LeadConflictResponse>()).lead.events[0]?.userName).toBe('Usuario owner');
    expect(await snapshot()).toBe(before);
  });

  it('si el evento no se puede escribir, el estado tampoco cambia', async () => {
    await env.DB.prepare(
      `CREATE TRIGGER no_events BEFORE INSERT ON lead_events BEGIN SELECT RAISE(ABORT, 'off'); END`,
    ).run();
    try {
      expect((await act({ action: 'confirmed' })).status).toBe(500);
      expect(await row()).toMatchObject({ status: 'nuevo', version: 1 });
    } finally {
      await env.DB.prepare('DROP TRIGGER no_events').run();
    }
  });

  it('un cliente que no existe responde 404; sin sesión, 401; en modo hoja, 409 sheet_mode', async () => {
    expect((await act({ action: 'confirmed' }, { id: 'tally_nadie' })).status).toBe(404);
    expect((await act({ action: 'confirmed' }, { id: 'a%20b' })).status).toBe(404);
    expect((await act({ action: 'confirmed' }, { cookie: '' })).status).toBe(401);
    await setMode('hoja');
    const before = await snapshot();
    const res = await act({ action: 'confirmed' });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'sheet_mode' });
    expect((await undo({ eventId: crypto.randomUUID() })).status).toBe(409);
    expect(await snapshot()).toBe(before);
  });

  it('un cuerpo inválido responde 400 y no cambia nada', async () => {
    const before = await snapshot();
    const bad: Record<string, unknown>[] = [
      {},
      { action: 'otra' },
      { action: 'toString' },
      { action: 'confirmed', version: '1' },
      { action: 'confirmed', version: 0 },
      { action: 'confirmed', requestId: 'x' },
      { action: 'confirmed', reservedOn: '2026-12-30' },
      { action: 'confirmed', lostReason: 'Presupuesto' },
      { action: 'reserved' },
      { action: 'reserved', reservedOn: '2026-02-30' },
      { action: 'reserved', reservedOn: '0026-12-30' },
      { action: 'reserved', reservedOn: '2999-01-01' },
      { action: 'lost', lostReason: 'texto libre' },
    ];
    for (const body of bad) {
      expect((await act(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(await snapshot()).toBe(before);
  });
});

describe('Ya reservó', () => {
  it('guarda la fecha de reservación', async () => {
    await insertLead(LEAD, { status: 'cotizacion_enviada' });
    const { lead } = await done('reserved', { reservedOn: '2026-12-28' });
    expect(lead).toMatchObject({ status: 'reservado', reservedOn: '2026-12-28' });
  });

  it('hoy es el día de la Ciudad de México, también cerca de la medianoche', () => {
    const body = (reservedOn: string) => ({
      requestId: crypto.randomUUID(),
      version: 1,
      action: 'reserved',
      reservedOn,
    });
    // 23:30 del 1 de enero en México; en UTC ya es día 2.
    const late = new Date('2027-01-02T05:30:00.000Z');
    expect(parseAction(body('2027-01-01'), late)).not.toBeNull();
    expect(parseAction(body('2027-01-02'), late)).toBeNull();
    // 00:30 del 2 de enero en México.
    expect(parseAction(body('2027-01-02'), new Date('2027-01-02T06:30:00.000Z'))).not.toBeNull();
  });
});

describe('Perdido, Canceló y Reabrir', () => {
  it('el motivo es opcional', async () => {
    await insertLead(LEAD);
    expect((await done('lost')).lead).toMatchObject({ status: 'perdido', lostReason: null });
    await done('reopened');
    expect((await done('lost', { lostReason: 'Presupuesto' })).lead.lostReason).toBe('Presupuesto');
  });

  it('Reabrir regresa a cada estado anterior y quita el motivo', async () => {
    for (const from of ['nuevo', 'contactado', 'por_cotizar', 'cotizacion_enviada', 'en_espera']) {
      const id = `tally_r_${from}`;
      await insertLead(id, { status: from });
      await act({ action: 'lost', lostReason: 'No respondió' }, { id });
      const res = await act({ version: 2, action: 'reopened' }, { id });
      expect((await res.json<LeadChangeResponse>()).lead).toMatchObject({
        status: from,
        lostReason: null,
      });
    }
  });

  it('una reservación cancelada que se reabre conserva su fecha', async () => {
    await insertLead(LEAD, { status: 'reservado', reserved_on: '2026-12-15' });
    const { lead } = await done('cancelled', { lostReason: 'Canceló el viaje' });
    expect(lead).toMatchObject({ status: 'perdido', lostReason: 'Canceló el viaje' });
    expect((await done('reopened')).lead).toMatchObject({
      status: 'reservado',
      reservedOn: '2026-12-15',
    });
  });

  it('usa la última vez que pasó a Perdido', async () => {
    await insertLead(LEAD);
    await done('lost');
    await done('reopened');
    await done('confirmed');
    await done('lost');
    expect((await done('reopened')).lead.status).toBe('por_cotizar');
  });

  it('deshacer Reabrir y volver a reabrir regresa al mismo estado', async () => {
    await insertLead(LEAD, { status: 'contactado' });
    await done('lost', { lostReason: 'Presupuesto' });
    const { requestId } = await done('reopened');
    expect((await undo({ eventId: requestId })).status).toBe(200);
    expect(await row()).toMatchObject({ status: 'perdido', lost_reason: 'Presupuesto' });
    expect((await done('reopened')).lead.status).toBe('contactado');
  });

  it('un importado que llegó como Perdido regresa a Nuevo', async () => {
    await insertLead(LEAD, { status: 'perdido', origin: 'import' });
    await env.DB.prepare(
      `INSERT INTO lead_events (id, lead_id, type, to_status, created_at) VALUES ('e-imp', ?, 'imported', 'perdido', ?)`,
    )
      .bind(LEAD, SINCE)
      .run();
    expect((await done('reopened')).lead.status).toBe('nuevo');
  });
});

describe('POST /api/leads/:id/undo', () => {
  beforeEach(() => insertLead(LEAD, { status: 'cotizacion_enviada' }));

  it('regresa estado, antigüedad y fecha, y agrega un evento sin borrar el anterior', async () => {
    const before = await row();
    const { requestId } = await done('reserved', { reservedOn: '2026-12-28' });
    const res = await undo({ eventId: requestId });
    expect(res.status).toBe(200);
    const { lead } = await res.json<LeadChangeResponse>();
    expect(lead).toMatchObject({ status: 'cotizacion_enviada', reservedOn: null, version: 3 });
    expect(await row()).toEqual({ ...before, version: 3 });
    expect(await events()).toEqual([
      'status_changed:cotizacion_enviada>reservado:u-owner',
      'status_undone:reservado>cotizacion_enviada:u-owner',
    ]);
  });

  it('repetirlo no agrega otro evento, ni con el mismo id ni con otro', async () => {
    const { requestId: eventId } = await done('lost');
    const requestId = crypto.randomUUID();
    const both = await Promise.all([undo({ requestId, eventId }), undo({ requestId, eventId })]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect((await undo({ requestId, eventId })).status).toBe(200);
    expect((await undo({ eventId })).status).toBe(409);
    expect(await events()).toHaveLength(2);
    expect((await row()).version).toBe(3);
  });

  it('después de un cambio ajeno responde 409 con el cliente como está y no lo pisa', async () => {
    const { requestId } = await done('lost');
    await act({ version: 2, action: 'reopened' }, { cookie: admin });
    const before = await snapshot();
    const res = await undo({ eventId: requestId });
    expect(res.status).toBe(409);
    const body = await res.json<LeadConflictResponse>();
    expect(body.lead).toMatchObject({ status: 'cotizacion_enviada', version: 3 });
    expect(body.lead.events[0]?.userName).toBe('Usuario admin');
    expect(await snapshot()).toBe(before);
  });

  it('un cambio viejo no se deshace aunque el cliente haya vuelto al mismo estado', async () => {
    const { requestId } = await done('lost');
    await done('reopened');
    await done('lost');
    expect((await undo({ eventId: requestId })).status).toBe(409);
    expect((await row()).status).toBe('perdido');
  });

  it('no deshace el cambio de otra persona, de otro cliente, un Deshacer ni algo que no existe', async () => {
    const { requestId } = await done('lost');
    await insertLead('tally_otro');
    const before = await snapshot();
    expect((await undo({ eventId: requestId }, { cookie: admin })).status).toBe(404);
    expect((await undo({ eventId: requestId }, { id: 'tally_otro' })).status).toBe(404);
    expect((await undo({ eventId: crypto.randomUUID() })).status).toBe(404);
    expect((await undo({ eventId: 'x' })).status).toBe(400);
    expect((await undo({})).status).toBe(400);
    expect(await snapshot()).toBe(before);

    const undone = crypto.randomUUID();
    await undo({ requestId: undone, eventId: requestId });
    expect((await undo({ eventId: undone })).status).toBe(404);
  });
});

describe('lo que no cambia', () => {
  it('ni datos, notas ni respuestas, y los logs llevan solo ids y estados', async () => {
    await insertLead(LEAD, {
      name: 'Mariana Inventada',
      phone_raw: '55 5555 0101',
      notes: 'nota de Andy',
      answers: '[{"key":"q","label":"Edades","type":"INPUT_TEXT","value":"8 y 10"}]',
    });
    const fixed = ({ name, phone, notes, answers, createdAt }: LeadDetail) => ({
      name,
      phone,
      notes,
      answers,
      createdAt,
    });
    const { lead, requestId } = await done('lost', { lostReason: 'Presupuesto' });
    expect(fixed(lead)).toEqual({
      name: 'Mariana Inventada',
      phone: '55 5555 0101',
      notes: 'nota de Andy',
      answers: [{ label: 'Edades', name: null, value: '8 y 10' }],
      createdAt: SINCE,
    });
    await undo({ eventId: requestId });
    const text = logs.join('\n');
    expect(text).toContain('"event":"lead_status_changed"');
    expect(text).toContain('"event":"lead_status_undone"');
    for (const secret of ['Mariana', '5555', 'nota de Andy', 'Presupuesto']) {
      expect(text).not.toContain(secret);
    }
  });
});
