// Logs estructurados: una línea JSON por evento.
// Regla 5: solo ids, resultados y medidas. Nunca nombres, teléfonos, correos ni secretos.

type LogValue = string | number | boolean | null;

export function logEvent(event: string, fields: Record<string, LogValue | undefined> = {}): void {
  console.log(JSON.stringify({ event, ...fields }));
}

/** Mensaje de D1 de un error de Drizzle, sin los parámetros de la consulta (CLAUDE.md). */
export function d1Message(error: unknown): string {
  const cause = error instanceof Error ? error.cause : undefined;
  if (cause instanceof Error) return cause.message;
  return error instanceof Error ? error.name : 'unknown_error';
}
