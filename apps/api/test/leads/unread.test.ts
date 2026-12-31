// Fase 2, tarea 1: marca de no leído por persona (docs/diseno.md, Clientes). Datos inventados.

import { env } from 'cloudflare:workers';
import type { LeadDetail, LeadListResponse } from '@oht/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../auth/helpers';
import { insertLead, sessionFor, setMode } from '../mode/helpers';

let owner = '';
let admin = '';

beforeEach(async () => {
  await env.DB.batch(
    ['lead_reads', 'lead_events', 'submissions', 'leads', 'sessions', 'users'].map((t) =>
      env.DB.prepare(`DELETE FROM ${t}`),
    ),
  );
  await setMode('hoja');
  owner = await sessionFor('u-owner', 'owner');
  admin = await sessionFor('u-admin', 'admin');
});

async function unreadIds(cookie: string): Promise<string[]> {
  const res = await api('/api/leads', { method: 'GET', cookie });
  const { items } = await res.json<LeadListResponse>();
  return items.filter((i) => i.unread).map((i) => i.id);
}

const read = (id: string, cookie: string) => api(`/api/leads/${id}/read`, { cookie });

describe('sin abrir', () => {
  it('un lead de Tally está sin abrir para cada persona hasta que lo abre', async () => {
    await insertLead('tally_nuevo', { track_unread: 1 });
    expect(await unreadIds(owner)).toEqual(['tally_nuevo']);
    expect(await unreadIds(admin)).toEqual(['tally_nuevo']);

    expect((await read('tally_nuevo', owner)).status).toBe(204);

    expect(await unreadIds(owner)).toEqual([]);
    // Solo para quien lo abrió.
    expect(await unreadIds(admin)).toEqual(['tally_nuevo']);
  });

  it('no depende del estado', async () => {
    await insertLead('tally_movido', { track_unread: 1, status: 'contactado' });
    expect(await unreadIds(owner)).toEqual(['tally_movido']);
  });

  it('los que ya existían, los importados y los inventados cuentan como abiertos', async () => {
    // Sin track_unread: como los inserta la fase 1, la importación o `npm run fake-leads`.
    await insertLead('tally_viejo');
    await insertLead('tally_importado', { origin: 'import' });
    await insertLead('fake_inventado');
    const res = await api('/api/leads', { method: 'GET', cookie: owner });
    const { items } = await res.json<LeadListResponse>();
    expect(items).toHaveLength(3);
    expect(items.every((i) => !i.unread)).toBe(true);
  });

  it('el detalle también lo dice, y abrirlo no cambia el lead', async () => {
    await insertLead('tally_detalle', { track_unread: 1 });
    const detail = async () =>
      (await api('/api/leads/tally_detalle', { method: 'GET', cookie: owner })).json<LeadDetail>();
    expect((await detail()).unread).toBe(true);
    const before = await env.DB.prepare("SELECT * FROM leads WHERE id = 'tally_detalle'").first();
    await read('tally_detalle', owner);
    expect((await detail()).unread).toBe(false);
    expect(await env.DB.prepare("SELECT * FROM leads WHERE id = 'tally_detalle'").first()).toEqual(
      before,
    );
  });

  it('repetirlo no duplica ni cambia la fecha', async () => {
    await insertLead('tally_doble', { track_unread: 1 });
    await read('tally_doble', owner);
    const first = await env.DB.prepare('SELECT read_at FROM lead_reads').all();
    expect((await read('tally_doble', owner)).status).toBe(204);
    expect((await env.DB.prepare('SELECT read_at FROM lead_reads').all()).results).toEqual(
      first.results,
    );
  });

  it('un lead que no existe responde 404 y no guarda nada', async () => {
    expect((await read('no_existe', owner)).status).toBe(404);
    expect((await read('id con espacios', owner)).status).toBe(404);
    expect(await env.DB.prepare('SELECT count(*) AS n FROM lead_reads').first()).toEqual({ n: 0 });
  });

  it('funciona en los dos modos', async () => {
    await insertLead('tally_modo', { track_unread: 1 });
    await setMode('app');
    expect((await read('tally_modo', owner)).status).toBe(204);
    expect(await unreadIds(owner)).toEqual([]);
  });

  it('sin sesión responde 401', async () => {
    expect((await api('/api/leads/tally_x/read', {})).status).toBe(401);
  });

  it('borrar el lead borra sus marcas', async () => {
    await insertLead('tally_borrado', { track_unread: 1 });
    await read('tally_borrado', owner);
    await env.DB.prepare("DELETE FROM leads WHERE id = 'tally_borrado'").run();
    expect(await env.DB.prepare('SELECT count(*) AS n FROM lead_reads').first()).toEqual({ n: 0 });
  });
});
