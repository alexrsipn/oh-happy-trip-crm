// Filtros de Clientes: estado, Volver a escribir, búsqueda, destino, fecha de salida y prioridad.
// Los comparten la lista, los conteos y los grupos de En espera.

import {
  businessDate,
  LEADS_MAX_QUERY,
  type LeadFilters,
  OTHER_DESTINATION,
  parseLeadFilters,
  WITHOUT,
  yearAfter,
} from '@oht/shared';
import { searchClause } from './search';

export interface Where {
  sql: string[];
  params: (string | number)[];
}

const BLANK_DESTINATION = "trim(coalesce(l.destination_raw, '')) = ''";

function filterWhere(filters: LeadFilters, today: string): Where {
  const where: Where = { sql: [], params: [] };
  const add = (sql: string, ...params: string[]) => {
    where.sql.push(sql);
    where.params.push(...params);
  };
  const { destination, from, to, trip, priority } = filters;
  if (destination === WITHOUT) add(`(l.destination_id IS NULL AND ${BLANK_DESTINATION})`);
  else if (destination === OTHER_DESTINATION) {
    add(`(l.destination_id IS NULL AND NOT ${BLANK_DESTINATION})`);
  } else if (destination !== undefined) add('l.destination_id = ?', destination);
  if (from !== undefined) add('l.start_date >= ?', from);
  if (to !== undefined) add('l.start_date <= ?', to);
  if (trip === 'lejos') add('l.start_date > ?', yearAfter(today));
  else if (trip === 'sin_fecha') add('l.start_date IS NULL');
  if (priority === WITHOUT) add('l.priority IS NULL');
  else if (priority !== undefined) add('l.priority = ?', priority);
  return where;
}

/** La búsqueda y los filtros de la dirección, o null si alguno no es válido. */
export function parseWhere(
  get: (name: string) => string | undefined,
  now: Date = new Date(),
): Where | null {
  const query = get('q') ?? '';
  const { filters, valid } = parseLeadFilters(get);
  if (!valid || query.length > LEADS_MAX_QUERY) return null;
  const where = filterWhere(filters, businessDate(now));
  const search = searchClause(query);
  if (search) {
    where.sql.push(search.sql);
    where.params.push(...search.params);
  }
  return where;
}
