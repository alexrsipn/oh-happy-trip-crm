// Aceptación de la tarea 6: todas las rutas /api/* sin sesión responden 401 salvo las públicas,
// y la dueña entra como owner y el admin como admin.

import { env, exports } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/index';
import { PUBLIC_ROUTES } from '../../src/auth/session';
import { SoftwareAuthenticator } from './authenticator';
import {
  ADMIN,
  api,
  invite,
  login,
  OWNER,
  registerWith,
  resetAuthTables,
  sessionCookie,
} from './helpers';

beforeEach(resetAuthTables);

/** Todas las rutas registradas en Hono, sin los middleware. */
function registeredRoutes(): string[] {
  const routes = app.routes.filter((r) => r.method !== 'ALL').map((r) => `${r.method} ${r.path}`);
  return [...new Set(routes)].sort();
}

describe('rutas /api/* sin sesión', () => {
  it('la lista de rutas públicas es exactamente la esperada', () => {
    expect([...PUBLIC_ROUTES].sort()).toEqual(
      [
        'GET /api/health',
        'POST /api/webhooks/tally',
        'POST /api/auth/login/options',
        'POST /api/auth/login/verify',
        'POST /api/auth/invite/options',
        'POST /api/auth/invite/verify',
        'POST /api/auth/recovery/options',
        'POST /api/auth/recovery/verify',
      ].sort(),
    );
    // Toda ruta pública existe de verdad.
    for (const route of PUBLIC_ROUTES) expect(registeredRoutes()).toContain(route);
  });

  it('todas responden 401, salvo las públicas', async () => {
    const routes = registeredRoutes();
    expect(routes.length).toBeGreaterThan(PUBLIC_ROUTES.length);

    for (const route of routes) {
      const [method = '', path = ''] = route.split(' ');
      const res = await api(path, { method, ...(method === 'GET' ? {} : { body: {} }) });
      if (PUBLIC_ROUTES.includes(route)) {
        // Pueden rechazar por su cuenta (el webhook responde 401 a una firma inválida),
        // pero nunca por falta de sesión.
        expect(await res.json(), route).not.toEqual({ error: 'unauthorized' });
      } else {
        expect(res.status, route).toBe(401);
        expect(await res.json(), route).toEqual({ error: 'unauthorized' });
      }
    }
  });

  it('también las que no existen, con cualquier método', async () => {
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
      const res = await api('/api/leads', { method });
      expect(res.status, method).toBe(401);
    }
  });

  it('una cookie inventada o vieja no abre sesión', async () => {
    for (const cookie of ['x', 'a'.repeat(43), crypto.randomUUID()]) {
      const res = await api('/api/auth/me', { method: 'GET', cookie });
      expect(res.status).toBe(401);
    }
  });
});

describe('alta con invitación y entrada', () => {
  it('la dueña entra como owner y el admin como admin', async () => {
    for (const person of [OWNER, ADMIN]) {
      const authenticator = new SoftwareAuthenticator();
      const registered = await registerWith(await invite(person), authenticator);
      expect(registered.verifyRes?.status).toBe(200);
      const body = await registered.verifyRes?.json<{
        user: { name: string; role: string };
        recoveryCodes: string[];
      }>();
      expect(body?.user).toEqual({ name: person.name, role: person.role });
      expect(body?.recoveryCodes).toHaveLength(8);
      for (const c of body?.recoveryCodes ?? [])
        expect(c).toMatch(/^([0-9A-Z]{5}-){3}[0-9A-Z]{5}$/);

      // Después, solo con la llave.
      const { res } = await login(authenticator);
      expect(res.status).toBe(200);
      const cookie = sessionCookie(res);
      const me = await api('/api/auth/me', { method: 'GET', cookie });
      expect(me.status).toBe(200);
      expect(await me.json()).toEqual({ name: person.name, role: person.role });
    }
  });

  it('con sesión, una ruta /api desconocida responde 404', async () => {
    const { verifyRes } = await registerWith(await invite());
    const cookie = sessionCookie(verifyRes ?? new Response());
    const res = await api('/api/no-existe', { method: 'GET', cookie });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });

  it('la cookie es __Host-, HttpOnly, Secure, SameSite=Lax y dura 30 días', async () => {
    const { verifyRes } = await registerWith(await invite());
    const header = verifyRes?.headers
      .getSetCookie()
      .find((h) => h.startsWith('__Host-oht_session='));
    expect(header).toBeDefined();
    expect(header).toMatch(/; Path=\//);
    expect(header).toMatch(/; HttpOnly/);
    expect(header).toMatch(/; Secure/);
    expect(header).toMatch(/; SameSite=Lax/);
    expect(header).not.toMatch(/Domain=/i);
    const maxAge = Number(/Max-Age=(\d+)/.exec(header ?? '')?.[1]);
    expect(maxAge).toBeGreaterThan(29 * 86400);
    expect(maxAge).toBeLessThanOrEqual(30 * 86400);
    expect(verifyRes?.headers.get('cache-control')).toBe('no-store');
  });

  it('la base guarda solo hashes: ni el token ni los códigos aparecen', async () => {
    const code = await invite();
    const { verifyRes } = await registerWith(code);
    const token = sessionCookie(verifyRes ?? new Response()) ?? '';
    const { recoveryCodes = [] } = (await verifyRes?.json<{ recoveryCodes?: string[] }>()) ?? {};

    const dump = JSON.stringify([
      await env.DB.prepare('SELECT * FROM sessions').all(),
      await env.DB.prepare('SELECT * FROM access_codes').all(),
    ]);
    const unformatted = [code, ...recoveryCodes].map((c) => c.replaceAll('-', ''));
    for (const secret of [token, code, ...recoveryCodes, ...unformatted]) {
      expect(dump).not.toContain(secret);
    }
    expect(dump).toMatch(/[0-9a-f]{64}/);
  });

  it('cerrar sesión la borra de la base: la misma cookie ya no sirve', async () => {
    const { verifyRes } = await registerWith(await invite());
    const cookie = sessionCookie(verifyRes ?? new Response());

    const out = await api('/api/auth/logout', { cookie });
    expect(out.status).toBe(200);
    expect(out.headers.getSetCookie().join()).toMatch(/__Host-oht_session=; .*Max-Age=0/);
    const count = await env.DB.prepare('SELECT count(*) AS n FROM sessions').first<{ n: number }>();
    expect(count?.n).toBe(0);

    expect((await api('/api/auth/me', { method: 'GET', cookie })).status).toBe(401);
  });

  it('un usuario desactivado pierde su sesión y no puede entrar', async () => {
    const authenticator = new SoftwareAuthenticator();
    const { verifyRes } = await registerWith(await invite(), authenticator);
    const cookie = sessionCookie(verifyRes ?? new Response());
    await env.DB.prepare("UPDATE users SET disabled_at = '2026-12-29T00:00:00.000Z'").run();

    expect((await api('/api/auth/me', { method: 'GET', cookie })).status).toBe(401);
    expect((await login(authenticator)).res.status).toBe(401);
  });

  it('exportar el worker no rompe exports.default', () => {
    expect(typeof exports.default.fetch).toBe('function');
  });
});
