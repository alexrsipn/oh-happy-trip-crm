import { env, exports } from 'cloudflare:workers';
import { buildInvite, type InviteInput } from '../../scripts/invite-sql';
import { SoftwareAuthenticator } from './authenticator';

export const ORIGIN = 'http://localhost';
export const COOKIE = '__Host-oht_session';

// Personas inventadas; nunca las reales.
export const OWNER: InviteInput = {
  name: 'Dueña de Prueba',
  email: 'duena@example.com',
  role: 'owner',
};
export const ADMIN: InviteInput = {
  name: 'Admin de Prueba',
  email: 'admin@example.com',
  role: 'admin',
};

export async function resetAuthTables(): Promise<void> {
  await env.DB.batch(
    ['sessions', 'auth_challenges', 'access_codes', 'passkeys', 'users'].map((t) =>
      env.DB.prepare(`DELETE FROM ${t}`),
    ),
  );
}

/** Lo mismo que hace `npm run invite`, sobre la base de pruebas. */
export async function invite(input: InviteInput = OWNER, now?: Date): Promise<string> {
  const created = await buildInvite(input, now);
  const statements = created.sql.split('\n').map((s) => env.DB.prepare(s));
  await env.DB.batch(statements);
  return created.code;
}

let ip = 0;

export function api(
  path: string,
  {
    method = 'POST',
    body,
    cookie,
    origin = ORIGIN,
    headers = {},
  }: {
    method?: string;
    body?: unknown;
    cookie?: string | null;
    origin?: string | null;
    headers?: Record<string, string>;
  } = {},
): Promise<Response> {
  // Cada llamada con su propia IP, salvo que la prueba fije una: el límite de intentos es por IP.
  const h: Record<string, string> = {
    'cf-connecting-ip': `10.0.${String(ip++ % 250)}.1`,
    ...headers,
  };
  if (body !== undefined) h['content-type'] = 'application/json';
  if (origin) h['origin'] = origin;
  if (cookie) h['cookie'] = `${COOKIE}=${cookie}`;
  return exports.default.fetch(`${ORIGIN}${path}`, {
    method,
    headers: h,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

/** Valor de la cookie de sesión en la respuesta, o null. */
export function sessionCookie(res: Response): string | null {
  for (const header of res.headers.getSetCookie()) {
    const match = new RegExp(`^${COOKIE}=([^;]*)`).exec(header);
    if (match) return match[1] ?? '';
  }
  return null;
}

interface OptionsBody {
  challengeId: string;
  options: Parameters<SoftwareAuthenticator['register']>[0] & { challenge: string };
}

/** Recorre invitación (o recuperación) completa: opciones, llave y verificación. */
export async function registerWith(
  code: string,
  authenticator = new SoftwareAuthenticator(),
  kind: 'invite' | 'recovery' = 'invite',
) {
  const optionsRes = await api(`/api/auth/${kind}/options`, { body: { code } });
  if (optionsRes.status !== 200) return { optionsRes, authenticator };
  const { challengeId, options } = await optionsRes.json<OptionsBody>();
  const response = await authenticator.register(options);
  const verifyRes = await api(`/api/auth/${kind}/verify`, {
    body: { code, challengeId, response },
  });
  return { optionsRes, verifyRes, authenticator, challengeId, response };
}

export async function login(authenticator: SoftwareAuthenticator, overrides = {}) {
  const optionsRes = await api('/api/auth/login/options');
  const { challengeId, options } = await optionsRes.json<{
    challengeId: string;
    options: { challenge: string; rpId?: string };
  }>();
  const response = await authenticator.authenticate(options, overrides);
  const res = await api('/api/auth/login/verify', { body: { challengeId, response } });
  return { res, challengeId, response };
}
