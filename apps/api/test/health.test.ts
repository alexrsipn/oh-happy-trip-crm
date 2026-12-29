import { exports } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

describe('GET /api/health', () => {
  it('responde 200 con status ok', async () => {
    const res = await exports.default.fetch('http://localhost/api/health');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });
});

describe('rutas /api desconocidas', () => {
  it('responden 404 en JSON', async () => {
    const res = await exports.default.fetch('http://localhost/api/no-existe');

    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({ error: 'not_found' });
  });
});
