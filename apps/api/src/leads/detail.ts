// Un cliente como lo ve la web: el renglón de la lista y el detalle. Lo usan la lista, el detalle
// y los cambios de estado, que responden con el cliente como quedó.

import {
  isLeadEditField,
  isLeadField,
  LEAD_FIELD_NAMES,
  type LeadAnswerView,
  type LeadDetail,
  type LeadEventView,
  type LeadListItem,
  type LeadStatusId,
} from '@oht/shared';
import { unreadSql } from './unread';

export interface ListRow {
  id: string;
  name: string | null;
  destination_raw: string | null;
  start_date: string | null;
  end_date: string | null;
  party_size: number | null;
  status: string;
  status_changed_at: string;
  next_contact_on: string | null;
  created_at: string;
  unread: number;
}

/**
 * Sin abrir para quien pregunta: llegó de Tally (track_unread) y esa persona no lo ha abierto.
 * Lleva un parámetro, el id de la persona, que va antes que los del WHERE.
 */
export const LIST_COLUMNS = `l.id, l.name, l.destination_raw, l.start_date, l.end_date, l.party_size, l.status, l.status_changed_at, l.next_contact_on, l.created_at,
  ${unreadSql('l', '?')} AS unread`;

/** El catálogo es fijo (migración 0001); un valor fuera de él sería una migración sin código. */
export function status(value: string): LeadStatusId {
  return value as LeadStatusId;
}

export function listItem(row: ListRow): LeadListItem {
  return {
    id: row.id,
    name: row.name,
    destination: row.destination_raw,
    startDate: row.start_date,
    endDate: row.end_date,
    partySize: row.party_size,
    status: status(row.status),
    statusChangedAt: row.status_changed_at,
    nextContactOn: row.next_contact_on,
    createdAt: row.created_at,
    unread: row.unread === 1,
  };
}

interface DetailRow extends ListRow {
  phone_raw: string | null;
  phone_e164: string | null;
  email: string | null;
  budget_raw: string | null;
  channel: string | null;
  priority: LeadDetail['priority'];
  notes: string;
  lost_reason: string | null;
  reserved_on: string | null;
  version: number;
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
  /** Nombre de la plantilla y si se editó, en los eventos que abrieron WhatsApp. */
  template: string | null;
  edited: number | null;
  /** JSON con los campos y fecha del próximo contacto, en los eventos `lead_edited`. */
  fields: string | null;
  next_contact_on: string | null;
}

/** Una pregunta del formulario por el que llegó el cliente, con campo o nombre propio. */
interface QuestionNameRow {
  question_key: string;
  field: string | null;
  custom_name: string | null;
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

/** Cómo se llama hoy cada pregunta. Se lee al mostrar: nada de esto se guarda en el cliente. */
function questionNames(rows: readonly QuestionNameRow[]): Map<string, string> {
  return new Map(
    rows.flatMap((row): [string, string][] => {
      const name = isLeadField(row.field) ? LEAD_FIELD_NAMES[row.field] : row.custom_name;
      return name === null ? [] : [[row.question_key, name]];
    }),
  );
}

function answerView(value: unknown, names: ReadonlyMap<string, string>): LeadAnswerView | null {
  if (!value || typeof value !== 'object') return null;
  const answer = value as { key?: unknown; label?: unknown; value?: unknown };
  if (typeof answer.label !== 'string') return null;
  return {
    label: answer.label,
    name: typeof answer.key === 'string' ? (names.get(answer.key) ?? null) : null,
    value: isAnswerValue(answer.value) ? answer.value : null,
  };
}

/** El historial de un lead es corto; el tope solo evita una respuesta desmedida. */
const MAX_EVENTS = 200;
/** Alguien con más viajes que estos se busca por teléfono en Clientes. */
const MAX_SAME_PHONE = 20;

/** El detalle para `userId` (la marca de no leído es por persona), o null si no existe. */
export async function readDetail(
  db: D1Database,
  userId: string,
  id: string,
): Promise<LeadDetail | null> {
  const [lead, events, others, questions] = await db.batch<
    DetailRow | EventRow | ListRow | QuestionNameRow
  >([
    db
      .prepare(
        `SELECT ${LIST_COLUMNS}, l.phone_raw, l.phone_e164, l.email, l.budget_raw, l.channel,
              l.priority, l.notes, l.lost_reason, l.reserved_on, l.version,
              l.missing_fields, l.answers
         FROM leads l WHERE l.id = ?`,
      )
      .bind(userId, id),
    db
      .prepare(
        `SELECT e.id, e.type, e.from_status, e.to_status, e.created_at, u.name AS user_name,
              json_extract(e.data, '$.whatsapp.name') AS template,
              json_extract(e.data, '$.whatsapp.edited') AS edited,
              CASE WHEN e.type = 'lead_edited' THEN json_extract(e.data, '$.fields') END AS fields,
              json_extract(e.data, '$.nextContactOn') AS next_contact_on
         FROM lead_events e LEFT JOIN users u ON u.id = e.user_id
        WHERE e.lead_id = ?
        ORDER BY e.created_at DESC, e.rowid DESC
        LIMIT ${String(MAX_EVENTS)}`,
      )
      .bind(id),
    // Sin teléfono normalizado no coincide con nadie: NULL no es igual a NULL.
    db
      .prepare(
        `SELECT ${LIST_COLUMNS} FROM leads l
          WHERE l.phone_e164 = (SELECT phone_e164 FROM leads WHERE id = ?) AND l.id <> ?
          ORDER BY l.created_at DESC, l.id DESC
          LIMIT ${String(MAX_SAME_PHONE)}`,
      )
      .bind(userId, id, id),
    // El formulario sale del envío: dos formularios pueden repetir la llave de una pregunta. Un
    // cliente de la hoja o agregado a mano no tiene formulario y no trae ninguna.
    db
      .prepare(
        `SELECT q.question_key, q.field, q.custom_name
           FROM submissions s JOIN form_questions q ON q.form_id = s.form_id
          WHERE s.lead_id = ? AND (q.field IS NOT NULL OR q.custom_name IS NOT NULL)`,
      )
      .bind(id),
  ]);
  const row = lead?.results[0] as DetailRow | undefined;
  if (!row) return null;

  const eventRows = (events?.results ?? []) as EventRow[];
  const names = questionNames((questions?.results ?? []) as QuestionNameRow[]);
  return {
    ...listItem(row),
    phone: row.phone_raw ?? row.phone_e164,
    phoneE164: row.phone_e164,
    email: row.email,
    budget: row.budget_raw,
    channel: row.channel,
    priority: row.priority,
    notes: row.notes,
    lostReason: row.lost_reason,
    reservedOn: row.reserved_on,
    version: row.version,
    missingFields: parseArray(row.missing_fields).filter((f): f is string => typeof f === 'string'),
    answers: parseArray(row.answers)
      .map((answer) => answerView(answer, names))
      .filter((a): a is LeadAnswerView => a !== null),
    samePhone: ((others?.results ?? []) as ListRow[]).map(listItem),
    events: eventRows.map((e): LeadEventView => ({
      id: e.id,
      type: e.type,
      fromStatus: e.from_status === null ? null : status(e.from_status),
      toStatus: e.to_status === null ? null : status(e.to_status),
      userName: e.user_name,
      createdAt: e.created_at,
      ...(e.template === null
        ? {}
        : { whatsapp: { template: e.template, edited: e.edited === 1 } }),
      ...(e.fields === null
        ? {}
        : {
            edited: {
              fields: parseArray(e.fields).filter(isLeadEditField),
              nextContactOn: e.next_contact_on,
            },
          }),
    })),
  };
}
