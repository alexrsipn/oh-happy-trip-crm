import { env } from 'cloudflare:workers';
import type { WorkMode } from '@oht/shared';
import { newSession } from '../../src/auth/session';

export async function setMode(mode: WorkMode): Promise<void> {
  await env.DB.prepare("UPDATE app_settings SET work_mode = ? WHERE id = 'settings'")
    .bind(mode)
    .run();
}

/** Usuario inventado con una sesión abierta; devuelve el token de la cookie. */
export async function sessionFor(id: string, role: 'owner' | 'admin'): Promise<string> {
  const session = await newSession(new Date());
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO users (id, name, email, role, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO NOTHING`,
    ).bind(id, `Usuario ${role}`, `${id}@example.com`, role, session.createdAt),
    env.DB.prepare(
      'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    ).bind(session.tokenHash, id, session.createdAt, session.expiresAt),
  ]);
  return session.token;
}

/** Las tablas de clientes. Una escritura bloqueada no debe cambiar ninguna. */
export const LEAD_TABLES = ['leads', 'lead_events', 'submissions', 'lead_reads'] as const;

export async function snapshot(): Promise<string> {
  const tables = await Promise.all(
    LEAD_TABLES.map(
      async (t) => (await env.DB.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all()).results,
    ),
  );
  return JSON.stringify(tables);
}

export async function insertLead(id: string, fields: Record<string, string | number> = {}) {
  const now = '2026-12-30T12:00:00.000Z';
  const row = {
    id,
    origin: 'form',
    name: 'Cliente Inventado',
    status: 'nuevo',
    status_changed_at: now,
    created_at: now,
    updated_at: now,
    ...fields,
  };
  const columns = Object.keys(row);
  await env.DB.prepare(
    `INSERT INTO leads (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
  )
    .bind(...Object.values(row))
    .run();
}
