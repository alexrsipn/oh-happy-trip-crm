// SQL para dar de baja un teléfono perdido o a una persona. Lo usa scripts/revoke.ts y lo prueba
// test/auth/revoke.test.ts. Sin dependencias de Node ni del Worker, como invite-sql.ts.
//
// Cada sentencia se puede repetir sin cambiar el resultado: si wrangler se corta a la mitad,
// se vuelve a correr igual.

import { EMAIL, quote } from './invite-sql.ts';

export interface RevokeInput {
  email: string;
  /** Llaves que se borran, por su `credential_id` tal como lo muestra `--list`. */
  passkeys: string[];
  allPasskeys: boolean;
  /** Borra invitaciones y códigos de recuperación sin usar. */
  codes: boolean;
  /** Desactiva a la persona: ninguna sesión, llave ni código vuelve a servir. */
  disable: boolean;
}

export interface Statement {
  /** Qué hace, para el resumen de la terminal. */
  step: 'disable' | 'passkeys' | 'codes' | 'sessions' | 'list' | 'summary';
  sql: string;
}

/** base64url, como lo guarda @simplewebauthn/server. */
const CREDENTIAL_ID = /^[A-Za-z0-9_-]{1,1024}$/;

/** Devuelve los errores en español; lista vacía si todo está bien. */
export function validateRevoke(input: Partial<RevokeInput>): string[] {
  const errors: string[] = [];
  if (typeof input.email !== 'string' || !EMAIL.test(input.email) || input.email.length > 254)
    errors.push('--email: correo válido');
  for (const id of input.passkeys ?? [])
    if (!CREDENTIAL_ID.test(id)) errors.push(`--passkey: id no válido (${id.slice(0, 20)})`);
  if (input.allPasskeys && (input.passkeys?.length ?? 0) > 0)
    errors.push('--passkey y --all-passkeys no van juntos');
  return errors;
}

const normalized = (email: string) => quote(email.trim().toLowerCase());
const userId = (email: string) => `(SELECT id FROM users WHERE email = ${normalized(email)})`;

/** Lo que tiene la persona; sin filas si el correo no existe. Cierra cada SQL de este archivo. */
export function summary(email: string): Statement {
  return {
    step: 'summary',
    sql: `SELECT u.id, u.disabled_at IS NOT NULL AS disabled, (SELECT count(*) FROM passkeys p WHERE p.user_id = u.id) AS passkeys, (SELECT count(*) FROM sessions s WHERE s.user_id = u.id) AS sessions, (SELECT count(*) FROM access_codes c WHERE c.user_id = u.id AND c.used_at IS NULL) AS codes, (SELECT count(*) FROM push_subscriptions ps WHERE ps.user_id = u.id) AS push FROM users u WHERE u.email = ${normalized(email)};`,
  };
}

/** Solo lectura: las llaves de la persona, para elegir cuál borrar. */
export function listStatements(email: string): Statement[] {
  return [
    {
      step: 'list',
      sql: `SELECT credential_id, created_at, last_used_at FROM passkeys WHERE user_id = ${userId(email)} ORDER BY created_at;`,
    },
    summary(email),
  ];
}

/** Siempre cierra todas sus sesiones; lo demás, solo si se pide. */
export function revokeStatements(input: RevokeInput, now: Date = new Date()): Statement[] {
  const user = userId(input.email);
  const statements: Statement[] = [];
  if (input.disable)
    statements.push({
      step: 'disable',
      sql: `UPDATE users SET disabled_at = ${quote(now.toISOString())} WHERE email = ${normalized(input.email)} AND disabled_at IS NULL;`,
    });
  if (input.allPasskeys)
    statements.push({ step: 'passkeys', sql: `DELETE FROM passkeys WHERE user_id = ${user};` });
  else if (input.passkeys.length > 0)
    statements.push({
      step: 'passkeys',
      sql: `DELETE FROM passkeys WHERE user_id = ${user} AND credential_id IN (${input.passkeys.map(quote).join(', ')});`,
    });
  if (input.codes)
    statements.push({
      step: 'codes',
      sql: `DELETE FROM access_codes WHERE user_id = ${user} AND used_at IS NULL;`,
    });
  statements.push({ step: 'sessions', sql: `DELETE FROM sessions WHERE user_id = ${user};` });
  statements.push(summary(input.email));
  return statements;
}
