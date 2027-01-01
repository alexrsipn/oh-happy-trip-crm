import { drizzle } from 'drizzle-orm/d1';

/**
 * Cliente de Drizzle sobre el binding D1 del Worker. Sin `schema`: nadie usa las consultas
 * relacionales (`db.query`) y armar su configuración costaba CPU en cada llamada (tarea 3a).
 */
export function createDb(d1: D1Database) {
  return drizzle(d1);
}

export type Db = ReturnType<typeof createDb>;
