// Aceptación de la fase 2, tarea 1: una prueba recorre todas las rutas que escriben. En modo
// hoja solo funcionan el webhook, el cron que interpreta envíos y Campos (que solo llena datos
// vacíos), además de entrar y salir; ninguna otra cambia nada. Todo con datos inventados.

import { env, exports } from 'cloudflare:workers';
import type { AppEnv } from '../../src/auth/context';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fixture from '../../../../fixtures/tally-ejemplo.json';
import { app } from '../../src/index';
import { leadIdFor } from '../../src/leads/process';
import { deliver } from '../queue-helpers';
import { readWorkMode, requireAppMode, SHEET_MODE_WRITES } from '../../src/mode/work-mode';
import { api } from '../auth/helpers';
import { insertLead, sessionFor, setMode, snapshot } from './helpers';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Toda ruta registrada que escribe, como `MÉTODO ruta`. */
function writeRoutes(): string[] {
  const routes = app.routes
    .filter((r) => r.method !== 'ALL' && !SAFE.has(r.method))
    .map((r) => `${r.method} ${r.path}`);
  return [...new Set(routes)].sort();
}

/** Una dirección concreta para una ruta con parámetros. */
const concrete = (path: string) => path.replace(/:\w+/g, 'x');

let logs: string[] = [];

beforeEach(async () => {
  await env.DB.batch(
    ['lead_reads', 'lead_events', 'submissions', 'leads', 'system_alerts', 'sessions', 'users'].map(
      (t) => env.DB.prepare(`DELETE FROM ${t}`),
    ),
  );
  await setMode('hoja');
  logs = [];
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    logs.push(args.map(String).join(' '));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('la lista de escrituras permitidas en modo hoja', () => {
  it('es exactamente la esperada y cada ruta existe', () => {
    expect([...SHEET_MODE_WRITES].sort()).toEqual(
      [
        'POST /api/webhooks/tally',
        'POST /api/auth/login/options',
        'POST /api/auth/login/verify',
        'POST /api/auth/invite/options',
        'POST /api/auth/invite/verify',
        'POST /api/auth/recovery/options',
        'POST /api/auth/recovery/verify',
        'POST /api/auth/logout',
        'PUT /api/admin/questions/:formId/:key',
        'POST /api/admin/reprocess',
        'POST /api/admin/alerts/:id/resolve',
        'POST /api/leads/:id/read',
        'PUT /api/push/subscription',
        'DELETE /api/push/subscription',
      ].sort(),
    );
    for (const route of SHEET_MODE_WRITES) expect(writeRoutes(), route).toContain(route);
  });
});

describe('modo hoja: cada ruta que escribe', () => {
  it('fuera de la lista responde 409 sheet_mode; ninguna toca un cliente sin permiso', async () => {
    await insertLead('lead-existente', { notes: 'nota de Andy' });
    const routes = writeRoutes();
    expect(routes.length).toBeGreaterThanOrEqual(SHEET_MODE_WRITES.length);

    for (const route of routes) {
      const [method = '', path = ''] = route.split(' ');
      // Sesión de admin nueva en cada ruta: logout cierra la suya.
      const cookie = await sessionFor('u-admin', 'admin');
      const before = await snapshot();
      const res = await api(concrete(path), { method, body: {}, cookie });
      const after = await snapshot();

      if (SHEET_MODE_WRITES.includes(route)) {
        expect(res.status, route).not.toBe(409);
      } else {
        expect(res.status, route).toBe(409);
        expect(await res.json(), route).toEqual({ error: 'sheet_mode' });
      }
      // Con un cuerpo vacío ninguna llega a escribir: ni las permitidas ni las bloqueadas.
      expect(after, route).toBe(before);
    }
  });

  it('el webhook guarda y encola el envío, y el consumidor lo interpreta', async () => {
    const body = JSON.stringify(fixture);
    const res = await exports.default.fetch('http://localhost/api/webhooks/tally', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'tally-signature': await sign(body) },
      body,
    });
    expect(res.status).toBe(200);
    await deliver([{ submissionId: fixture.data.submissionId }]);
    const lead = await env.DB.prepare('SELECT track_unread FROM leads WHERE id = ?')
      .bind(leadIdFor(fixture.data.submissionId))
      .first();
    // Llega sin abrir: la marca funciona en los dos modos.
    expect(lead).toEqual({ track_unread: 1 });
  });

  it('el consumidor de la cola interpreta un envío pendiente', async () => {
    await env.DB.prepare(
      `INSERT INTO submissions (id, source, form_id, submitted_at, received_at, payload)
       VALUES (?, 'tally', ?, ?, '2026-12-30T12:00:00.000Z', ?)`,
    )
      .bind(
        fixture.data.submissionId,
        fixture.data.formId,
        fixture.data.createdAt,
        JSON.stringify(fixture),
      )
      .run();
    await deliver([{ submissionId: fixture.data.submissionId }]);
    const lead = await env.DB.prepare('SELECT track_unread FROM leads WHERE id = ?')
      .bind(leadIdFor(fixture.data.submissionId))
      .first();
    expect(lead).toEqual({ track_unread: 1 });
  });

  it('marcar como abierto solo agrega la fila de quien lo abrió', async () => {
    await insertLead('lead-abierto', { track_unread: 1, notes: 'nota de Andy' });
    const cookie = await sessionFor('u-owner', 'owner');
    const lead = () => env.DB.prepare("SELECT * FROM leads WHERE id = 'lead-abierto'").first();
    const before = JSON.stringify(await lead());

    const res = await api('/api/leads/lead-abierto/read', { cookie });

    expect(res.status).toBe(204);
    expect(JSON.stringify(await lead())).toBe(before);
    const reads = await env.DB.prepare('SELECT user_id, lead_id FROM lead_reads').all();
    expect(reads.results).toEqual([{ user_id: 'u-owner', lead_id: 'lead-abierto' }]);
    expect(await env.DB.prepare('SELECT count(*) AS n FROM lead_events').first()).toEqual({ n: 0 });
  });
  // Campos en modo hoja (asignar, reprocesar sin pisar datos, avisos): test/admin/routes.test.ts
  // corre en el modo con que arranca la base, que es hoja.
});

describe('la base arranca en modo hoja', () => {
  it('la migración deja hoja y la API lo informa', async () => {
    await env.DB.prepare("UPDATE app_settings SET work_mode = 'hoja'").run();
    expect(await readWorkMode(env.DB)).toBe('hoja');
    const cookie = await sessionFor('u-owner', 'owner');
    const res = await api('/api/work-mode', { method: 'GET', cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.json()).toEqual({ mode: 'hoja' });
    await setMode('app');
    const again = await api('/api/work-mode', { method: 'GET', cookie });
    expect(await again.json()).toEqual({ mode: 'app' });
  });

  it('sin sesión, /api/work-mode responde 401', async () => {
    expect((await api('/api/work-mode', { method: 'GET' })).status).toBe(401);
  });
});

// Esta app de prueba tiene una ruta inventada que edita un cliente, para comprobar que la revisión
// niega por omisión aunque nadie la haya puesto en una lista.
describe('requireAppMode con una ruta que edita un cliente', () => {
  const probe = new Hono<AppEnv>().basePath('/api');
  probe.use('*', requireAppMode);
  probe.patch('/leads/:id', async (c) => {
    await c.env.DB.prepare("UPDATE leads SET notes = 'cambiada' WHERE id = ?")
      .bind(c.req.param('id'))
      .run();
    return c.json({ ok: true });
  });
  probe.get('/leads/:id', (c) => c.json({ ok: true }));
  probe.notFound((c) => c.json({ error: 'not_found' }, 404));

  const patch = (path = '/api/leads/lead-1') => probe.request(path, { method: 'PATCH' }, env);
  const notes = async () =>
    (await env.DB.prepare("SELECT notes FROM leads WHERE id = 'lead-1'").first<{ notes: string }>())
      ?.notes;

  beforeEach(() => insertLead('lead-1', { notes: 'original' }));

  it('en modo hoja responde 409 y no escribe', async () => {
    const res = await patch();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'sheet_mode' });
    expect(await notes()).toBe('original');
    expect(logs.join('\n')).toContain('"route":"PATCH /api/leads/:id"');
  });

  it('en modo app escribe', async () => {
    await setMode('app');
    expect((await patch()).status).toBe(200);
    expect(await notes()).toBe('cambiada');
  });

  it('sin la fila de ajustes se trata como hoja', async () => {
    await env.DB.prepare('DELETE FROM app_settings').run();
    try {
      expect(await readWorkMode(env.DB)).toBe('hoja');
      expect((await patch()).status).toBe(409);
      expect(await notes()).toBe('original');
    } finally {
      await env.DB.prepare(
        "INSERT INTO app_settings (id, work_mode, work_mode_changed_at) VALUES ('settings', 'hoja', '2026-12-30T12:00:00.000Z')",
      ).run();
    }
  });

  it('una ruta que no existe sigue respondiendo 404', async () => {
    const res = await probe.request('/api/leads/lead-1/otra', { method: 'POST' }, env);
    expect(res.status).toBe(404);
  });

  it('las lecturas funcionan en modo hoja', async () => {
    expect((await probe.request('/api/leads/lead-1', {}, env)).status).toBe(200);
  });
});

async function sign(text: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(env.TALLY_SIGNING_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(text)));
  return btoa(String.fromCharCode(...mac));
}
