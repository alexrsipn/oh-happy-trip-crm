// Editar a un cliente (fase 2, tarea 6; docs/diseno.md, Edición).
//
// - Igual que los cambios de estado (actions.ts): evento y lead en un batch() con la misma versión,
//   y el id del evento es el `requestId`, para que un reintento no repita el cambio.
// - El evento dice qué campos cambiaron, nunca sus valores; solo lleva la fecha del próximo
//   contacto. Con esos nombres, reprocesar desde Campos respeta lo editado (refill.ts).
// - Las respuestas del formulario y el envío original no se tocan.

import {
  businessDate,
  destinationId,
  isLeadEditField,
  LEAD_EDIT_FIELDS,
  LEAD_MAX_NOTES,
  LEAD_MAX_PARTY,
  LEAD_MAX_PHONE,
  LEAD_MAX_TEXT,
  LEAD_PRIORITIES,
  MIN_RESERVED_ON,
  type LeadEditField,
  type LeadEditRequest,
  type LeadEdits,
} from '@oht/shared';
import { logEvent } from '../log';
import { isUuid, isVersion, record, repeated, type ChangeResult, type EventRow } from './actions';
import { KEY_FIELDS, parseEmail, parseTripDate } from './interpret';
import { normalizePhone } from './phone';

export const INVALID = Symbol('invalid');
type Parsed = string | number | null | typeof INVALID;

/** Texto sin espacios a los lados; vacío cuenta como borrado. */
function text(value: unknown, max: number): string | null | typeof INVALID {
  if (value === null) return null;
  if (typeof value !== 'string' || value.length > max) return INVALID;
  return value.trim() || null;
}

function day(value: unknown): string | null | typeof INVALID {
  if (value === null) return null;
  return typeof value === 'string' && parseTripDate(value) === value ? value : INVALID;
}

export function parseField(field: LeadEditField, value: unknown, today: string): Parsed {
  switch (field) {
    case 'name':
    case 'destination':
    case 'budget':
    case 'channel':
      return text(value, LEAD_MAX_TEXT);
    case 'phone':
      return text(value, LEAD_MAX_PHONE);
    case 'email': {
      const written = text(value, LEAD_MAX_TEXT);
      return typeof written === 'string' ? (parseEmail(written) ?? INVALID) : written;
    }
    case 'start_date':
    case 'end_date':
      return day(value);
    case 'party_size':
      if (value === null) return null;
      return typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= 1 &&
        value <= LEAD_MAX_PARTY
        ? value
        : INVALID;
    case 'priority':
      return value === null ? null : (LEAD_PRIORITIES.find((p) => p === value) ?? INVALID);
    case 'notes':
      return typeof value === 'string' && value.length <= LEAD_MAX_NOTES ? value.trim() : INVALID;
    case 'reserved_on': {
      // No se borra: la fase 3 cuenta desde ella. Como texto, YYYY-MM-DD se ordena igual.
      const date = day(value);
      return typeof date === 'string' && date >= MIN_RESERVED_ON && date <= today ? date : INVALID;
    }
    case 'next_contact': {
      const date = day(value);
      return typeof date === 'string' && date < today ? INVALID : date;
    }
  }
}

/** El cuerpo de la petición, o null si algo sobra, falta o no es válido. */
export function parseEdit(value: unknown, now: Date): LeadEditRequest | null {
  const body = record(value);
  const given = record(body?.['changes']);
  if (!body || !given) return null;
  const { requestId, version } = body;
  if (!isUuid(requestId) || !isVersion(version)) return null;
  const keys = Object.keys(given);
  if (keys.length === 0 || !keys.every(isLeadEditField)) return null;
  const today = businessDate(now);
  const changes: Partial<Record<LeadEditField, string | number | null>> = {};
  // En el orden de la lista: el evento queda igual sin importar cómo se mandó.
  for (const field of LEAD_EDIT_FIELDS) {
    if (!Object.hasOwn(given, field)) continue;
    const parsed = parseField(field, given[field], today);
    if (parsed === INVALID) return null;
    changes[field] = parsed;
  }
  return { requestId, version, changes: changes as Partial<LeadEdits> };
}

/** Columna de cada valor. El teléfono y el destino escriben además su versión normalizada. */
export const COLUMN: Record<LeadEditField, string> = {
  name: 'name',
  phone: 'phone_raw',
  email: 'email',
  destination: 'destination_raw',
  start_date: 'start_date',
  end_date: 'end_date',
  party_size: 'party_size',
  budget: 'budget_raw',
  channel: 'channel',
  priority: 'priority',
  reserved_on: 'reserved_on',
  notes: 'notes',
  next_contact: 'next_contact_on',
};

const INSERT_EDIT_SQL = `INSERT INTO lead_events
    (id, lead_id, user_id, type, from_status, to_status, data, created_at)
  SELECT ?, id, ?, 'lead_edited', NULL, NULL, json_set(?, '$.version', version + 1), ?
    FROM leads WHERE id = ? AND version = ?`;

interface CurrentRow {
  status: string;
  version: number;
  name: string | null;
  phone: string | null;
  destination: string | null;
  start_date: string | null;
  end_date: string | null;
}

export async function editLead(
  db: D1Database,
  leadId: string,
  userId: string,
  { requestId, version, changes }: LeadEditRequest,
  nowIso: string,
): Promise<ChangeResult | 'invalid_phone'> {
  const fields = LEAD_EDIT_FIELDS.filter((field) => Object.hasOwn(changes, field));
  const nextContactOn = changes.next_contact ?? null;
  const sameRequest = (event: EventRow, data: Record<string, unknown>) =>
    event.lead_id === leadId &&
    event.user_id === userId &&
    event.type === 'lead_edited' &&
    JSON.stringify(data['fields']) === JSON.stringify(fields) &&
    (data['nextContactOn'] ?? null) === nextContactOn;

  const before = await repeated(db, requestId, sameRequest);
  if (before) return before;

  const phoneE164 = normalizePhone(changes.phone);
  if (changes.phone && !phoneE164) return 'invalid_phone';

  const lead = await db
    .prepare(
      `SELECT status, version, name, phone_raw AS phone, destination_raw AS destination,
              start_date, end_date FROM leads WHERE id = ?`,
    )
    .bind(leadId)
    .first<CurrentRow>();
  if (!lead) return 'not_found';
  if (lead.version === version) {
    if (changes.reserved_on !== undefined && lead.status !== 'reservado') return 'not_allowed';
    const after = { ...lead, ...changes };
    const movesDates = changes.start_date !== undefined || changes.end_date !== undefined;
    if (movesDates && after.start_date && after.end_date && after.end_date < after.start_date) {
      return 'invalid_request';
    }

    const set: [column: string, value: string | number | null][] = fields.map((field) => [
      COLUMN[field],
      changes[field] ?? null,
    ]);
    if (changes.phone !== undefined) set.push(['phone_e164', phoneE164]);
    if (changes.destination !== undefined) {
      set.push(['destination_id', destinationId(changes.destination)]);
    }
    if (KEY_FIELDS.some((field) => changes[field] !== undefined)) {
      set.push(['missing_fields', JSON.stringify(KEY_FIELDS.filter((f) => after[f] === null))]);
    }
    const data = JSON.stringify({
      fields,
      ...(changes.next_contact === undefined ? {} : { nextContactOn }),
    });
    const [inserted] = await db.batch([
      db.prepare(INSERT_EDIT_SQL).bind(requestId, userId, data, nowIso, leadId, version),
      db
        .prepare(
          `UPDATE leads SET ${set.map(([column]) => `${column} = ?`).join(', ')},
                  updated_at = ?, version = version + 1
            WHERE id = ? AND version = ?`,
        )
        .bind(...set.map(([, value]) => value), nowIso, leadId, version),
    ]);
    if ((inserted?.meta.changes ?? 0) > 0) {
      logEvent('lead_edited', { leadId, userId, fields: fields.join(',') });
      return 'applied';
    }
  }
  return (await repeated(db, requestId, sameRequest)) ?? 'conflict';
}
