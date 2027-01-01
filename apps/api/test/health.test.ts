import { exports } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { app } from '../src/index';

describe('GET /api/health', () => {
  it('responde 200 con status ok', async () => {
    const res = await exports.default.fetch('http://localhost/api/health');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });
});

describe('rutas /api desconocidas', () => {
  it('sin sesión responden 401 en JSON: se niega por omisión', async () => {
    const res = await exports.default.fetch('http://localhost/api/no-existe');

    expect(res.status).toBe(401);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({ error: 'unauthorized' });
  });
  // Con sesión responden 404: test/auth/access.test.ts.
});

describe('errores no previstos', () => {
  it('responden 500 en JSON genérico, sin detalles', async () => {
    const { env } = await import('cloudflare:workers');
    await env.DB.prepare('ALTER TABLE sessions RENAME TO sessions_fuera').run();
    try {
      const res = await exports.default.fetch('http://localhost/api/auth/me', {
        headers: { cookie: `__Host-oht_session=${'A'.repeat(43)}` },
      });
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: 'internal_error' });
    } finally {
      await env.DB.prepare('ALTER TABLE sessions_fuera RENAME TO sessions').run();
    }
  });
});

describe('router', () => {
  // src/index.ts: SmartRouter construye dos routers en la primera solicitud de cada isolate.
  it('es TrieRouter desde el arranque, no SmartRouter', async () => {
    expect(app.router.name).toBe('TrieRouter');
    await exports.default.fetch('http://localhost/api/health');
    expect(app.router.name).toBe('TrieRouter');
  });
});
