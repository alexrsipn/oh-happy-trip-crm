// Límite de intentos en las rutas públicas de acceso (wrangler.jsonc: AUTH_LIMITER).
// Cuenta por IP y por ubicación de Cloudflare, de forma aproximada: frena abusos, no es exacto.
// Si el binding falla, se deja pasar: las llaves no se adivinan y los códigos tienen 100 bits,
// y es peor que Andy no pueda entrar. El log no guarda la IP: logEvent no la lleva y los registros
// de invocación de Cloudflare, que sí guardarían sus encabezados, están apagados (wrangler.jsonc).

import { defineMiddleware } from 'hono/handler';
import { logEvent } from '../log';
import type { AppEnv } from './context';

export const limitAuthAttempts = defineMiddleware<AppEnv>(async (c, next) => {
  const key = c.req.header('cf-connecting-ip') ?? 'sin-ip';
  try {
    const { success } = await c.env.AUTH_LIMITER.limit({ key });
    if (!success) {
      logEvent('auth_rate_limited', { path: c.req.path });
      return c.json({ error: 'too_many_attempts' }, 429);
    }
  } catch (error) {
    logEvent('auth_rate_limit_unavailable', {
      error: error instanceof Error ? error.name : 'unknown_error',
    });
  }
  return next();
});
