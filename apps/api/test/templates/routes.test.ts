// Fase 2, tarea 5: plantillas de WhatsApp. Los textos iniciales son los de la migración.

import { env } from 'cloudflare:workers';
import {
  LEAD_STATUSES,
  TEMPLATE_FOR_STATUS,
  TEMPLATE_IDS,
  TEMPLATE_MAX_BODY,
  TEMPLATE_MAX_NAME,
  unknownVariables,
  type TemplateConflictResponse,
  type TemplatesResponse,
  type TemplateUpdateResponse,
} from '@oht/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { api } from '../auth/helpers';
import { sessionFor, setMode } from '../mode/helpers';

let owner = '';
let admin = '';
let seed: Record<string, unknown>[] = [];

beforeEach(async () => {
  seed = (await env.DB.prepare('SELECT * FROM message_templates').all()).results;
  await env.DB.batch(['sessions', 'users'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  owner = await sessionFor('u-owner', 'owner');
  admin = await sessionFor('u-admin', 'admin');
  await setMode('app');
});

afterEach(async () => {
  await env.DB.batch(
    seed.map((t) =>
      env.DB.prepare(
        'UPDATE message_templates SET name = ?, body = ?, version = ?, updated_by = NULL WHERE id = ?',
      ).bind(t['name'], t['body'], t['version'], t['id']),
    ),
  );
  await setMode('hoja');
});

const list = async (cookie = owner) => {
  const res = await api('/api/templates', { method: 'GET', cookie });
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  return (await res.json<TemplatesResponse>()).templates;
};
const save = (id: string, body: unknown, cookie = owner) =>
  api(`/api/templates/${id}`, { method: 'PUT', body, cookie });
const one = async (id: string) => (await list()).find((t) => t.id === id);

describe('plantillas', () => {
  it('la migración deja las cuatro, en orden y sin datos desconocidos', async () => {
    const templates = await list();
    expect(templates.map((t) => t.id)).toEqual([...TEMPLATE_IDS]);
    for (const t of templates) {
      expect(unknownVariables(t.body), t.id).toEqual([]);
      expect(t.body.length).toBeLessThanOrEqual(TEMPLATE_MAX_BODY);
      expect(t.version).toBe(1);
    }
    expect(templates[0]?.body).toContain('Hola 👋🏻\n\nSoy Andy Lugo');
    for (const { id } of LEAD_STATUSES) expect(TEMPLATE_IDS).toContain(TEMPLATE_FOR_STATUS[id]);
  });

  it('las editan los dos roles; acentos, emojis y saltos de línea quedan igual', async () => {
    const body = '¡Hola, {nombre}! 🏝️\r\n\r\nTu viaje a {destino} 👨‍👩‍👧';
    const res = await save('seguimiento', { version: 1, name: '  Dar   seguimiento 2 ', body });
    expect(res.status).toBe(200);
    expect((await res.json<TemplateUpdateResponse>()).template).toEqual({
      id: 'seguimiento',
      name: 'Dar seguimiento 2',
      body: '¡Hola, {nombre}! 🏝️\n\nTu viaje a {destino} 👨‍👩‍👧',
      version: 2,
    });
    expect((await save('seguimiento', { version: 2, name: 'Otra', body: 'x' }, admin)).status).toBe(
      200,
    );
    expect(await one('seguimiento')).toMatchObject({ name: 'Otra', version: 3 });
  });

  it('dos personas no se pisan; repetir el mismo cambio no es un conflicto', async () => {
    const mine = { version: 1, name: 'Mía', body: 'Mi texto' };
    expect((await save('apertura', mine)).status).toBe(200);
    const again = await save('apertura', mine);
    expect(again.status).toBe(200);
    expect((await again.json<TemplateUpdateResponse>()).template.version).toBe(2);

    const late = await save('apertura', { version: 1, name: 'Tarde', body: 'Otro' }, admin);
    expect(late.status).toBe(409);
    expect(await late.json<TemplateConflictResponse>()).toMatchObject({
      error: 'conflict',
      template: { name: 'Mía', body: 'Mi texto', version: 2 },
    });
  });

  it('rechaza lo que no es válido sin tocar nada', async () => {
    const before = JSON.stringify(await list());
    const ok = { version: 1, name: 'Nombre', body: 'Texto' };
    for (const bad of [
      null,
      {},
      { ...ok, version: 0 },
      { ...ok, version: '1' },
      { ...ok, name: '  ' },
      { ...ok, name: 'n'.repeat(TEMPLATE_MAX_NAME + 1) },
      { ...ok, body: ' \n ' },
      { ...ok, body: 'b'.repeat(TEMPLATE_MAX_BODY + 1) },
    ]) {
      const res = await save('confirmar', bad);
      expect(res.status, JSON.stringify(bad).slice(0, 80)).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_request' });
    }
    const unknown = await save('confirmar', { ...ok, body: 'Hola {nombre}, hotel {hotel}' });
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toEqual({ error: 'unknown_variable' });
    expect((await save('inventada', ok)).status).toBe(404);
    expect(JSON.stringify(await list())).toBe(before);
  });

  it('en modo hoja se leen pero no se editan; sin sesión, nada', async () => {
    await setMode('hoja');
    expect(await list(admin)).toHaveLength(4);
    const res = await save('confirmar', { version: 1, name: 'N', body: 'B' });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'sheet_mode' });
    expect((await api('/api/templates', { method: 'GET' })).status).toBe(401);
    expect((await api('/api/templates/confirmar', { method: 'PUT', body: {} })).status).toBe(401);
  });
});
