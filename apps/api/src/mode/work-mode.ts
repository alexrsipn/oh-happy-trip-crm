// Modo de trabajo (docs/fase-2.md, «Convivir con el monitoreo»; docs/diseno.md, Modo de trabajo).
//
// En modo hoja la hoja es la oficial: la API rechaza todo lo que edita clientes. Una sola
// revisión, `requireAppMode`, protege todas las escrituras y niega por omisión, igual que
// PUBLIC_ROUTES: una ruta nueva que escribe queda bloqueada en modo hoja aunque nadie se acuerde.
// Lo que sigue funcionando en los dos modos va en SHEET_MODE_WRITES.

import { isWorkMode, SHEET_MODE_ERROR, type WorkMode } from '@oht/shared';
import type { Context } from 'hono';
import { defineMiddleware } from 'hono/handler';
import { matchedRoutes } from 'hono/route';
import type { AppEnv } from '../auth/context';
import { logEvent } from '../log';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Escrituras que funcionan en los dos modos, como `MÉTODO ruta` registrada en Hono.
 * - El webhook nunca depende del modo (regla 1); el cron no pasa por aquí.
 * - Entrar, salir, invitación y recuperación no tocan clientes.
 * - Campos solo llena datos vacíos y cierra avisos (decisión del 2026-12-29).
 */
export const SHEET_MODE_WRITES: readonly string[] = [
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
];

/**
 * El modo guardado. Sin la fila o con un valor desconocido, `hoja`: ante la duda, no se edita.
 * La importación usa la condición contraria (IMPORT_ALLOWED_SQL), así que ninguna de las dos
 * escribe si el ajuste falta.
 */
export async function readWorkMode(db: D1Database): Promise<WorkMode> {
  const row = await db
    .prepare("SELECT work_mode FROM app_settings WHERE id = 'settings'")
    .first<{ work_mode: string }>();
  return row && isWorkMode(row.work_mode) ? row.work_mode : 'hoja';
}

/** Condición SQL para escribir solo en modo hoja: la importación la lleva en cada sentencia. */
export const IMPORT_ALLOWED_SQL =
  "EXISTS (SELECT 1 FROM app_settings WHERE id = 'settings' AND work_mode = 'hoja')";

/** La ruta que va a responder: la última que coincidió y no es un middleware. */
function handlerRoute(c: Context<AppEnv>): string | null {
  const last = matchedRoutes(c).at(-1);
  return last && last.method !== 'ALL' ? `${last.method} ${last.path}` : null;
}

export const requireAppMode = defineMiddleware<AppEnv>(async (c, next) => {
  if (SAFE_METHODS.has(c.req.method)) return next();
  const route = handlerRoute(c);
  // Sin ruta que responda, la petición termina en 404 sin escribir nada.
  if (route === null || SHEET_MODE_WRITES.includes(route)) return next();
  if ((await readWorkMode(c.env.DB)) === 'app') return next();
  logEvent('sheet_mode_rejected', { method: c.req.method, route });
  return c.json({ error: SHEET_MODE_ERROR }, 409);
});
