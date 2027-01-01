// Consultas de D1 sin Drizzle en el camino del webhook y del cron (fase 2, tarea 3a).

/**
 * Espera una sola consulta de D1 y, si falla, envuelve el error como lo hacía Drizzle: la causa
 * es el error de D1, así que d1Message (src/log.ts) guarda «D1_ERROR: …», sin los parámetros.
 * El error de un batch() no se envuelve: Drizzle tampoco lo hacía y ya trae el mensaje como causa.
 */
export async function single<T>(query: Promise<T>): Promise<T> {
  try {
    return await query;
  } catch (error) {
    throw new Error('d1_query_failed', { cause: error });
  }
}
