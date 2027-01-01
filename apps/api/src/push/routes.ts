// /api/push/*: avisos de cliente nuevo (fase 2, tarea 3). Todas exigen sesión (requireSession en
// src/index.ts); ninguna está en PUBLIC_ROUTES. PUT y DELETE van en SHEET_MODE_WRITES porque no
// tocan clientes: los avisos funcionan en los dos modos.
//
// Solo la dueña (owner) recibe avisos (docs/decisiones.md, fase 2, decisión 4). La suscripción
// queda ligada a la sesión con la que se activó: al borrarse la sesión, se borra también.

import type { PushErrorCode, PushKeyResponse, PushSubscriptionRequest } from '@oht/shared';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AppEnv } from '../auth/context';
import { logEvent } from '../log';
import { isAllowedEndpoint } from './endpoint';
import {
  AUTH_SECRET_BYTES,
  base64UrlDecode,
  importVapidKey,
  P256_PUBLIC_KEY_BYTES,
} from './web-push';

export const pushRoutes = new Hono<AppEnv>();

/** Una suscripción pesa unos cientos de bytes. */
const MAX_BODY_BYTES = 4 * 1024;

function fail(c: Context, error: PushErrorCode, status: 403 | 413 | 422 | 503) {
  return c.json({ error }, status);
}

/** Llave del dispositivo en base64url con el tamaño esperado. */
function hasBytes(value: unknown, bytes: number): value is string {
  if (typeof value !== 'string' || value.length > 128) return false;
  try {
    return base64UrlDecode(value).length === bytes;
  } catch {
    return false;
  }
}

function parseSubscription(body: unknown): PushSubscriptionRequest | null {
  if (typeof body !== 'object' || body === null) return null;
  const { endpoint, keys } = body as Record<string, unknown>;
  if (typeof endpoint !== 'string' || !isAllowedEndpoint(endpoint)) return null;
  if (typeof keys !== 'object' || keys === null) return null;
  const { p256dh, auth } = keys as Record<string, unknown>;
  if (!hasBytes(p256dh, P256_PUBLIC_KEY_BYTES) || !hasBytes(auth, AUTH_SECRET_BYTES)) return null;
  if (base64UrlDecode(p256dh)[0] !== 0x04) return null;
  return { endpoint, keys: { p256dh, auth } };
}

// La llave pública no es secreta; la web la pide antes de que la dueña toque «Activar avisos».
pushRoutes.get('/key', async (c) => {
  try {
    const { publicKey } = await importVapidKey(c.env.VAPID_PRIVATE_JWK);
    return c.json<PushKeyResponse>({ publicKey });
  } catch {
    logEvent('push_not_configured', { route: 'key' });
    return fail(c, 'not_configured', 503);
  }
});

pushRoutes.put(
  '/subscription',
  bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => fail(c, 'invalid_subscription', 413) }),
  async (c) => {
    const user = c.get('user');
    if (user.role !== 'owner') {
      logEvent('push_forbidden', { userId: user.id });
      return fail(c, 'forbidden', 403);
    }
    const subscription = parseSubscription(await c.req.json().catch(() => null));
    if (!subscription) return fail(c, 'invalid_subscription', 422);

    // Upsert por endpoint: el mismo dispositivo queda ligado a la sesión actual, con sus llaves
    // de hoy. Repetirlo no cambia nada más que la fecha.
    const now = new Date().toISOString();
    const row = await c.env.DB.prepare(
      `INSERT INTO push_subscriptions
         (id, session_hash, user_id, endpoint, p256dh, auth, app_origin, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (endpoint) DO UPDATE SET
         session_hash = excluded.session_hash, user_id = excluded.user_id,
         p256dh = excluded.p256dh, auth = excluded.auth, app_origin = excluded.app_origin,
         updated_at = excluded.updated_at
       RETURNING id`,
    )
      .bind(
        crypto.randomUUID(),
        c.get('sessionHash'),
        user.id,
        subscription.endpoint,
        subscription.keys.p256dh,
        subscription.keys.auth,
        new URL(c.req.url).origin,
        now,
        now,
      )
      .first<{ id: string }>();
    logEvent('push_subscribed', { userId: user.id, subscriptionId: row?.id ?? null });
    return c.body(null, 204);
  },
);

/** Borra la suscripción de esta sesión (y sus avisos pendientes). Repetible. */
pushRoutes.delete('/subscription', async (c) => {
  const result = await c.env.DB.prepare('DELETE FROM push_subscriptions WHERE session_hash = ?')
    .bind(c.get('sessionHash'))
    .run();
  logEvent('push_unsubscribed', { userId: c.get('user').id, removed: result.meta.changes });
  return c.body(null, 204);
});
