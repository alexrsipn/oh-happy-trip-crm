// Importación de la hoja de Andy (tarea 7). Une `Tally(ReadOnly)` con `Seguimiento` por
// Submission ID, convierte cada fila en lead y genera SQL que se puede repetir sin duplicar.
//
// Puro: no toca la base ni archivos. Lo usa scripts/import-sheet.ts y lo prueban
// test/import/*.test.ts. Importaciones con extensión para que Node lo cargue directamente.
// Nada de lo que sale de summarize() lleva nombres, teléfonos ni correos (regla 5).

import type { LeadAnswer } from '../db/schema';
import {
  KEY_FIELDS,
  parseEmail,
  parsePartySize,
  parseTripDate,
  type LeadDraft,
} from '../leads/interpret.ts';
import { normalizePhone } from '../leads/phone.ts';
import { IMPORT_ALLOWED_SQL } from '../mode/guard-sql.ts';
import type { CsvTable } from './csv.ts';

/**
 * Zona de `Submitted at` en la hoja. Se supone UTC; antes de cargar producción se compara con
 * un envío de la copia (docs/decisiones.md).
 */
export const SHEET_TIME_ZONE = 'UTC';

/** docs/modelo-de-datos.md, «De la hoja actual a los estados nuevos». */
export const STATUS_MAP: Readonly<Record<string, string>> = {
  nuevo: 'nuevo',
  contactado: 'contactado',
  'cotización enviada': 'cotizacion_enviada',
  'en seguimiento': 'cotizacion_enviada',
  confirmado: 'reservado',
  perdido: 'perdido',
};

const PRIORITIES = ['alta', 'media', 'baja'] as const;
type Priority = (typeof PRIORITIES)[number];

const SUBMISSION_ID = 'Submission ID';
const SUBMITTED_AT = 'Submitted at';
const INTERNAL_ID = 'ID interno';
const STATUS = 'Estado';
const NOTES = 'Notas internas';
const MANUAL_PRIORITY = 'Prioridad manual';
/** Columnas de Tally que no son respuestas. */
const TALLY_SYSTEM = new Set([SUBMISSION_ID, 'Respondent ID', SUBMITTED_AT]);

type Source = 'seguimiento' | 'tally';
/** De dónde sale cada campo, en orden: gana la primera columna con dato. */
export const COLUMNS = {
  name: [
    ['seguimiento', 'Cliente'],
    ['tally', 'nombreCompleto'],
    ['tally', 'nombre'],
  ],
  phone: [
    ['seguimiento', 'Teléfono'],
    ['tally', 'contactoTelefono'],
  ],
  email: [['tally', 'contactoCorreo']],
  destination: [
    ['seguimiento', 'Destino principal'],
    ['tally', 'destinoPrincipal'],
  ],
  startDate: [['tally', 'startDate']],
  endDate: [['tally', 'endDate']],
  partySize: [
    ['seguimiento', 'Personas'],
    ['tally', 'cantidadPersonas'],
  ],
  budget: [
    ['seguimiento', 'Presupuesto'],
    ['tally', 'presupuesto'],
    ['tally', 'presupuestoHotel'],
  ],
  channel: [['tally', '¿Cómo te enteraste de mis servicios?']],
} as const satisfies Record<string, readonly (readonly [Source, string])[]>;

export interface ImportRow {
  submissionId: string;
  leadId: string;
  /** Fila en Tally(ReadOnly), para los mensajes. */
  rowNumber: number;
  submittedAt: string;
  sheetStatus: string;
  status: string;
  notes: string;
  priority: Priority | null;
  lead: LeadDraft;
  answers: LeadAnswer[];
  missingFields: string[];
  payload: { source: 'sheet'; tally: Record<string, string>; seguimiento: Record<string, string> };
}

export interface ImportError {
  sheet: 'Tally(ReadOnly)' | 'Seguimiento';
  rowNumber: number | null;
  submissionId: string | null;
  message: string;
}

export interface Destination {
  id: string;
  formText: string;
}

/** El mismo id que usa el webhook (docs/decisiones.md): un envío nunca da dos leads. */
export const leadIdFor = (submissionId: string) => `tally_${submissionId}`;

function requiredHeaders(source: Source): string[] {
  const fromColumns = Object.values(COLUMNS)
    .flat()
    .filter(([s]) => s === source)
    .map(([, header]) => header);
  return source === 'tally'
    ? [SUBMISSION_ID, SUBMITTED_AT, ...fromColumns]
    : [INTERNAL_ID, STATUS, NOTES, MANUAL_PRIORITY, ...fromColumns];
}

/** `YYYY-MM-DD HH:MM:SS` en SHEET_TIME_ZONE → ISO 8601 UTC. */
export function sheetInstantToIso(
  value: string,
  timeZone: string = SHEET_TIME_ZONE,
): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const asUtc = Date.UTC(y, mo - 1, d, h, mi, s);
  const check = new Date(asUtc);
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || h > 23 || mi > 59 || s > 59) {
    return null;
  }
  return new Date(asUtc - offsetMs(asUtc, timeZone)).toISOString();
}

/** Diferencia de la zona respecto a UTC en ese instante, con Intl (sin tablas propias). */
function offsetMs(instant: number, timeZone: string): number {
  if (timeZone === 'UTC') return 0;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return (
    Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) -
    instant
  );
}

/** Las exportaciones quitan el `+`: un número de solo dígitos con lada lo recupera. */
export function sheetPhoneToE164(raw: string | null): string | null {
  if (!raw) return null;
  const digits = raw.trim();
  if (/^\d{11,15}$/.test(digits)) return normalizePhone(`+${digits}`);
  return normalizePhone(digits);
}

/** Columnas `grupo (opción)` con TRUE/FALSE: repiten lo que ya dice la columna `grupo`. */
function perOptionColumns(headers: readonly string[]): Set<string> {
  const names = new Set(headers);
  return new Set(
    headers.filter((h) => {
      const m = /^(.+?) \(.+\)$/.exec(h);
      return m?.[1] !== undefined && names.has(m[1]);
    }),
  );
}

const blank = (value: string | undefined) => value === undefined || value.trim() === '';

export function joinSheets(
  tally: CsvTable,
  seguimiento: CsvTable,
  destinations: readonly Destination[],
): { rows: ImportRow[]; errors: ImportError[] } {
  const errors: ImportError[] = [];
  for (const [sheet, table, source] of [
    ['Tally(ReadOnly)', tally, 'tally'],
    ['Seguimiento', seguimiento, 'seguimiento'],
  ] as const) {
    const missing = requiredHeaders(source).filter((h) => !table.headers.includes(h));
    if (missing.length > 0) {
      errors.push({
        sheet,
        rowNumber: 1,
        submissionId: null,
        message: `faltan columnas: ${missing.join(', ')}`,
      });
    }
  }
  if (errors.length > 0) return { rows: [], errors };

  const tracking = new Map<string, CsvTable['rows'][number]>();
  for (const row of seguimiento.rows) {
    const id = row.values[INTERNAL_ID]?.trim() ?? '';
    const error = (message: string) =>
      errors.push({
        sheet: 'Seguimiento',
        rowNumber: row.rowNumber,
        submissionId: id || null,
        message,
      });
    if (!id) error('fila sin ID interno');
    else if (tracking.has(id)) error('ID interno repetido');
    else tracking.set(id, row);
  }

  const skipped = perOptionColumns(tally.headers);
  const catalog = new Map(destinations.map((d) => [d.formText, d.id]));
  const seen = new Set<string>();
  const rows: ImportRow[] = [];

  for (const row of tally.rows) {
    const id = row.values[SUBMISSION_ID]?.trim() ?? '';
    const error = (message: string) =>
      errors.push({
        sheet: 'Tally(ReadOnly)',
        rowNumber: row.rowNumber,
        submissionId: id || null,
        message,
      });
    if (!id) {
      error('fila sin Submission ID');
      continue;
    }
    if (seen.has(id)) {
      error('Submission ID repetido');
      continue;
    }
    seen.add(id);
    const track = tracking.get(id);
    if (!track) {
      error('no aparece en Seguimiento');
      continue;
    }
    tracking.delete(id);

    const submittedAt = sheetInstantToIso(row.values[SUBMITTED_AT] ?? '');
    if (!submittedAt) error('Submitted at no tiene la forma AAAA-MM-DD HH:MM:SS');
    const sheetStatus = (track.values[STATUS] ?? '').trim();
    const status = STATUS_MAP[sheetStatus.toLowerCase()];
    if (!status) error(`estado desconocido en Seguimiento: «${sheetStatus}»`);
    const priorityText = (track.values[MANUAL_PRIORITY] ?? '').trim().toLowerCase();
    const priority = priorityText === '' ? null : PRIORITIES.find((p) => p === priorityText);
    if (priority === undefined) error(`prioridad manual desconocida: «${priorityText}»`);
    if (!submittedAt || !status || priority === undefined) continue;

    const pick = (field: keyof typeof COLUMNS): string | null => {
      for (const [source, header] of COLUMNS[field]) {
        const value = (source === 'tally' ? row : track).values[header];
        if (!blank(value)) return (value ?? '').trim();
      }
      return null;
    };

    const phoneRaw = pick('phone');
    const destinationRaw = pick('destination');
    const lead: LeadDraft = {
      name: pick('name'),
      phoneRaw,
      phoneE164: sheetPhoneToE164(phoneRaw),
      email: parseEmail(pick('email')),
      destinationRaw,
      destinationId: destinationRaw ? (catalog.get(destinationRaw) ?? null) : null,
      startDate: parseTripDate(pick('startDate')),
      endDate: parseTripDate(pick('endDate')),
      partySize: parsePartySize(pick('partySize')),
      budgetRaw: pick('budget'),
      channel: pick('channel'),
    };
    const present: Record<(typeof KEY_FIELDS)[number], unknown> = {
      name: lead.name,
      phone: lead.phoneRaw,
      destination: lead.destinationRaw,
      start_date: lead.startDate,
    };

    rows.push({
      submissionId: id,
      leadId: leadIdFor(id),
      rowNumber: row.rowNumber,
      submittedAt,
      sheetStatus,
      status,
      notes: (track.values[NOTES] ?? '').trim(),
      priority,
      lead,
      answers: tally.headers
        .filter((h) => h !== '' && !TALLY_SYSTEM.has(h) && !skipped.has(h))
        .filter((h) => !blank(row.values[h]))
        .map((h) => ({ key: null, label: h, type: 'SHEET', value: (row.values[h] ?? '').trim() })),
      missingFields: KEY_FIELDS.filter((f) => present[f] === null),
      payload: { source: 'sheet', tally: row.values, seguimiento: track.values },
    });
  }

  for (const [id, row] of tracking) {
    errors.push({
      sheet: 'Seguimiento',
      rowNumber: row.rowNumber,
      submissionId: id,
      message: 'no aparece en Tally(ReadOnly)',
    });
  }
  return { rows, errors };
}

// ---------- SQL ----------

type SqlValue = string | number | null;
/** Literal de SQLite. Quita el carácter nulo, que SQLite no acepta en un literal. */
export function sqlLiteral(value: SqlValue): string {
  if (value === null) return 'NULL';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('número inválido');
    return String(value);
  }
  return `'${value.replaceAll('\u0000', '').replaceAll("'", "''")}'`;
}

const list = (values: SqlValue[]) => values.map(sqlLiteral).join(', ');

/** Modo hoja (fase 2, tarea 1): en modo app ninguna sentencia de la importación escribe. */
const ALLOWED = IMPORT_ALLOWED_SQL;

/**
 * Sentencias que se pueden repetir: la segunda corrida no crea nada y solo cambia estado,
 * notas y prioridad. Un lead que ya existía (por webhook o una importación anterior) no cambia
 * ningún otro dato. Cada cambio de estado deja su evento antes de aplicarse (regla 6).
 * Todas llevan la condición del modo hoja: en modo app no escriben nada, ni la primera vez.
 */
export function buildImportSql(
  rows: readonly ImportRow[],
  nowIso: string,
  uuid: () => string = () => crypto.randomUUID(),
): string[] {
  const statements: string[] = [];
  const unknownDestinations = new Set<string>();

  for (const r of rows) {
    const lead = sqlLiteral(r.leadId);
    const status = sqlLiteral(r.status);
    const l = r.lead;
    statements.push(
      `INSERT INTO submissions (id, source, form_id, submitted_at, received_at, payload) SELECT ${list([r.submissionId, 'sheet', null, r.submittedAt, nowIso, JSON.stringify(r.payload)])} WHERE ${ALLOWED} ON CONFLICT (id) DO NOTHING;`,
      `INSERT INTO leads (id, origin, name, phone_raw, phone_e164, email, destination_raw, destination_id, start_date, end_date, party_size, budget_raw, channel, status, status_changed_at, priority, notes, answers, missing_fields, created_at, updated_at) SELECT ${list([r.leadId, 'import', l.name, l.phoneRaw, l.phoneE164, l.email, l.destinationRaw, l.destinationId, l.startDate, l.endDate, l.partySize, l.budgetRaw, l.channel, r.status, r.submittedAt, r.priority, r.notes, JSON.stringify(r.answers), JSON.stringify(r.missingFields), r.submittedAt, nowIso])} WHERE ${ALLOWED} ON CONFLICT (id) DO NOTHING;`,
      `INSERT INTO lead_events (id, lead_id, type, to_status, data, created_at) SELECT ${list([uuid()])}, id, 'imported', status, ${sqlLiteral(JSON.stringify({ submissionId: r.submissionId, source: 'sheet' }))}, ${sqlLiteral(nowIso)} FROM leads WHERE id = ${lead} AND NOT EXISTS (SELECT 1 FROM lead_events WHERE lead_id = ${lead}) AND ${ALLOWED};`,
      `UPDATE submissions SET lead_id = ${lead} WHERE id = ${sqlLiteral(r.submissionId)} AND lead_id IS NULL AND NOT EXISTS (SELECT 1 FROM submissions WHERE lead_id = ${lead}) AND ${ALLOWED};`,
      `INSERT INTO lead_events (id, lead_id, type, from_status, to_status, data, created_at) SELECT ${list([uuid()])}, id, 'status_changed', status, ${status}, ${sqlLiteral(JSON.stringify({ source: 'sheet' }))}, ${sqlLiteral(nowIso)} FROM leads WHERE id = ${lead} AND status != ${status} AND ${ALLOWED};`,
      `UPDATE leads SET status = ${status}, status_changed_at = ${sqlLiteral(nowIso)}, updated_at = ${sqlLiteral(nowIso)}, version = version + 1 WHERE id = ${lead} AND status != ${status} AND ${ALLOWED};`,
      `UPDATE leads SET notes = ${sqlLiteral(r.notes)}, priority = ${sqlLiteral(r.priority)}, updated_at = ${sqlLiteral(nowIso)}, version = version + 1 WHERE id = ${lead} AND (notes != ${sqlLiteral(r.notes)} OR priority IS NOT ${sqlLiteral(r.priority)}) AND ${ALLOWED};`,
    );
    if (l.destinationRaw && !l.destinationId) unknownDestinations.add(l.destinationRaw);
  }

  for (const text of unknownDestinations) {
    statements.push(
      `INSERT INTO system_alerts (id, dedupe_key, message, created_at) SELECT ${list([uuid(), `unknown_destination:${text}`, `Destino sin catálogo: «${text}». Agrégalo a destinos o corrige la hoja.`, nowIso])} WHERE ${ALLOWED} ON CONFLICT DO NOTHING;`,
    );
  }
  return statements;
}

// ---------- Resumen ----------

export interface ExistingLead {
  status: string;
  notes: string;
  priority: string | null;
}

export interface ImportSummary {
  rows: number;
  bySheetStatus: Record<string, number>;
  byStatus: Record<string, number>;
  created: number;
  existing: number;
  statusChanges: number;
  notesOrPriorityChanges: number;
  unknownDestinations: string[];
  phonesNotNormalized: number;
  missingFields: Record<string, number>;
}

const increment = (record: Record<string, number>, key: string) => {
  record[key] = (record[key] ?? 0) + 1;
};

export function summarize(
  rows: readonly ImportRow[],
  existing: ReadonlyMap<string, ExistingLead>,
): ImportSummary {
  const summary: ImportSummary = {
    rows: rows.length,
    bySheetStatus: {},
    byStatus: {},
    created: 0,
    existing: 0,
    statusChanges: 0,
    notesOrPriorityChanges: 0,
    unknownDestinations: [],
    phonesNotNormalized: 0,
    missingFields: {},
  };
  const unknown = new Set<string>();
  for (const r of rows) {
    increment(summary.bySheetStatus, r.sheetStatus);
    increment(summary.byStatus, r.status);
    const current = existing.get(r.leadId);
    if (current) {
      summary.existing++;
      if (current.status !== r.status) summary.statusChanges++;
      if (current.notes !== r.notes || current.priority !== r.priority)
        summary.notesOrPriorityChanges++;
    } else {
      summary.created++;
    }
    if (r.lead.destinationRaw && !r.lead.destinationId) unknown.add(r.lead.destinationRaw);
    if (r.lead.phoneRaw && !r.lead.phoneE164) summary.phonesNotNormalized++;
    for (const field of r.missingFields) increment(summary.missingFields, field);
  }
  summary.unknownDestinations = [...unknown].sort();
  return summary;
}

const counts = (record: Record<string, number>) =>
  Object.entries(record)
    .sort(([, a], [, b]) => b - a)
    .map(([k, n]) => `${k}: ${String(n)}`)
    .join(', ') || 'ninguno';

/** Texto para la terminal. Solo totales y textos de catálogo, nunca datos de personas. */
export function formatSummary(s: ImportSummary): string {
  return [
    `Filas unidas por Submission ID: ${String(s.rows)}`,
    `Estados en la hoja: ${counts(s.bySheetStatus)}`,
    `Estados en la app: ${counts(s.byStatus)}`,
    `Leads nuevos: ${String(s.created)}; ya existentes: ${String(s.existing)} (cambios de estado: ${String(s.statusChanges)}, de notas o prioridad: ${String(s.notesOrPriorityChanges)})`,
    `Destinos fuera del catálogo: ${s.unknownDestinations.length > 0 ? s.unknownDestinations.join(', ') : 'ninguno'}`,
    `Teléfonos sin normalizar (se conserva el original): ${String(s.phonesNotNormalized)}`,
    `Campos clave faltantes: ${counts(s.missingFields)}`,
  ].join('\n');
}

export function formatErrors(errors: readonly ImportError[]): string {
  return errors
    .map(
      (e) =>
        `  ${e.sheet}${e.rowNumber ? `, fila ${String(e.rowNumber)}` : ''}${e.submissionId ? ` (${e.submissionId})` : ''}: ${e.message}`,
    )
    .join('\n');
}
