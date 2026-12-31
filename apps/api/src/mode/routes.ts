// GET /api/work-mode: la web lo lee al entrar y al volver a la app, y oculta lo que no aplica.
// Exige sesión (requireSession en src/index.ts). No hay ruta para cambiarlo: lo cambia Alex con
// `npm run mode` (docs/diseno.md).

import type { WorkModeResponse } from '@oht/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../auth/context';
import { readWorkMode } from './work-mode';

export const workModeRoutes = new Hono<AppEnv>();

workModeRoutes.get('/', async (c) => {
  c.header('cache-control', 'private, no-store');
  return c.json<WorkModeResponse>({ mode: await readWorkMode(c.env.DB) });
});
