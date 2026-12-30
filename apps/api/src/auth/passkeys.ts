// Registro y uso de llaves de acceso con @simplewebauthn/server. Aquí no hay criptografía propia:
// la biblioteca verifica firmas, retos, origen y RP ID.
//
// Alta: solo con un código de un uso (invitación o recuperación) generado fuera de la app.
// Cada reto se borra al usarse, sirva o no, y vence a los 5 minutos.

import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { formatAccessCode, generateAccessCode, normalizeAccessCode, sha256Hex } from '@oht/shared';
import type { CurrentUser } from '@oht/shared';
import { logEvent } from '../log';
import { newSession, type NewSession } from './session';

export const RP_NAME = 'Oh Happy Trip';
const CHALLENGE_MS = 5 * 60 * 1000;
export const RECOVERY_CODES = 8;

export type CodeKind = 'invite' | 'recovery';

/** Dónde vive la app: el RP ID es el nombre completo del host (workers.dev es sufijo público). */
export interface RelyingParty {
  id: string;
  origin: string;
}

export type FlowError = 'invalid_code' | 'invalid_challenge' | 'verification_failed';
export type FlowResult<T> = { ok: true; value: T } | { ok: false; error: FlowError };

const fail = (error: FlowError): { ok: false; error: FlowError } => ({ ok: false, error });

export interface SignedIn {
  user: CurrentUser & { id: string };
  session: NewSession;
  recoveryCodes?: string[];
}

interface CodeRow {
  code_hash: string;
  user_id: string;
  name: string;
  email: string;
  role: CurrentUser['role'];
}

async function findCode(
  db: D1Database,
  kind: CodeKind,
  input: unknown,
  nowIso: string,
): Promise<CodeRow | null> {
  if (typeof input !== 'string') return null;
  const code = normalizeAccessCode(input);
  if (!code) return null;
  return db
    .prepare(
      `SELECT c.code_hash, u.id AS user_id, u.name, u.email, u.role
         FROM access_codes c JOIN users u ON u.id = c.user_id
        WHERE c.code_hash = ? AND c.kind = ? AND c.used_at IS NULL
          AND (c.expires_at IS NULL OR c.expires_at > ?) AND u.disabled_at IS NULL`,
    )
    .bind(await sha256Hex(code), kind, nowIso)
    .first<CodeRow>();
}

async function storeChallenge(
  db: D1Database,
  purpose: 'register' | 'login',
  userId: string | null,
  challenge: string,
  now: Date,
): Promise<string> {
  const id = crypto.randomUUID();
  await db
    .prepare(
      'INSERT INTO auth_challenges (id, user_id, purpose, challenge, expires_at) VALUES (?, ?, ?, ?, ?)',
    )
    .bind(id, userId, purpose, challenge, new Date(now.getTime() + CHALLENGE_MS).toISOString())
    .run();
  return id;
}

/** Borra el reto y lo devuelve si seguía vigente. Un reto nunca sirve dos veces. */
async function consumeChallenge(
  db: D1Database,
  id: unknown,
  purpose: 'register' | 'login',
  nowIso: string,
): Promise<{ userId: string | null; challenge: string } | null> {
  if (typeof id !== 'string' || id.length > 64) return null;
  const row = await db
    .prepare(
      'DELETE FROM auth_challenges WHERE id = ? AND purpose = ? RETURNING user_id, challenge, expires_at',
    )
    .bind(id, purpose)
    .first<{ user_id: string | null; challenge: string; expires_at: string }>();
  if (!row || row.expires_at <= nowIso) return null;
  return { userId: row.user_id, challenge: row.challenge };
}

const sessionInsert = (db: D1Database, s: NewSession, userId: string, guard?: string) =>
  db
    .prepare(
      `INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
       SELECT ?, ?, ?, ? ${guard ? 'WHERE EXISTS (SELECT 1 FROM access_codes WHERE code_hash = ? AND used_at IS NULL)' : ''}`,
    )
    .bind(...[s.tokenHash, userId, s.createdAt, s.expiresAt, ...(guard ? [guard] : [])]);

// ---------- Alta de una llave (invitación o recuperación) ----------

export async function registrationOptions(
  db: D1Database,
  rp: RelyingParty,
  kind: CodeKind,
  code: unknown,
  now: Date = new Date(),
): Promise<FlowResult<{ challengeId: string; options: PublicKeyCredentialCreationOptionsJSON }>> {
  const found = await findCode(db, kind, code, now.toISOString());
  if (!found) {
    logEvent('auth_code_rejected', { kind, stage: 'options' });
    return fail('invalid_code');
  }
  const { results: existing } = await db
    .prepare('SELECT credential_id, transports FROM passkeys WHERE user_id = ?')
    .bind(found.user_id)
    .all<{ credential_id: string; transports: string | null }>();

  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: rp.id,
    userID: new TextEncoder().encode(found.user_id),
    userName: found.email,
    userDisplayName: found.name,
    attestationType: 'none',
    timeout: CHALLENGE_MS,
    // No registrar dos veces la misma llave para la misma persona.
    excludeCredentials: existing.map((p) => ({
      id: p.credential_id,
      ...(p.transports ? { transports: JSON.parse(p.transports) as string[] } : {}),
    })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  const challengeId = await storeChallenge(db, 'register', found.user_id, options.challenge, now);
  return { ok: true, value: { challengeId, options } };
}

export async function registerPasskey(
  db: D1Database,
  rp: RelyingParty,
  kind: CodeKind,
  input: { code: unknown; challengeId: unknown; response: unknown },
  now: Date = new Date(),
): Promise<FlowResult<SignedIn>> {
  const nowIso = now.toISOString();
  const challenge = await consumeChallenge(db, input.challengeId, 'register', nowIso);
  if (!challenge?.userId) return fail('invalid_challenge');
  const found = await findCode(db, kind, input.code, nowIso);
  if (found?.user_id !== challenge.userId) {
    logEvent('auth_code_rejected', { kind, stage: 'verify' });
    return fail('invalid_code');
  }

  let registration;
  try {
    registration = await verifyRegistrationResponse({
      response: input.response as RegistrationResponseJSON,
      expectedChallenge: challenge.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.id,
      requireUserVerification: true,
    });
  } catch (error) {
    logEvent('auth_register_failed', { userId: found.user_id, error: errorName(error) });
    return fail('verification_failed');
  }
  if (!registration.verified) return fail('verification_failed');
  const { credential } = registration.registrationInfo;

  // Códigos de recuperación nuevos solo si no le queda ninguno sin usar (además del actual).
  const remaining = await db
    .prepare(
      `SELECT count(*) AS n FROM access_codes
        WHERE user_id = ? AND kind = 'recovery' AND used_at IS NULL AND code_hash != ?`,
    )
    .bind(found.user_id, found.code_hash)
    .first<{ n: number }>();
  const recoveryCodes =
    (remaining?.n ?? 0) === 0
      ? Array.from({ length: RECOVERY_CODES }, () => generateAccessCode())
      : [];

  const session = await newSession(now);
  const unused = 'EXISTS (SELECT 1 FROM access_codes WHERE code_hash = ? AND used_at IS NULL)';
  const guard = `WHERE ${unused}`;
  // Una sola operación: si otro proceso gastó el código primero, nada se escribe ni se borra.
  const statements = [
    db
      .prepare(
        `INSERT INTO passkeys (credential_id, user_id, public_key, counter, transports, created_at)
         SELECT ?, ?, ?, ?, ?, ? ${guard}`,
      )
      .bind(
        credential.id,
        found.user_id,
        credential.publicKey,
        credential.counter,
        credential.transports ? JSON.stringify(credential.transports) : null,
        nowIso,
        found.code_hash,
      ),
    // Quien recupera el acceso perdió su teléfono (o se lo robaron): las sesiones abiertas en
    // otros equipos se cierran. Una invitación para otro dispositivo no cierra nada.
    ...(kind === 'recovery'
      ? [
          db
            .prepare(`DELETE FROM sessions WHERE user_id = ? AND ${unused}`)
            .bind(found.user_id, found.code_hash),
        ]
      : []),
    sessionInsert(db, session, found.user_id, found.code_hash),
    ...(await Promise.all(
      recoveryCodes.map(async (code) =>
        db
          .prepare(
            `INSERT INTO access_codes (code_hash, user_id, kind) SELECT ?, ?, 'recovery' ${guard}`,
          )
          .bind(await sha256Hex(code), found.user_id, found.code_hash),
      ),
    )),
    db
      .prepare('UPDATE access_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL')
      .bind(nowIso, found.code_hash),
  ];

  let claimed: boolean;
  let sessionsClosed = 0;
  try {
    const results = await db.batch(statements);
    claimed = results.at(-1)?.meta.changes === 1;
    if (kind === 'recovery') sessionsClosed = results[1]?.meta.changes ?? 0;
  } catch (error) {
    // Llave ya registrada (credential_id repetido) u otra falla de D1: nada quedó escrito.
    logEvent('auth_register_failed', { userId: found.user_id, error: errorName(error) });
    return fail('verification_failed');
  }
  if (!claimed) return fail('invalid_code');

  logEvent('auth_passkey_registered', {
    userId: found.user_id,
    kind,
    recoveryCodes: recoveryCodes.length,
    sessionsClosed,
  });
  return {
    ok: true,
    value: {
      user: { id: found.user_id, name: found.name, role: found.role },
      session,
      ...(recoveryCodes.length > 0 ? { recoveryCodes: recoveryCodes.map(formatAccessCode) } : {}),
    },
  };
}

// ---------- Entrar con una llave ----------

export async function authenticationOptions(
  db: D1Database,
  rp: RelyingParty,
  now: Date = new Date(),
): Promise<{ challengeId: string; options: PublicKeyCredentialRequestOptionsJSON }> {
  // Sin allowCredentials: el iPhone ofrece la llave guardada para este dominio.
  const options = await generateAuthenticationOptions({
    rpID: rp.id,
    userVerification: 'required',
    timeout: CHALLENGE_MS,
  });
  const challengeId = await storeChallenge(db, 'login', null, options.challenge, now);
  return { challengeId, options };
}

interface PasskeyRow {
  credential_id: string;
  public_key: ArrayBuffer;
  counter: number;
  transports: string | null;
  user_id: string;
  name: string;
  role: CurrentUser['role'];
}

export async function authenticate(
  db: D1Database,
  rp: RelyingParty,
  input: { challengeId: unknown; response: unknown },
  now: Date = new Date(),
): Promise<FlowResult<SignedIn>> {
  const nowIso = now.toISOString();
  const challenge = await consumeChallenge(db, input.challengeId, 'login', nowIso);
  if (!challenge) return fail('invalid_challenge');

  const response = input.response as Partial<AuthenticationResponseJSON> | null;
  const credentialId = typeof response?.id === 'string' ? response.id : null;
  if (!credentialId || credentialId.length > 1024) return fail('verification_failed');
  const passkey = await db
    .prepare(
      `SELECT p.credential_id, p.public_key, p.counter, p.transports, u.id AS user_id, u.name, u.role
         FROM passkeys p JOIN users u ON u.id = p.user_id
        WHERE p.credential_id = ? AND u.disabled_at IS NULL`,
    )
    .bind(credentialId)
    .first<PasskeyRow>();
  if (!passkey) {
    logEvent('auth_login_failed', { reason: 'unknown_credential' });
    return fail('verification_failed');
  }
  // La llave dice de quién es; debe coincidir con el dueño registrado.
  const userHandle = response?.response?.userHandle;
  if (userHandle && userHandle !== isoBase64URL.fromUTF8String(passkey.user_id)) {
    logEvent('auth_login_failed', { userId: passkey.user_id, reason: 'user_handle' });
    return fail('verification_failed');
  }

  let authentication;
  try {
    authentication = await verifyAuthenticationResponse({
      response: response as AuthenticationResponseJSON,
      expectedChallenge: challenge.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.id,
      requireUserVerification: true,
      credential: {
        id: passkey.credential_id,
        publicKey: new Uint8Array(passkey.public_key),
        counter: passkey.counter,
        ...(passkey.transports ? { transports: JSON.parse(passkey.transports) as string[] } : {}),
      },
    });
  } catch (error) {
    logEvent('auth_login_failed', { userId: passkey.user_id, error: errorName(error) });
    return fail('verification_failed');
  }
  if (!authentication.verified) return fail('verification_failed');

  const session = await newSession(now);
  await db.batch([
    db
      .prepare('UPDATE passkeys SET counter = ?, last_used_at = ? WHERE credential_id = ?')
      .bind(authentication.authenticationInfo.newCounter, nowIso, passkey.credential_id),
    sessionInsert(db, session, passkey.user_id),
  ]);
  logEvent('auth_login', { userId: passkey.user_id });
  return {
    ok: true,
    value: { user: { id: passkey.user_id, name: passkey.name, role: passkey.role }, session },
  };
}

function errorName(error: unknown): string {
  // El mensaje puede traer datos de la respuesta; basta el nombre del error.
  return error instanceof Error ? error.name : 'unknown_error';
}
