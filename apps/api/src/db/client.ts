import { drizzle } from 'drizzle-orm/d1';
import * as schema from './schema';

/** Cliente de Drizzle sobre el binding D1 del Worker. */
export function createDb(d1: D1Database) {
  return drizzle(d1, { schema });
}

export type Db = ReturnType<typeof createDb>;
