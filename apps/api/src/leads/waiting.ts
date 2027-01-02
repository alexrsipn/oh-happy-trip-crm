// En espera por grupos y «Ya abrió» (fase 2, tarea 8; docs/diseno.md, En espera).
//
// - Un grupo completo cambia en un solo batch(): un evento por cliente y los clientes, con la misma
//   condición. Cambian todos o ninguno, y D1 hace el recorrido, no el Worker.
// - El id de cada evento es `<requestId>:<lead>`. Con él un reintento sabe que ya se hizo, la
//   actualización toca solo a quien tiene su evento y Deshacer encuentra a los mismos.

import {
  businessDate,
  type GroupsOpenedRequest,
  type GroupsUndoRequest,
  type GroupsUndoResponse,
  MAX_WAITING_GROUPS,
  NO_DATE_GROUP,
  type WaitingGroup,
  yearAfter,
} from '@oht/shared';
import { logEvent } from '../log';
import { isUuid, record } from './actions';
import type { Where } from './filters';

/** Va después de `FROM leads l`. */
export const DESTINATION_JOIN = 'LEFT JOIN destinations d ON d.id = l.destination_id';
/** El nombre del catálogo o el texto que llegó; vacío si no hay. */
export const GROUP_DESTINATION = "coalesce(d.form_text, trim(l.destination_raw), '')";
/** Por lo que se ordena la lista: los que no tienen fecha, al final. */
export const WAITING_ORDER = `(l.start_date IS NULL), coalesce(substr(l.start_date, 1, 4), ''), ${GROUP_DESTINATION}, coalesce(l.start_date, ''), l.id`;
export const GROUP_KEY = `CASE WHEN l.start_date IS NULL THEN '${NO_DATE_GROUP}'
  ELSE substr(l.start_date, 1, 4) || '|' || ${GROUP_DESTINATION} END`;

export interface GroupRow {
  key: string;
  destination: string;
  year: string | null;
  n: number;
  first: string | null;
}

export function groupsStatement(db: D1Database, where: Where): D1PreparedStatement {
  return db
    .prepare(
      `SELECT ${GROUP_KEY} AS key, min(${GROUP_DESTINATION}) AS destination,
              substr(min(l.start_date), 1, 4) AS year, COUNT(*) AS n, min(l.start_date) AS first
         FROM leads l ${DESTINATION_JOIN}
        WHERE ${["l.status = 'en_espera'", ...where.sql].join(' AND ')}
        GROUP BY 1 ORDER BY (first IS NULL), year, destination`,
    )
    .bind(...where.params);
}

export function waitingGroup(row: GroupRow, now: Date): WaitingGroup {
  return {
    key: row.key,
    destination: row.year === null ? null : row.destination || null,
    year: row.year,
    count: row.n,
    review: row.first !== null && row.first <= yearAfter(businessDate(now)),
  };
}

export async function readGroups(db: D1Database, now: Date): Promise<WaitingGroup[]> {
  const { results } = await groupsStatement(db, { sql: [], params: [] }).all<GroupRow>();
  return results.map((row) => waitingGroup(row, now));
}

export function parseGroupsOpened(value: unknown): GroupsOpenedRequest | null {
  const body = record(value);
  const groups: unknown = body?.['groups'];
  if (!body || !Array.isArray(groups)) return null;
  const { requestId, expected } = body;
  if (!isUuid(requestId)) return null;
  if (typeof expected !== 'number' || !Number.isInteger(expected) || expected < 1) return null;
  if (groups.length === 0 || groups.length > MAX_WAITING_GROUPS) return null;
  // Sin fecha mezcla destinos: esos clientes se cambian uno por uno.
  const keys = groups.filter(
    (key): key is string => typeof key === 'string' && /^\d{4}\|/.test(key),
  );
  return keys.length === groups.length ? { requestId, groups: keys, expected } : null;
}

export function parseGroupsUndo(value: unknown): GroupsUndoRequest | null {
  const body = record(value);
  if (!body) return null;
  const { requestId, openedId } = body;
  return isUuid(requestId) && isUuid(openedId) && requestId !== openedId
    ? { requestId, openedId }
    : null;
}

/** Los eventos de una petición: `;` es el carácter que sigue a `:`. Usa la llave primaria. */
const OF_REQUEST = "e.id > ? || ':' AND e.id < ? || ';'";

/** Cuántos eventos dejó esa petición de esa persona. */
async function countEvents(
  db: D1Database,
  requestId: string,
  userId: string,
  type: string,
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM lead_events e WHERE ${OF_REQUEST} AND e.user_id = ? AND e.type = ?`,
    )
    .bind(requestId, requestId, userId, type)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

const CHOSEN = `FROM leads l ${DESTINATION_JOIN}
  WHERE l.status = 'en_espera' AND ${GROUP_KEY} IN (SELECT value FROM json_each(?))`;

// El evento lleva lo mismo que un «Ya abrió» de un solo cliente (actions.ts).
const INSERT_OPENED_SQL = `INSERT INTO lead_events
    (id, lead_id, user_id, type, from_status, to_status, data, created_at)
  SELECT ? || ':' || l.id, l.id, ?, 'status_changed', l.status, 'por_cotizar',
         json_object('action', 'opened', 'reservedOn', NULL, 'lostReason', NULL,
                     'version', l.version + 1,
                     'previous', json_object('statusChangedAt', l.status_changed_at,
                                             'reservedOn', l.reserved_on,
                                             'lostReason', l.lost_reason)), ?
    ${CHOSEN} AND (SELECT COUNT(*) ${CHOSEN}) = ?`;

const UPDATE_OPENED_SQL = `UPDATE leads
    SET status = 'por_cotizar', status_changed_at = ?, updated_at = ?, version = version + 1
  WHERE status = 'en_espera' AND EXISTS (
    SELECT 1 FROM lead_events e
     WHERE e.id = ? || ':' || leads.id AND json_extract(e.data, '$.version') = leads.version + 1)`;

/** Cuántos pasaron a Por cotizar, o `changed` si ya no eran los que se vieron. */
export async function openGroups(
  db: D1Database,
  userId: string,
  { requestId, groups, expected }: GroupsOpenedRequest,
  nowIso: string,
): Promise<number | 'changed'> {
  const before = await countEvents(db, requestId, userId, 'status_changed');
  if (before) return before;
  const keys = JSON.stringify(groups);
  const [inserted] = await db.batch([
    db.prepare(INSERT_OPENED_SQL).bind(requestId, userId, nowIso, keys, keys, expected),
    db.prepare(UPDATE_OPENED_SQL).bind(nowIso, nowIso, requestId),
  ]);
  if ((inserted?.meta.changes ?? 0) > 0) {
    logEvent('lead_groups_opened', { requestId, userId, moved: expected });
    return expected;
  }
  // La misma petición pudo llegar dos veces a la vez.
  return (await countEvents(db, requestId, userId, 'status_changed')) || 'changed';
}

// Solo quien sigue como ese cambio lo dejó.
const INSERT_UNDONE_SQL = `INSERT INTO lead_events
    (id, lead_id, user_id, type, from_status, to_status, data, created_at)
  SELECT ? || ':' || l.id, l.id, ?, 'status_undone', l.status, 'en_espera',
         json_object('undoes', e.id), ?
    FROM lead_events e JOIN leads l ON l.id = e.lead_id
   WHERE ${OF_REQUEST} AND e.user_id = ? AND e.type = 'status_changed'
     AND l.version = json_extract(e.data, '$.version')`;

const UPDATE_UNDONE_SQL = `UPDATE leads
    SET status = 'en_espera', updated_at = ?, version = version + 1,
        status_changed_at = (SELECT json_extract(e.data, '$.previous.statusChangedAt')
                               FROM lead_events e WHERE e.id = ? || ':' || leads.id)
  WHERE status = 'por_cotizar'
    AND EXISTS (SELECT 1 FROM lead_events u WHERE u.id = ? || ':' || leads.id)
    AND version = (SELECT json_extract(e.data, '$.version')
                     FROM lead_events e WHERE e.id = ? || ':' || leads.id)`;

export async function undoGroups(
  db: D1Database,
  userId: string,
  { requestId, openedId }: GroupsUndoRequest,
  nowIso: string,
): Promise<GroupsUndoResponse | 'not_found'> {
  const total = await countEvents(db, openedId, userId, 'status_changed');
  if (!total) return 'not_found';
  let restored = await countEvents(db, requestId, userId, 'status_undone');
  if (!restored) {
    await db.batch([
      db.prepare(INSERT_UNDONE_SQL).bind(requestId, userId, nowIso, openedId, openedId, userId),
      db.prepare(UPDATE_UNDONE_SQL).bind(nowIso, openedId, requestId, openedId),
    ]);
    restored = await countEvents(db, requestId, userId, 'status_undone');
    logEvent('lead_groups_undone', { requestId, userId, restored });
  }
  return { restored, kept: total - restored };
}
