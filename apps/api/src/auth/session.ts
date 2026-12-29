// Sesiones: el navegador guarda un token aleatorio en una cookie __Host- HttpOnly; la base solo
// su SHA-256. Duran 30 días y se renuevan al usarse cuando les quedan menos de 15.

import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { sha256Hex } from '@oht/shared';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { defineMiddleware } from 'hono/handler';
import type { AppEnv, SessionUser } from './context';
import { userRoles } from '../db/schema';

/** Con `prefix: 'host'` la cookie se llama `__Host-oht_session`. */
export const SESSION_COOKIE = 'oht_session';
export const SESSION_COOKIE_HEADER_NAME = `__Host-${SESSION_COOKIE}`;
const DAY_MS = 24 * 60 * 60 * 1000;
export const SESSION_DAYS = 30;
export const RENEW_BELOW_DAYS = 15;
/** 32 bytes en base64url, sin relleno. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface NewSession {
  token: string;
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
}

export async function newSession(now: Date): Promise<NewSession> {
  const token = isoBase64URL.fromBuffer(crypto.getRandomValues(new Uint8Array(32)));
  return {
    token,
    tokenHash: await sha256Hex(token),
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + SESSION_DAYS * DAY_MS).toISOString(),
  };
}

export function setSessionCookie(c: Context, token: string, expiresAt: string): void {
  setCookie(c, SESSION_COOKIE, token, {
    prefix: 'host',
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'Lax',
    maxAge: Math.max(0, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000)),
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE, { prefix: 'host', path: '/', secure: true });
}

interface SessionRow {
  expires_at: string;
  id: string;
  name: string;
  role: string;
}

function isRole(value: string): value is SessionUser['role'] {
  return (userRoles as readonly string[]).includes(value);
}

/** Lee y valida la sesión; renueva su vencimiento si hace falta. */
export async function loadSession(
  c: Context<AppEnv>,
  now: Date = new Date(),
): Promise<{ user: SessionUser; tokenHash: string } | null> {
  const token = getCookie(c, SESSION_COOKIE, 'host');
  if (!token || !TOKEN_PATTERN.test(token)) return null;
  const tokenHash = await sha256Hex(token);
  const row = await c.env.DB.prepare(
    `SELECT s.expires_at, u.id, u.name, u.role
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ? AND u.disabled_at IS NULL`,
  )
    .bind(tokenHash, now.toISOString())
    .first<SessionRow>();
  if (!row || !isRole(row.role)) return null;

  if (Date.parse(row.expires_at) - now.getTime() < RENEW_BELOW_DAYS * DAY_MS) {
    const expiresAt = new Date(now.getTime() + SESSION_DAYS * DAY_MS).toISOString();
    await c.env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?')
      .bind(expiresAt, tokenHash)
      .run();
    setSessionCookie(c, token, expiresAt);
  }
  return { user: { id: row.id, name: row.name, role: row.role }, tokenHash };
}

/**
 * Regla 3: todo /api/* exige sesión salvo esta lista. Se niega por omisión: una ruta nueva
 * queda protegida aunque nadie se acuerde de protegerla.
 */
export const PUBLIC_ROUTES: readonly string[] = [
  'GET /api/health',
  'POST /api/webhooks/tally',
  'POST /api/auth/login/options',
  'POST /api/auth/login/verify',
  'POST /api/auth/invite/options',
  'POST /api/auth/invite/verify',
  'POST /api/auth/recovery/options',
  'POST /api/auth/recovery/verify',
];

export function isPublicRoute(method: string, path: string): boolean {
  const normalized = method === 'HEAD' ? 'GET' : method;
  return PUBLIC_ROUTES.includes(`${normalized} ${path}`);
}

export const requireSession = defineMiddleware<AppEnv>(async (c, next) => {
  if (isPublicRoute(c.req.method, c.req.path)) return next();
  const session = await loadSession(c);
  if (!session) return c.json({ error: 'unauthorized' }, 401);
  c.set('user', session.user);
  c.set('sessionHash', session.tokenHash);
  return next();
});
