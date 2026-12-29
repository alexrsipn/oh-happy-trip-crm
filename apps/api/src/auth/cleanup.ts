// Lo corre el cron: borra retos y sesiones vencidos para que las tablas no crezcan.

import { logEvent } from '../log';

export async function deleteExpiredAuthRows(db: D1Database, now: Date = new Date()): Promise<void> {
  const nowIso = now.toISOString();
  const [challenges, sessions] = await db.batch([
    db.prepare('DELETE FROM auth_challenges WHERE expires_at <= ?').bind(nowIso),
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(nowIso),
  ]);
  logEvent('auth_cleanup', {
    challenges: challenges?.meta.changes ?? 0,
    sessions: sessions?.meta.changes ?? 0,
  });
}
