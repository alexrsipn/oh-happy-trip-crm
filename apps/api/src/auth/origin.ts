// Regla de mismo origen: la web y la API viven en el mismo dominio (CLAUDE.md).
// Toda escritura exige `Origin` igual al de la app; la de Tally no trae Origin y la protege su firma.
// El middleware `csrf` de Hono no sirve aquí: solo revisa formularios, no peticiones JSON.

import type { Context } from 'hono';
import { defineMiddleware } from 'hono/handler';
import { logEvent } from '../log';
import type { AppEnv } from './context';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const TALLY_WEBHOOK_PATH = '/api/webhooks/tally';

/**
 * Origen de la app: el de la propia petición. El navegador no puede falsear `Origin`, y una
 * llave de acceso queda ligada a este dominio, así que al cambiar de dominio no hay que tocar
 * configuración (sí registrar las llaves de nuevo).
 */
export function appOrigin(c: Context): URL {
  return new URL(new URL(c.req.url).origin);
}

export const requireSameOrigin = defineMiddleware<AppEnv>(async (c, next) => {
  if (SAFE_METHODS.has(c.req.method) || c.req.path === TALLY_WEBHOOK_PATH) return next();
  const origin = c.req.header('origin');
  if (origin !== appOrigin(c).origin) {
    logEvent('origin_rejected', { method: c.req.method, path: c.req.path, present: !!origin });
    return c.json({ error: 'forbidden_origin' }, 403);
  }
  return next();
});
