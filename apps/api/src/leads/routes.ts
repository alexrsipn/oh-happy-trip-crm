// /api/leads/*: lista, conteos, detalle, marca de abierto, número del ícono, cambios de
// estado, WhatsApp, teléfono, edición y alta a mano.
// Todas exigen sesión (requireSession en src/index.ts); ninguna está en PUBLIC_ROUTES. Marcar como
// abierto funciona también en modo hoja (SHEET_MODE_WRITES); lo demás que escribe, solo en modo app.

import {
  businessDate,
  isLeadStatus,
  LEAD_STATUSES,
  LEADS_MAX_PAGE_SIZE,
  LEADS_MAX_QUERY,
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
import { LIST_COLUMNS, listItem, readDetail, type ListRow } from './detail';
import { searchClause } from './search';
import { unreadCountSql } from './unread';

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
  /** Por lo que se ordena: cuándo llegó o, en Volver a escribir, el próximo contacto. */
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

leadRoutes.get('/', async (c) => {
  const statusParam = c.req.query('status');
  const query = c.req.query('q') ?? '';
  const cursorParam = c.req.query('cursor');
  const limit = pageSize(c.req.query('limit'));
  const followUpParam = c.req.query('followUp');
  const followUp = followUpParam === '1';

  if (statusParam !== undefined && !isLeadStatus(statusParam))
    return fail(c, 'invalid_request', 400);
  if (followUpParam !== undefined && !followUp) return fail(c, 'invalid_request', 400);
  if (query.length > LEADS_MAX_QUERY || limit === null) return fail(c, 'invalid_request', 400);
  const cursor =
    cursorParam === undefined
      ? null
      : decodeCursor(cursorParam, followUp ? CALENDAR_DAY : ISO_INSTANT);
  if (cursorParam !== undefined && cursor === null) return fail(c, 'invalid_request', 400);

  const where: string[] = [];
  const params: (string | number)[] = [];
  if (statusParam !== undefined) {
    where.push('l.status = ?');
    params.push(statusParam);
  }
  if (followUp) {
    where.push(FOLLOW_UP_SQL);
    params.push(businessDate(new Date()));
  }
  const search = searchClause(query);
  if (search) {
    where.push(search.sql);
    params.push(...search.params);
  }
  if (cursor) {
    where.push(
      followUp
        ? '(l.next_contact_on > ? OR (l.next_contact_on = ? AND l.id > ?))'
        : '(l.created_at < ? OR (l.created_at = ? AND l.id < ?))',
    );
    params.push(cursor.at, cursor.at, cursor.id);
  }

  // Uno de más para saber si hay otra página.
  const { results } = await c.env.DB.prepare(
    `SELECT ${LIST_COLUMNS} FROM leads l
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY ${followUp ? 'l.next_contact_on, l.id' : 'l.created_at DESC, l.id DESC'}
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
        ? encodeCursor({
            at: followUp ? (last.next_contact_on ?? '') : last.created_at,
            id: last.id,
          })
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
    `SELECT l.status AS status, COUNT(*) AS n,
            COUNT(CASE WHEN ${FOLLOW_UP_SQL} THEN 1 END) AS follow_ups
       FROM leads l
      ${search ? `WHERE ${search.sql}` : ''}
      GROUP BY l.status`,
  )
    .bind(businessDate(new Date()), ...(search?.params ?? []))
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
