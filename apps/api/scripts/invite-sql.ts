// SQL de una invitación. Lo usa scripts/invite.ts y lo prueban test/auth/*.test.ts.
// Sin dependencias de Node ni del Worker: solo crypto y el código compartido.

import {
  formatAccessCode,
  generateAccessCode,
  sha256Hex,
} from '../../../packages/shared/src/access-code.ts';

export const INVITE_HOURS = 72;
export const ROLES = ['owner', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export interface InviteInput {
  name: string;
  email: string;
  role: Role;
}

export interface Invite {
  /** Para la persona invitada, en grupos de cinco. Nunca se guarda. */
  code: string;
  codeHash: string;
  expiresAt: string;
  /** Crea al usuario si no existe y su invitación; la última consulta confirma el resultado. */
  sql: string;
}

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Devuelve los errores en español; lista vacía si todo está bien. */
export function validateInvite(input: Partial<Record<keyof InviteInput, unknown>>): string[] {
  const errors: string[] = [];
  if (typeof input.name !== 'string' || input.name.trim() === '' || input.name.length > 100)
    errors.push('--name: nombre de 1 a 100 caracteres');
  if (typeof input.email !== 'string' || !EMAIL.test(input.email) || input.email.length > 254)
    errors.push('--email: correo válido');
  if (!ROLES.includes(input.role as Role)) errors.push('--role: owner o admin');
  return errors;
}

/** Literal de SQLite: duplica las comillas simples. */
export const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;

export async function buildInvite(input: InviteInput, now: Date = new Date()): Promise<Invite> {
  const raw = generateAccessCode();
  const codeHash = await sha256Hex(raw);
  const expiresAt = new Date(now.getTime() + INVITE_HOURS * 60 * 60 * 1000).toISOString();
  const email = quote(input.email.trim().toLowerCase());
  const sql = [
    // Si ya existe (otro dispositivo), se conserva tal cual: el script no cambia nombre ni rol.
    `INSERT INTO users (id, name, email, role, created_at) VALUES (${quote(`usr_${crypto.randomUUID()}`)}, ${quote(input.name.trim())}, ${email}, ${quote(input.role)}, ${quote(now.toISOString())}) ON CONFLICT (email) DO NOTHING;`,
    `INSERT INTO access_codes (code_hash, user_id, kind, expires_at) SELECT ${quote(codeHash)}, id, 'invite', ${quote(expiresAt)} FROM users WHERE email = ${email} AND disabled_at IS NULL;`,
    `SELECT u.id, u.role, u.disabled_at IS NOT NULL AS disabled, (SELECT count(*) FROM access_codes c WHERE c.code_hash = ${quote(codeHash)}) AS invites FROM users u WHERE u.email = ${email};`,
  ].join('\n');
  return { code: formatAccessCode(raw), codeHash, expiresAt, sql };
}
