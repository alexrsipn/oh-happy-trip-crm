// Cambios de estado y Deshacer (fase 2, tarea 4; docs/diseno.md, Detalle).
//
// - El evento y el lead se escriben en el mismo batch() (regla 6), con la misma condición de
//   versión: se escriben los dos o ninguno.
// - El id del evento es el `requestId` que manda la web. Un reintento lo encuentra ya escrito y
//   responde con el cliente como está, sin repetir el cambio.
// - Cada evento guarda en `data` lo que el lead tenía antes y la versión con la que quedó. Con eso
//   Deshacer regresa también la antigüedad en el estado, y solo si nadie lo tocó después.

import {
  canApply,
  businessDate,
  isLeadAction,
  isLeadStatus,
  isLostReason,
  LEAD_ACTIONS,
  MIN_RESERVED_ON,
  REOPEN_FALLBACK,
  type LeadActionRequest,
  type LeadStatusId,
  type LeadUndoRequest,
  type LostReason,
} from '@oht/shared';
import { logEvent } from '../log';
import { parseTripDate } from './interpret';

export type ChangeResult =
  'applied' | 'repeated' | 'conflict' | 'not_allowed' | 'not_found' | 'invalid_request';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && UUID.test(value);

/** La versión que vio quien edita. */
export const isVersion = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1;

export function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** El cuerpo de la petición, o null si algo sobra, falta o no es válido. */
export function parseAction(value: unknown, now: Date): LeadActionRequest | null {
  const body = record(value);
  if (!body) return null;
  const { requestId, version, action, reservedOn, lostReason } = body;
  if (!isUuid(requestId) || !isLeadAction(action)) return null;
  if (!isVersion(version)) return null;
  const change: LeadActionRequest = { requestId, version, action };

  if (action === 'reserved') {
    if (typeof reservedOn !== 'string' || parseTripDate(reservedOn) !== reservedOn) return null;
    // Como texto: YYYY-MM-DD se ordena igual que la fecha.
    if (reservedOn < MIN_RESERVED_ON || reservedOn > businessDate(now)) return null;
    change.reservedOn = reservedOn;
  } else if (reservedOn !== undefined) return null;

  if (action === 'lost' || action === 'cancelled') {
    if (lostReason !== undefined && lostReason !== null && !isLostReason(lostReason)) return null;
    change.lostReason = lostReason ?? null;
  } else if (lostReason !== undefined) return null;

  return change;
}

export function parseUndo(value: unknown): LeadUndoRequest | null {
  const body = record(value);
  if (!body) return null;
  const { requestId, eventId } = body;
  return isUuid(requestId) && isUuid(eventId) && requestId !== eventId
    ? { requestId, eventId }
    : null;
}

export interface EventRow {
  lead_id: string;
  user_id: string | null;
  type: string;
  from_status: string | null;
  to_status: string | null;
  data: string | null;
}

async function readEvent(db: D1Database, id: string): Promise<EventRow | null> {
  return db
    .prepare(
      'SELECT lead_id, user_id, type, from_status, to_status, data FROM lead_events WHERE id = ?',
    )
    .bind(id)
    .first<EventRow>();
}

function eventData(event: EventRow): Record<string, unknown> {
  try {
    return record(JSON.parse(event.data ?? 'null')) ?? {};
  } catch {
    return {};
  }
}

/**
 * Qué pasó con una petición que ya dejó su evento: la misma se da por hecha; un id reusado para
 * otra cosa no es válido. null si no hay evento.
 */
export async function repeated(
  db: D1Database,
  requestId: string,
  same: (event: EventRow, data: Record<string, unknown>) => boolean,
): Promise<'repeated' | 'invalid_request' | null> {
  const event = await readEvent(db, requestId);
  if (!event) return null;
  return same(event, eventData(event)) ? 'repeated' : 'invalid_request';
}

/** El estado que tenía antes de Perdido, del último evento que lo llevó ahí. */
async function statusBeforeLost(db: D1Database, leadId: string): Promise<LeadStatusId> {
  const row = await db
    .prepare(
      `SELECT from_status FROM lead_events
        WHERE lead_id = ? AND to_status = 'perdido'
        ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    )
    .bind(leadId)
    .first<{ from_status: string | null }>();
  const before = row?.from_status;
  return isLeadStatus(before) && before !== 'perdido' ? before : REOPEN_FALLBACK;
}

// El evento copia del lead lo que va a cambiar, en la misma sentencia que comprueba la versión.
const INSERT_CHANGE_SQL = `INSERT INTO lead_events
    (id, lead_id, user_id, type, from_status, to_status, data, created_at)
  SELECT ?, id, ?, 'status_changed', status, ?,
         json_object('action', ?, 'reservedOn', ?, 'lostReason', ?, 'version', version + 1,
                     'previous', json_object('statusChangedAt', status_changed_at,
                                             'reservedOn', reserved_on,
                                             'lostReason', lost_reason)), ?
    FROM leads WHERE id = ? AND version = ?`;

const UPDATE_LEAD_SQL = `UPDATE leads
    SET status = ?, status_changed_at = ?, reserved_on = ?, lost_reason = ?, updated_at = ?,
        version = version + 1
  WHERE id = ? AND version = ?`;

export async function applyAction(
  db: D1Database,
  leadId: string,
  userId: string,
  change: LeadActionRequest,
  nowIso: string,
): Promise<ChangeResult> {
  const { requestId, version, action } = change;
  const sameRequest = (event: EventRow, data: Record<string, unknown>) =>
    event.lead_id === leadId && event.user_id === userId && data['action'] === action;

  const before = await repeated(db, requestId, sameRequest);
  if (before) return before;

  const lead = await db
    .prepare('SELECT status, version, reserved_on FROM leads WHERE id = ?')
    .bind(leadId)
    .first<{ status: LeadStatusId; version: number; reserved_on: string | null }>();
  if (!lead) return 'not_found';
  if (lead.version === version) {
    if (!canApply(action, lead.status)) return 'not_allowed';
    const to = LEAD_ACTIONS[action].to ?? (await statusBeforeLost(db, leadId));
    const lostReason: LostReason | null = change.lostReason ?? null;
    // Solo «Ya reservó» la cambia. Cancelar la conserva, para que Reabrir regrese con ella.
    const reservedOn = change.reservedOn ?? lead.reserved_on;
    const [inserted] = await db.batch([
      db
        .prepare(INSERT_CHANGE_SQL)
        .bind(
          requestId,
          userId,
          to,
          action,
          change.reservedOn ?? null,
          lostReason,
          nowIso,
          leadId,
          version,
        ),
      db.prepare(UPDATE_LEAD_SQL).bind(to, nowIso, reservedOn, lostReason, nowIso, leadId, version),
    ]);
    if ((inserted?.meta.changes ?? 0) > 0) {
      logEvent('lead_status_changed', { leadId, userId, action, from: lead.status, to });
      return 'applied';
    }
  }
  // Alguien ganó: pudo ser esta misma petición, mandada dos veces a la vez.
  return (await repeated(db, requestId, sameRequest)) ?? 'conflict';
}

const INSERT_UNDO_SQL = `INSERT INTO lead_events
    (id, lead_id, user_id, type, from_status, to_status, data, created_at)
  SELECT ?, id, ?, 'status_undone', status, ?, json_object('undoes', ?), ?
    FROM leads WHERE id = ? AND version = ?`;

const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/** Solo deshace un cambio propio, y solo si el lead sigue como ese cambio lo dejó. */
export async function undoAction(
  db: D1Database,
  leadId: string,
  userId: string,
  { requestId, eventId }: LeadUndoRequest,
  nowIso: string,
): Promise<ChangeResult> {
  const sameRequest = (event: EventRow, data: Record<string, unknown>) =>
    event.lead_id === leadId && event.user_id === userId && data['undoes'] === eventId;

  const before = await repeated(db, requestId, sameRequest);
  if (before) return before;

  const event = await readEvent(db, eventId);
  if (event?.lead_id !== leadId || event.user_id !== userId || event.type !== 'status_changed') {
    return 'not_found';
  }
  const data = eventData(event);
  const previous = record(data['previous']);
  const version = data['version'];
  const statusChangedAt = text(previous?.['statusChangedAt']);
  if (!previous || typeof version !== 'number' || !statusChangedAt || !event.from_status) {
    return 'not_found';
  }

  const [inserted] = await db.batch([
    db
      .prepare(INSERT_UNDO_SQL)
      .bind(requestId, userId, event.from_status, eventId, nowIso, leadId, version),
    db
      .prepare(UPDATE_LEAD_SQL)
      .bind(
        event.from_status,
        statusChangedAt,
        text(previous['reservedOn']),
        text(previous['lostReason']),
        nowIso,
        leadId,
        version,
      ),
  ]);
  if ((inserted?.meta.changes ?? 0) > 0) {
    logEvent('lead_status_undone', {
      leadId,
      userId,
      from: event.to_status,
      to: event.from_status,
    });
    return 'applied';
  }
  return (await repeated(db, requestId, sameRequest)) ?? 'conflict';
}
