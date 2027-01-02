// Agregar a un cliente a mano (fase 2, tarea 7; docs/diseno.md, Agregar cliente).
//
// - El id del cliente sale del `requestId`, que también es el id de su evento: dos toques o un
//   reintento encuentran al mismo cliente y no crean otro.
// - El teléfono se compara ya normalizado, en la misma sentencia que guarda. Si existe no se
//   guarda, salvo que quien lo agrega ya lo haya visto (`allowDuplicate`). Nada se fusiona.
// - No pasa por `submissions` ni avisa a nadie, y cuenta como abierto: lo escribió quien lo agrega.

import {
  businessDate,
  destinationId,
  isLeadField,
  LEAD_FIELDS,
  type LeadCreateRequest,
  type LeadField,
  type LeadListItem,
} from '@oht/shared';
import { logEvent } from '../log';
import { isUuid, record, repeated } from './actions';
import { LIST_COLUMNS, listItem, type ListRow } from './detail';
import { COLUMN, INVALID, parseField } from './edit';
import { KEY_FIELDS } from './interpret';
import { normalizePhone } from './phone';

export const manualLeadId = (requestId: string) => `manual_${requestId}`;

/** Más que esto no ayuda a decidir. */
const MAX_MATCHES = 5;

/** El cuerpo de la petición, o null si algo sobra, falta o no es válido. */
export function parseCreate(value: unknown, now: Date): LeadCreateRequest | null {
  const body = record(value);
  const given = record(body?.['lead']);
  if (!body || !given) return null;
  const { requestId, allowDuplicate } = body;
  if (!isUuid(requestId)) return null;
  if (allowDuplicate !== undefined && typeof allowDuplicate !== 'boolean') return null;
  if (!Object.keys(given).every(isLeadField)) return null;
  const today = businessDate(now);
  const lead: Partial<Record<LeadField, string | number | null>> = {};
  for (const field of LEAD_FIELDS) {
    if (!Object.hasOwn(given, field)) continue;
    const parsed = parseField(field, given[field], today);
    if (parsed === INVALID) return null;
    lead[field] = parsed;
  }
  if (!lead.name || !lead.phone) return null;
  if (lead.start_date && lead.end_date && lead.end_date < lead.start_date) return null;
  return {
    requestId,
    lead: lead as LeadCreateRequest['lead'],
    allowDuplicate: allowDuplicate ?? false,
  };
}

const INSERT_EVENT_SQL = `INSERT INTO lead_events (id, lead_id, user_id, type, to_status, created_at)
  SELECT ?, id, ?, 'created', status, ? FROM leads
   WHERE id = ? AND NOT EXISTS (SELECT 1 FROM lead_events WHERE lead_id = leads.id)`;

export type CreateResult =
  { kind: 'created' | 'repeated' | 'invalid_request' | 'invalid_phone' } | DuplicateResult;

interface DuplicateResult {
  kind: 'duplicate';
  matches: LeadListItem[];
}

export async function createManualLead(
  db: D1Database,
  userId: string,
  { requestId, lead, allowDuplicate = false }: LeadCreateRequest,
  nowIso: string,
): Promise<CreateResult> {
  const id = manualLeadId(requestId);
  const findRepeated = () =>
    repeated(
      db,
      requestId,
      (event) => event.lead_id === id && event.user_id === userId && event.type === 'created',
    );

  const before = await findRepeated();
  if (before) return { kind: before };
  const phoneE164 = normalizePhone(lead.phone);
  if (!phoneE164) return { kind: 'invalid_phone' };

  const values: [column: string, value: string | number | null][] = [
    ['id', id],
    ['origin', 'manual'],
    ...LEAD_FIELDS.map((field): [string, string | number | null] => [
      COLUMN[field],
      lead[field] ?? null,
    ]),
    ['phone_e164', phoneE164],
    ['destination_id', destinationId(lead.destination ?? null)],
    ['status', 'nuevo'],
    ['status_changed_at', nowIso],
    ['missing_fields', JSON.stringify(KEY_FIELDS.filter((field) => !lead[field]))],
    ['created_at', nowIso],
    ['updated_at', nowIso],
  ];
  const [inserted] = await db.batch([
    db
      .prepare(
        `INSERT INTO leads (${values.map(([column]) => column).join(', ')})
         SELECT ${values.map(() => '?').join(', ')}
          WHERE ? OR NOT EXISTS (SELECT 1 FROM leads WHERE phone_e164 = ?)
         ON CONFLICT (id) DO NOTHING`,
      )
      .bind(...values.map(([, value]) => value), allowDuplicate ? 1 : 0, phoneE164),
    db.prepare(INSERT_EVENT_SQL).bind(requestId, userId, nowIso, id),
  ]);
  if ((inserted?.meta.changes ?? 0) > 0) {
    logEvent('lead_created', { leadId: id, userId, origin: 'manual' });
    return { kind: 'created' };
  }

  // La misma petición pudo llegar dos veces a la vez: la otra ya lo creó.
  const after = await findRepeated();
  if (after) return { kind: after };
  const { results } = await db
    .prepare(
      `SELECT ${LIST_COLUMNS} FROM leads l WHERE l.phone_e164 = ?
        ORDER BY l.created_at DESC, l.id DESC LIMIT ${String(MAX_MATCHES)}`,
    )
    .bind(userId, phoneE164)
    .all<ListRow>();
  return { kind: 'duplicate', matches: results.map(listItem) };
}
