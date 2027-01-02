// /api/leads/*: lista, conteos, detalle, marca de abierto, número del ícono, cambios de
// estado, WhatsApp, teléfono, edición, alta a mano y grupos de En espera.
// Todas exigen sesión (requireSession en src/index.ts); ninguna está en PUBLIC_ROUTES. Marcar como
// abierto funciona también en modo hoja (SHEET_MODE_WRITES); lo demás que escribe, solo en modo app.

import {
  businessDate,
  type GroupsChangedResponse,
  type GroupsOpenedResponse,
  type GroupsUndoResponse,
  isLeadStatus,
  LEAD_STATUSES,
  LEADS_MAX_PAGE_SIZE,
  LEADS_PAGE_SIZE,
  type LeadChangeResponse,
  type LeadConflictResponse,
  type LeadDetail,
  type LeadDuplicateResponse,
  type LeadErrorCode,
  type LeadListResponse,
  type LeadStatusId,
  type LeadSummary,
  type UnreadCountResponse,
} from '@oht/shared';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../auth/context';
import { applyAction, parseAction, parseUndo, undoAction, type ChangeResult } from './actions';
import { correctPhone, parsePhoneChange, parseWhatsapp, whatsappOpened } from './contact';
import { createManualLead, manualLeadId, parseCreate } from './create';
import { editLead, parseEdit } from './edit';
import { parseWhere, type Where } from './filters';
import { LIST_COLUMNS, listItem, readDetail, type ListRow } from './detail';
import { unreadCountSql } from './unread';
import {
  DESTINATION_JOIN,
  GROUP_DESTINATION,
  GROUP_KEY,
  type GroupRow,
  groupsStatement,
  openGroups,
  parseGroupsOpened,
  parseGroupsUndo,
  readGroups,
  undoGroups,
  WAITING_ORDER,
  waitingGroup,
} from './waiting';

export const leadRoutes = new Hono<AppEnv>();

// Datos personales: ni el navegador ni un intermediario guardan copia.
leadRoutes.use('*', async (c, next) => {
  await next();
  c.header('cache-control', 'private, no-store');
});

function fail(c: Context, error: LeadErrorCode, status: 400 | 404 | 422) {
  return c.json({ error }, status);
}

// ---------- Cursor: el último renglón visto, no un desplazamiento ----------
// Con OFFSET, un lead nuevo empujaría la lista y se repetiría un renglón al pedir la siguiente.

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const CALENDAR_DAY = /^\d{4}-\d{2}-\d{2}$/;
const LEAD_ID = /^[A-Za-z0-9_-]{1,100}$/;

interface Cursor {
  /** Por lo que se ordena la lista (Order). */
  at: string;
  id: string;
}

export function encodeCursor(cursor: Cursor): string {
  return btoa(`${cursor.at}|${cursor.id}`)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function decodeCursor(value: string, format = ISO_INSTANT): Cursor | null {
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(value)) return null;
  let text: string;
  try {
    text = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  } catch {
    return null;
  }
  const [at = '', id = '', ...rest] = text.split('|');
  if (rest.length > 0 || !format.test(at) || !LEAD_ID.test(id)) return null;
  return { at, id };
}

function pageSize(value: string | undefined): number | null {
  if (value === undefined) return LEADS_PAGE_SIZE;
  if (!/^\d{1,3}$/.test(value)) return null;
  const n = Number(value);
  return n >= 1 && n <= LEADS_MAX_PAGE_SIZE ? n : null;
}

/** Volver a escribir (docs/diseno.md, Hoy). Lleva un parámetro: hoy en la Ciudad de México. */
const FOLLOW_UP_SQL = "(l.next_contact_on <= ? AND l.status <> 'perdido')";

/**
 * Orden de cada lista (docs/diseno.md, Clientes). `at` es lo que va en el cursor junto al id, y
 * `format`, cómo se reconoce.
 */
interface Order {
  column: 'created_at' | 'status_changed_at' | 'next_contact_on';
  ascending: boolean;
  format: RegExp;
}
const NEWEST: Order = { column: 'created_at', ascending: false, format: ISO_INSTANT };
/** Nuevo y Cotización enviada: primero quien lleva más tiempo en ese estado. */
const LONGEST: Order = { column: 'status_changed_at', ascending: true, format: ISO_INSTANT };
const DUE: Order = { column: 'next_contact_on', ascending: true, format: CALENDAR_DAY };
const LONGEST_FIRST: readonly LeadStatusId[] = ['nuevo', 'cotizacion_enviada'];

const whereSql = (parts: readonly string[]) => (parts.length ? `WHERE ${parts.join(' AND ')}` : '');

leadRoutes.get('/', async (c) => {
  const now = new Date();
  const status = c.req.query('status');
  const cursorParam = c.req.query('cursor');
  const limit = pageSize(c.req.query('limit'));
  const followUpParam = c.req.query('followUp');
  const followUp = followUpParam === '1';
  // Hoy pide los más recientes de un estado, aunque su lista vaya al revés.
  const orderParam = c.req.query('order');
  const where = parseWhere((name) => c.req.query(name), now);

  if (!where || limit === null) return fail(c, 'invalid_request', 400);
  if (status !== undefined && !isLeadStatus(status)) return fail(c, 'invalid_request', 400);
  if (followUpParam !== undefined && !followUp) return fail(c, 'invalid_request', 400);
  if (orderParam !== undefined && orderParam !== 'recent') return fail(c, 'invalid_request', 400);
  if (status === 'en_espera' && !followUp && !orderParam) {
    return waitingList(c, where, cursorParam, limit, now);
  }

  const order = followUp
    ? DUE
    : status && !orderParam && LONGEST_FIRST.includes(status)
      ? LONGEST
      : NEWEST;
  const cursor = cursorParam === undefined ? null : decodeCursor(cursorParam, order.format);
  if (cursorParam !== undefined && cursor === null) return fail(c, 'invalid_request', 400);

  if (status !== undefined) {
    where.sql.push('l.status = ?');
    where.params.push(status);
  }
  if (followUp) {
    where.sql.push(FOLLOW_UP_SQL);
    where.params.push(businessDate(now));
  }
  const { column, ascending } = order;
  if (cursor) {
    where.sql.push(`(l.${column}, l.id) ${ascending ? '>' : '<'} (?, ?)`);
    where.params.push(cursor.at, cursor.id);
  }
  const direction = ascending ? 'ASC' : 'DESC';

  // Uno de más para saber si hay otra página.
  const { results } = await c.env.DB.prepare(
    `SELECT ${LIST_COLUMNS} FROM leads l
      ${whereSql(where.sql)}
      ORDER BY l.${column} ${direction}, l.id ${direction}
      LIMIT ?`,
  )
    .bind(c.get('user').id, ...where.params, limit + 1)
    .all<ListRow>();

  const rows = results.slice(0, limit);
  const last = rows.at(-1);
  return c.json<LeadListResponse>({
    items: rows.map(listItem),
    nextCursor:
      results.length > limit && last ? encodeCursor({ at: last[column] ?? '', id: last.id }) : null,
  });
});

// ---------- En espera: por año, destino y fecha de salida ----------

/** El último renglón visto: si no tiene fecha, su año, su destino, su fecha y su id. */
type WaitingCursor = [noDate: number, year: string, destination: string, start: string, id: string];

function encodeWaiting(cursor: WaitingCursor): string {
  return encodeURIComponent(JSON.stringify(cursor));
}

function decodeWaiting(value: string): WaitingCursor | null {
  if (value.length > 4000) return null;
  try {
    const cursor: unknown = JSON.parse(decodeURIComponent(value));
    if (!Array.isArray(cursor) || cursor.length !== 5) return null;
    const [noDate, ...texts] = cursor as unknown[];
    if (noDate !== 0 && noDate !== 1) return null;
    return texts.every((t) => typeof t === 'string') ? (cursor as WaitingCursor) : null;
  } catch {
    return null;
  }
}

async function waitingList(
  c: Context<AppEnv>,
  where: Where,
  cursorParam: string | undefined,
  limit: number,
  now: Date,
) {
  const cursor = cursorParam === undefined ? null : decodeWaiting(cursorParam);
  if (cursorParam !== undefined && cursor === null) return fail(c, 'invalid_request', 400);
  const page = [...where.sql, "l.status = 'en_espera'"];
  if (cursor) page.push(`(${WAITING_ORDER}) > (?, ?, ?, ?, ?)`);
  // La lista y los grupos, del mismo momento.
  const [list, groups] = await c.env.DB.batch<WaitingRow | GroupRow>([
    c.env.DB.prepare(
      `SELECT ${LIST_COLUMNS}, ${GROUP_KEY} AS group_key, ${GROUP_DESTINATION} AS group_destination
         FROM leads l ${DESTINATION_JOIN}
        WHERE ${page.join(' AND ')}
        ORDER BY ${WAITING_ORDER}
        LIMIT ?`,
    ).bind(c.get('user').id, ...where.params, ...(cursor ?? []), limit + 1),
    groupsStatement(c.env.DB, where),
  ]);
  const results = (list?.results ?? []) as WaitingRow[];
  const rows = results.slice(0, limit);
  const last = rows.at(-1);
  return c.json<LeadListResponse>({
    items: rows.map((row) => ({ ...listItem(row), group: row.group_key })),
    nextCursor:
      results.length > limit && last
        ? encodeWaiting([
            last.start_date === null ? 1 : 0,
            last.start_date?.slice(0, 4) ?? '',
            last.group_destination,
            last.start_date ?? '',
            last.id,
          ])
        : null,
    groups: ((groups?.results ?? []) as GroupRow[]).map((row) => waitingGroup(row, now)),
  });
}

interface WaitingRow extends ListRow {
  group_key: string;
  group_destination: string;
}

// Con búsqueda o filtros, cuenta solo los que coinciden: así los filtros de estado dicen cuántos
// hay de lo que se está viendo. El recorrido lo hace D1, como en la lista.
leadRoutes.get('/summary', async (c) => {
  const now = new Date();
  const where = parseWhere((name) => c.req.query(name), now);
  if (!where) return fail(c, 'invalid_request', 400);
  const { results } = await c.env.DB.prepare(
    `SELECT l.status AS status, COUNT(*) AS n,
            COUNT(CASE WHEN ${FOLLOW_UP_SQL} THEN 1 END) AS follow_ups
       FROM leads l
      ${whereSql(where.sql)}
      GROUP BY l.status`,
  )
    .bind(businessDate(now), ...where.params)
    .all<{ status: string; n: number; follow_ups: number }>();
  const counts = Object.fromEntries(LEAD_STATUSES.map((s) => [s.id, 0])) as Record<
    LeadStatusId,
    number
  >;
  let total = 0;
  let followUps = 0;
  for (const row of results) {
    total += row.n;
    followUps += row.follow_ups;
    if (isLeadStatus(row.status)) counts[row.status] = row.n;
  }
  return c.json<LeadSummary>({ total, counts, followUps });
});

// Número del ícono (fase 2, tarea 3): clientes sin abrir de quien pregunta.
leadRoutes.get('/unread-count', async (c) => {
  const row = await c.env.DB.prepare(`SELECT ${unreadCountSql('?')} AS unread`)
    .bind(c.get('user').id)
    .first<{ unread: number }>();
  return c.json<UnreadCountResponse>({ unread: row?.unread ?? 0 });
});

leadRoutes.get('/:id', async (c) => {
  const id = c.req.param('id');
  const lead = LEAD_ID.test(id) ? await readDetail(c.env.DB, c.get('user').id, id) : null;
  return lead ? c.json<LeadDetail>(lead) : fail(c, 'not_found', 404);
});

// Abrir el detalle lo marca como abierto solo para quien lo abrió (docs/diseno.md, Clientes).
// Repetible. No toca el lead ni su versión y no deja evento: no es un cambio de estado.
leadRoutes.post('/:id/read', async (c) => {
  const id = c.req.param('id');
  if (!LEAD_ID.test(id)) return fail(c, 'not_found', 404);
  const lead = await c.env.DB.prepare('SELECT 1 FROM leads WHERE id = ?').bind(id).first();
  if (!lead) return fail(c, 'not_found', 404);
  await c.env.DB.prepare(
    `INSERT INTO lead_reads (user_id, lead_id, read_at)
     SELECT ?, id, ? FROM leads WHERE id = ?
     ON CONFLICT (user_id, lead_id) DO NOTHING`,
  )
    .bind(c.get('user').id, new Date().toISOString(), id)
    .run();
  return c.body(null, 204);
});

/** Responde con el cliente como quedó; en un conflicto, con el cliente como está ahora. */
async function changeResponse(c: Context<AppEnv>, id: string, result: ChangeResult) {
  if (result === 'invalid_request') return fail(c, result, 400);
  if (result === 'not_found') return fail(c, result, 404);
  if (result === 'not_allowed') return fail(c, result, 422);
  const lead = await readDetail(c.env.DB, c.get('user').id, id);
  if (!lead) return fail(c, 'not_found', 404);
  return result === 'conflict'
    ? c.json<LeadConflictResponse>({ error: 'conflict', lead }, 409)
    : c.json<LeadChangeResponse>({ lead });
}

// Agregar a mano (docs/diseno.md, Agregar cliente). 201 si lo creó; 200 si la petición se repitió,
// con el cliente como está ahora. El teléfono nunca va en la dirección, que queda en los logs.
leadRoutes.post('/', async (c) => {
  const now = new Date();
  const request = parseCreate(await c.req.json().catch(() => null), now);
  if (!request) return fail(c, 'invalid_request', 400);
  const userId = c.get('user').id;
  const result = await createManualLead(c.env.DB, userId, request, now.toISOString());
  if (result.kind === 'invalid_request') return fail(c, result.kind, 400);
  if (result.kind === 'invalid_phone') return fail(c, result.kind, 422);
  if (result.kind === 'duplicate') {
    return c.json<LeadDuplicateResponse>(
      { error: 'duplicate_phone', matches: result.matches },
      409,
    );
  }
  const lead = await readDetail(c.env.DB, userId, manualLeadId(request.requestId));
  if (!lead) return fail(c, 'not_found', 404);
  return c.json<LeadChangeResponse>({ lead }, result.kind === 'created' ? 201 : 200);
});

// «Ya abrió» para grupos completos (docs/diseno.md, En espera). Repetir la petición no repite nada.
leadRoutes.post('/waiting/opened', async (c) => {
  const now = new Date();
  const request = parseGroupsOpened(await c.req.json().catch(() => null));
  if (!request) return fail(c, 'invalid_request', 400);
  const moved = await openGroups(c.env.DB, c.get('user').id, request, now.toISOString());
  return moved === 'changed'
    ? c.json<GroupsChangedResponse>(
        { error: 'groups_changed', groups: await readGroups(c.env.DB, now) },
        409,
      )
    : c.json<GroupsOpenedResponse>({ moved });
});

leadRoutes.post('/waiting/undo', async (c) => {
  const request = parseGroupsUndo(await c.req.json().catch(() => null));
  if (!request) return fail(c, 'invalid_request', 400);
  const result = await undoGroups(c.env.DB, c.get('user').id, request, new Date().toISOString());
  return result === 'not_found' ? fail(c, result, 404) : c.json<GroupsUndoResponse>(result);
});

// Cambiar de estado (docs/diseno.md, Detalle). Repetir la misma petición no repite el cambio.
leadRoutes.post('/:id/actions', async (c) => {
  const id = c.req.param('id');
  if (!LEAD_ID.test(id)) return fail(c, 'not_found', 404);
  const now = new Date();
  const change = parseAction(await c.req.json().catch(() => null), now);
  if (!change) return fail(c, 'invalid_request', 400);
  return changeResponse(
    c,
    id,
    await applyAction(c.env.DB, id, c.get('user').id, change, now.toISOString()),
  );
});

// Abrió WhatsApp desde la app. No lleva versión: nunca es un conflicto (contact.ts).
leadRoutes.post('/:id/whatsapp', async (c) => {
  const id = c.req.param('id');
  if (!LEAD_ID.test(id)) return fail(c, 'not_found', 404);
  const opened = parseWhatsapp(await c.req.json().catch(() => null));
  if (!opened) return fail(c, 'invalid_request', 400);
  return changeResponse(
    c,
    id,
    await whatsappOpened(c.env.DB, id, c.get('user').id, opened, new Date().toISOString()),
  );
});

leadRoutes.put('/:id/phone', async (c) => {
  const id = c.req.param('id');
  if (!LEAD_ID.test(id)) return fail(c, 'not_found', 404);
  const change = parsePhoneChange(await c.req.json().catch(() => null));
  if (!change) return fail(c, 'invalid_request', 400);
  const result = await correctPhone(
    c.env.DB,
    id,
    c.get('user').id,
    change,
    new Date().toISOString(),
  );
  return result === 'invalid_phone' ? fail(c, result, 422) : changeResponse(c, id, result);
});

// Editar datos, notas, prioridad, fecha de reservación o próximo contacto.
leadRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  if (!LEAD_ID.test(id)) return fail(c, 'not_found', 404);
  const now = new Date();
  const edit = parseEdit(await c.req.json().catch(() => null), now);
  if (!edit) return fail(c, 'invalid_request', 400);
  const result = await editLead(c.env.DB, id, c.get('user').id, edit, now.toISOString());
  return result === 'invalid_phone' ? fail(c, result, 422) : changeResponse(c, id, result);
});

// Deshacer agrega un evento; nunca borra historial.
leadRoutes.post('/:id/undo', async (c) => {
  const id = c.req.param('id');
  if (!LEAD_ID.test(id)) return fail(c, 'not_found', 404);
  const undo = parseUndo(await c.req.json().catch(() => null));
  if (!undo) return fail(c, 'invalid_request', 400);
  return changeResponse(
    c,
    id,
    await undoAction(c.env.DB, id, c.get('user').id, undo, new Date().toISOString()),
  );
});
