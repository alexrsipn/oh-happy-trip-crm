// Sin abrir (fase 2, tarea 1): llegó de Tally (track_unread) y esa persona no lo ha abierto.
// Una sola condición para la marca de la lista, el número del ícono y el de cada aviso.

/** Condición SQL: el lead `lead` está sin abrir para `user` (un `?` o una columna). */
export function unreadSql(lead: string, user: string): string {
  return `(${lead}.track_unread = 1 AND NOT EXISTS (
    SELECT 1 FROM lead_reads r WHERE r.lead_id = ${lead}.id AND r.user_id = ${user}))`;
}

/** Cuántos leads tiene sin abrir `user` (un `?` o una columna), como subconsulta. */
export function unreadCountSql(user: string): string {
  return `(SELECT COUNT(*) FROM leads u WHERE ${unreadSql('u', user)})`;
}
