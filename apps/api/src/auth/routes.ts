// /api/auth/*. Las rutas de entrada y alta son públicas (src/auth/session.ts, PUBLIC_ROUTES)
// y pasan por el límite de intentos; /me y /logout exigen sesión.

import type { AuthVerifyResponse, CurrentUser } from '@oht/shared';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AppEnv } from './context';
import { appOrigin } from './origin';
import {
  authenticate,
  authenticationOptions,
  registerPasskey,
  registrationOptions,
  type CodeKind,
  type FlowError,
  type RelyingParty,
  type SignedIn,
} from './passkeys';
import { limitAuthAttempts } from './rate-limit';
import { clearSessionCookie, setSessionCookie } from './session';
import { logEvent } from '../log';

export const authRoutes = new Hono<AppEnv>();

const STATUS: Record<FlowError, 400 | 401> = {
  invalid_code: 400,
  invalid_challenge: 400,
  verification_failed: 401,
};

function relyingParty(c: Context): RelyingParty {
  const url = appOrigin(c);
  return { id: url.hostname, origin: url.origin };
}

async function readBody(c: Context): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await c.req.json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function signedIn(c: Context, result: SignedIn) {
  setSessionCookie(c, result.session.token, result.session.expiresAt);
  const body: AuthVerifyResponse = {
    user: { name: result.user.name, role: result.user.role },
    ...(result.recoveryCodes ? { recoveryCodes: result.recoveryCodes } : {}),
  };
  return c.json(body);
}

authRoutes.use('*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
});
// Una respuesta de WebAuthn pesa pocos KB.
authRoutes.use(
  '*',
  bodyLimit({ maxSize: 32 * 1024, onError: (c) => c.json({ error: 'invalid_request' }, 413) }),
);
for (const path of ['/login/*', '/invite/*', '/recovery/*'])
  authRoutes.use(path, limitAuthAttempts);

authRoutes.post('/login/options', async (c) =>
  c.json(await authenticationOptions(c.env.DB, relyingParty(c))),
);

authRoutes.post('/login/verify', async (c) => {
  const body = await readBody(c);
  if (!body) return c.json({ error: 'invalid_request' }, 400);
  const result = await authenticate(c.env.DB, relyingParty(c), {
    challengeId: body['challengeId'],
    response: body['response'],
  });
  if (!result.ok) return c.json({ error: result.error }, STATUS[result.error]);
  return signedIn(c, result.value);
});

for (const kind of ['invite', 'recovery'] as const satisfies CodeKind[]) {
  authRoutes.post(`/${kind}/options`, async (c) => {
    const body = await readBody(c);
    if (!body) return c.json({ error: 'invalid_request' }, 400);
    const result = await registrationOptions(c.env.DB, relyingParty(c), kind, body['code']);
    if (!result.ok) return c.json({ error: result.error }, STATUS[result.error]);
    return c.json(result.value);
  });

  authRoutes.post(`/${kind}/verify`, async (c) => {
    const body = await readBody(c);
    if (!body) return c.json({ error: 'invalid_request' }, 400);
    const result = await registerPasskey(c.env.DB, relyingParty(c), kind, {
      code: body['code'],
      challengeId: body['challengeId'],
      response: body['response'],
    });
    if (!result.ok) return c.json({ error: result.error }, STATUS[result.error]);
    return signedIn(c, result.value);
  });
}

authRoutes.get('/me', (c) => {
  const { name, role } = c.get('user');
  return c.json<CurrentUser>({ name, role });
});

/** Cierre real: la sesión se borra de la base, no solo la cookie. */
authRoutes.post('/logout', async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?')
    .bind(c.get('sessionHash'))
    .run();
  clearSessionCookie(c);
  logEvent('auth_logout', { userId: c.get('user').id });
  return c.json({ status: 'signed_out' });
});
