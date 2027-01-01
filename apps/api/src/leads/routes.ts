// /api/leads/*: lista, conteos, detalle, marca de abierto y número del ícono. Todas exigen sesión
// (requireSession en src/index.ts); ninguna está en PUBLIC_ROUTES. Editar clientes llega en la
// fase 2, tarea 4; marcar como abierto funciona también en modo hoja (SHEET_MODE_WRITES).

import {
  isLeadStatus,
  LEAD_STATUSES,
  LEADS_MAX_PAGE_SIZE,
  LEADS_MAX_QUERY,
  LEADS_PAGE_SIZE,
  type LeadAnswerView,
  type LeadDetail,
  type LeadErrorCode,
  type LeadEventView,
  type LeadListItem,
  type LeadListResponse,
  type LeadStatusId,
  type LeadSummary,
  type UnreadCountResponse,
} from '@oht/shared';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../auth/context';
import { searchClause } from './search';
import { unreadCountSql, unreadSql } from './unread';

export const leadRoutes = new Hono<AppEnv>();

// Datos personales: ni el navegador ni un intermediario guardan copia.
leadRoutes.use('*', async (c, next) => {
  await next();
  c.header('cache-control', 'private, no-store');
});

function fail(c: Context, error: LeadErrorCode, status: 400 | 404) {
  return c.json({ error }, status);
}

interface ListRow {
  id: string;
  name: string | null;
  destination_raw: string | null;
  start_date: string | null;
  end_date: string | null;
  party_size: number | null;
  status: string;
  created_at: string;
  unread: number;
}

/**
 * Sin abrir para quien pregunta: llegó de Tally (track_unread) y esa persona no lo ha abierto.
 * Lleva un parámetro, el id de la persona, que va antes que los del WHERE.
 */
const LIST_COLUMNS = `l.id, l.name, l.destination_raw, l.start_date, l.end_date, l.party_size, l.status, l.created_at,
  ${unreadSql('l', '?')} AS unread`;

/** El catálogo es fijo (migración 0001); un valor fuera de él sería una migración sin código. */
function status(value: string): LeadStatusId {
  return value as LeadStatusId;
}

function listItem(row: ListRow): LeadListItem {
  return {
    id: row.id,
    name: row.name,
    destination: row.destination_raw,
    startDate: row.start_date,
    endDate: row.end_date,
    partySize: row.party_size,
    status: status(row.status),
    createdAt: row.created_at,
    unread: row.unread === 1,
  };
}

// ---------- Cursor: el último renglón visto, no un desplazamiento ----------
// Con OFFSET, un lead nuevo empujaría la lista y se repetiría un renglón al pedir la siguiente.

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const LEAD_ID = /^[A-Za-z0-9_-]{1,100}$/;

interface Cursor {
  createdAt: string;
  id: string;
}

export function encodeCursor(cursor: Cursor): string {
  return btoa(`${cursor.createdAt}|${cursor.id}`)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function decodeCursor(value: string): Cursor | null {
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(value)) return null;
  let text: string;
  try {
    text = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  } catch {
    return null;
  }
  const [createdAt = '', id = '', ...rest] = text.split('|');
  if (rest.length > 0 || !ISO_INSTANT.test(createdAt) || !LEAD_ID.test(id)) return null;
  return { createdAt, id };
}

function pageSize(value: string | undefined): number | null {
  if (value === undefined) return LEADS_PAGE_SIZE;
  if (!/^\d{1,3}$/.test(value)) return null;
  const n = Number(value);
  return n >= 1 && n <= LEADS_MAX_PAGE_SIZE ? n : null;
}

leadRoutes.get('/', async (c) => {
  const statusParam = c.req.query('status');
  const query = c.req.query('q') ?? '';
  const cursorParam = c.req.query('cursor');
  const limit = pageSize(c.req.query('limit'));

  if (statusParam !== undefined && !isLeadStatus(statusParam))
    return fail(c, 'invalid_request', 400);
  if (query.length > LEADS_MAX_QUERY || limit === null) return fail(c, 'invalid_request', 400);
  const cursor = cursorParam === undefined ? null : decodeCursor(cursorParam);
  if (cursorParam !== undefined && cursor === null) return fail(c, 'invalid_request', 400);

  const where: string[] = [];
  const params: (string | number)[] = [];
  if (statusParam !== undefined) {
    where.push('l.status = ?');
    params.push(statusParam);
  }
  const search = searchClause(query);
  if (search) {
    where.push(search.sql);
    params.push(...search.params);
  }
  if (cursor) {
    where.push('(l.created_at < ? OR (l.created_at = ? AND l.id < ?))');
    params.push(cursor.createdAt, cursor.createdAt, cursor.id);
  }

  // Uno de más para saber si hay otra página.
  const { results } = await c.env.DB.prepare(
    `SELECT ${LIST_COLUMNS} FROM leads l
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY l.created_at DESC, l.id DESC
      LIMIT ?`,
  )
    .bind(c.get('user').id, ...params, limit + 1)
    .all<ListRow>();

  const rows = results.slice(0, limit);
  const last = rows.at(-1);
  return c.json<LeadListResponse>({
    items: rows.map(listItem),
    nextCursor:
      results.length > limit && last
        ? encodeCursor({ createdAt: last.created_at, id: last.id })
        : null,
  });
});

// Con ?q=, cuenta solo los que coinciden con la búsqueda: así los filtros dicen cuántos hay en
// cada estado para lo que Andy escribió. El recorrido lo hace D1, como en la lista.
leadRoutes.get('/summary', async (c) => {
  const query = c.req.query('q') ?? '';
  if (query.length > LEADS_MAX_QUERY) return fail(c, 'invalid_request', 400);
  const search = searchClause(query);
  const { results } = await c.env.DB.prepare(
    `SELECT l.status AS status, COUNT(*) AS n FROM leads l
      ${search ? `WHERE ${search.sql}` : ''}
      GROUP BY l.status`,
  )
    .bind(...(search?.params ?? []))
    .all<{ status: string; n: number }>();
  const counts = Object.fromEntries(LEAD_STATUSES.map((s) => [s.id, 0])) as Record<
    LeadStatusId,
    number
  >;
  let total = 0;
  for (const row of results) {
    total += row.n;
    if (isLeadStatus(row.status)) counts[row.status] = row.n;
  }
  return c.json<LeadSummary>({ total, counts });
});

// Número del ícono (fase 2, tarea 3): clientes sin abrir de quien pregunta.
leadRoutes.get('/unread-count', async (c) => {
  const row = await c.env.DB.prepare(`SELECT ${unreadCountSql('?')} AS unread`)
    .bind(c.get('user').id)
    .first<{ unread: number }>();
  return c.json<UnreadCountResponse>({ unread: row?.unread ?? 0 });
});

interface DetailRow extends ListRow {
  phone_raw: string | null;
  phone_e164: string | null;
  email: string | null;
  budget_raw: string | null;
  channel: string | null;
  priority: LeadDetail['priority'];
  notes: string;
  lost_reason: string | null;
  missing_fields: string;
  answers: string;
}

interface EventRow {
  id: string;
  type: string;
  from_status: string | null;
  to_status: string | null;
  created_at: string;
  user_name: string | null;
}

function parseArray(json: string): unknown[] {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? (value as unknown[]) : [];
  } catch {
    return [];
  }
}

function isAnswerValue(v: unknown): v is LeadAnswerView['value'] {
  return (
    v === null ||
    typeof v === 'string' ||
    typeof v === 'number' ||
    typeof v === 'boolean' ||
    (Array.isArray(v) && v.every((x) => typeof x === 'string'))
  );
}

function answerView(value: unknown): LeadAnswerView | null {
  if (!value || typeof value !== 'object') return null;
  const answer = value as { label?: unknown; value?: unknown };
  if (typeof answer.label !== 'string') return null;
  return { label: answer.label, value: isAnswerValue(answer.value) ? answer.value : null };
}

/** El historial de un lead es corto; el tope solo evita una respuesta desmedida. */
const MAX_EVENTS = 200;

leadRoutes.get('/:id', async (c) => {
  const id = c.req.param('id');
  if (!LEAD_ID.test(id)) return fail(c, 'not_found', 404);

  const [lead, events] = await c.env.DB.batch<DetailRow | EventRow>([
    c.env.DB.prepare(
      `SELECT ${LIST_COLUMNS}, l.phone_raw, l.phone_e164, l.email, l.budget_raw, l.channel,
              l.priority, l.notes, l.lost_reason, l.missing_fields, l.answers
         FROM leads l WHERE l.id = ?`,
    ).bind(c.get('user').id, id),
    c.env.DB.prepare(
      `SELECT e.id, e.type, e.from_status, e.to_status, e.created_at, u.name AS user_name
         FROM lead_events e LEFT JOIN users u ON u.id = e.user_id
        WHERE e.lead_id = ?
        ORDER BY e.created_at DESC, e.id DESC
        LIMIT ${String(MAX_EVENTS)}`,
    ).bind(id),
  ]);
  const row = lead?.results[0] as DetailRow | undefined;
  if (!row) return fail(c, 'not_found', 404);

  const eventRows = (events?.results ?? []) as EventRow[];
  return c.json<LeadDetail>({
    ...listItem(row),
    phone: row.phone_raw ?? row.phone_e164,
    email: row.email,
    budget: row.budget_raw,
    channel: row.channel,
    priority: row.priority,
    notes: row.notes,
    lostReason: row.lost_reason,
    missingFields: parseArray(row.missing_fields).filter((f): f is string => typeof f === 'string'),
    answers: parseArray(row.answers)
      .map(answerView)
      .filter((a): a is LeadAnswerView => a !== null),
    events: eventRows.map((e): LeadEventView => ({
      id: e.id,
      type: e.type,
      fromStatus: e.from_status === null ? null : status(e.from_status),
      toStatus: e.to_status === null ? null : status(e.to_status),
      userName: e.user_name,
      createdAt: e.created_at,
    })),
  });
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
