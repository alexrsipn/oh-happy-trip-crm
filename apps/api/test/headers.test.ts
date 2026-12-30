// Encabezados de seguridad de la API (tarea 10). Las páginas los reciben de
// apps/web/public/_headers; lo que responde el Worker los pone src/index.ts.

import { exports } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

const EXPECTED = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  // El mismo que las páginas en apps/web/public/_headers.
  'strict-transport-security': 'max-age=15552000; includeSubDomains',
};

describe('encabezados de seguridad de /api/*', () => {
  const cases: [string, string, RequestInit?][] = [
    ['pública', 'http://localhost/api/health'],
    ['sin sesión (401)', 'http://localhost/api/leads'],
    ['ruta desconocida (401)', 'http://localhost/api/no-existe'],
    ['origen ajeno (403)', 'http://localhost/api/auth/logout', { method: 'POST' }],
  ];

  for (const [name, url, init] of cases) {
    it(`van en toda respuesta: ${name}`, async () => {
      const res = await exports.default.fetch(url, init);
      for (const [header, value] of Object.entries(EXPECTED)) {
        expect(res.headers.get(header), header).toBe(value);
      }
    });
  }
});
