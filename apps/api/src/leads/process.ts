// Convierte un envío guardado en lead. Lead, evento, preguntas vistas, avisos y el enlace en
// submissions se escriben en un solo db.batch(): todo o nada (CLAUDE.md).
// Si algo falla, el envío conserva su error y el cron lo vuelve a intentar (regla 1).
//
// SQL directo sobre D1, sin Drizzle (fase 2, tarea 3a): el webhook y el cron casi siempre llegan a
// un isolate nuevo, y la primera vez que corría el armado de consultas de Drizzle costaba ~2.5 ms
// de los 10 de CPU del plan gratuito. test/leads/golden.test.ts fija que las filas no cambian.

import type { LeadField } from '../db/schema';
import { single } from '../db/d1';
import { d1Message, logEvent } from '../log';
import { interpretSubmission, type InterpretContext } from './interpret';

/** D1 admite 100 parámetros por sentencia; cada pregunta usa 6. */
const QUESTIONS_PER_STATEMENT = 16;
/** Cada aviso usa 4 parámetros. */
const ALERTS_PER_STATEMENT = 25;
/** Cuántos envíos pendientes toma cada corrida del cron. */
export const PENDING_BATCH_SIZE = 5;
const MAX_ERROR_LENGTH = 500;

export type ProcessResult =
  | { status: 'created'; leadId: string }
  | { status: 'already_processed' }
  | { status: 'not_found' }
  | { status: 'failed'; error: string };

/** Lo que hace falta del envío guardado para crear su lead. */
export interface StoredSubmission {
  id: string;
  formId: string | null;
  submittedAt: string;
}

type Stage = 'read' | 'interpret' | 'store';

/** El id del lead sale del envío: dos procesos simultáneos no pueden crear dos leads. */
export const leadIdFor = (submissionId: string) => `tally_${submissionId}`;

function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

/** `(?, ?, …)` repetido `rows` veces, para un INSERT de varias filas. */
function placeholders(rows: number, columns: number): string {
  const row = `(${Array.from({ length: columns }, () => '?').join(', ')})`;
  return Array.from({ length: rows }, () => row).join(', ');
}

const QUESTION_FIELDS_SQL =
  'SELECT question_key, field FROM form_questions WHERE form_id = ? AND field IS NOT NULL';
const DESTINATIONS_SQL = 'SELECT id, form_text FROM destinations';

interface QuestionFieldRow {
  question_key: string;
  field: LeadField | null;
}

interface DestinationRow {
  id: string;
  form_text: string;
}

/** Asignaciones vigentes del formulario y catálogo de destinos, en un solo viaje a D1. */
export async function loadContext(
  db: D1Database,
  formId: string | null,
): Promise<InterpretContext> {
  let assigned: QuestionFieldRow[] = [];
  let catalog: DestinationRow[];
  if (formId) {
    const [questions, places] = await single(
      db.batch([db.prepare(QUESTION_FIELDS_SQL).bind(formId), db.prepare(DESTINATIONS_SQL)]),
    );
    assigned = (questions?.results ?? []) as QuestionFieldRow[];
    catalog = (places?.results ?? []) as DestinationRow[];
  } else {
    catalog = (await single(db.prepare(DESTINATIONS_SQL).all<DestinationRow>())).results;
  }
  return {
    formId,
    questionFields: new Map(
      assigned.flatMap((q): [string, LeadField][] => (q.field ? [[q.question_key, q.field]] : [])),
    ),
    destinations: catalog.map((d) => ({ id: d.id, formText: d.form_text })),
  };
}

const INSERT_LEAD_SQL = `INSERT INTO leads (id, origin, name, phone_raw, phone_e164, email,
    destination_raw, destination_id, start_date, end_date, party_size, budget_raw, channel, status,
    status_changed_at, answers, missing_fields, created_at, updated_at, track_unread)
  VALUES (?, 'form', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'nuevo', ?, ?, ?, ?, ?, 1)`;

const INSERT_CREATED_EVENT_SQL = `INSERT INTO lead_events (id, lead_id, type, to_status, data, created_at)
  VALUES (?, ?, 'created', 'nuevo', ?, ?)`;

/** Conserva el campo asignado; actualiza texto, tipo y última vez vista. */
const UPSERT_QUESTIONS_TAIL = `ON CONFLICT (form_id, question_key) DO UPDATE SET
    label = excluded.label, type = excluded.type, last_seen_at = excluded.last_seen_at`;

const LINK_SUBMISSION_SQL =
  'UPDATE submissions SET lead_id = ?, error = NULL WHERE id = ? AND lead_id IS NULL';

/** Interpreta un envío ya guardado y escribe su lead en un solo batch(). */
async function createLead(
  db: D1Database,
  submission: StoredSubmission,
  payload: unknown,
  nowIso: string,
  progress: { stage: Stage },
): Promise<ProcessResult> {
  const context = await loadContext(db, submission.formId);

  progress.stage = 'interpret';
  const result = interpretSubmission(payload, context);

  progress.stage = 'store';
  const leadId = leadIdFor(submission.id);
  const { lead } = result;
  const statements: D1PreparedStatement[] = [
    db
      .prepare(INSERT_LEAD_SQL)
      .bind(
        leadId,
        lead.name,
        lead.phoneRaw,
        lead.phoneE164,
        lead.email,
        lead.destinationRaw,
        lead.destinationId,
        lead.startDate,
        lead.endDate,
        lead.partySize,
        lead.budgetRaw,
        lead.channel,
        submission.submittedAt,
        JSON.stringify(result.answers),
        JSON.stringify(result.missingFields),
        submission.submittedAt,
        nowIso,
      ),
    db
      .prepare(INSERT_CREATED_EVENT_SQL)
      .bind(crypto.randomUUID(), leadId, JSON.stringify({ submissionId: submission.id }), nowIso),
  ];

  const formId = submission.formId;
  if (formId) {
    for (const group of chunk(result.questions, QUESTIONS_PER_STATEMENT)) {
      statements.push(
        db
          .prepare(
            `INSERT INTO form_questions (form_id, question_key, label, type, first_seen_at, last_seen_at)
             VALUES ${placeholders(group.length, 6)} ${UPSERT_QUESTIONS_TAIL}`,
          )
          .bind(...group.flatMap((q) => [formId, q.key, q.label, q.type, nowIso, nowIso])),
      );
    }
  }

  for (const group of chunk(result.alerts, ALERTS_PER_STATEMENT)) {
    statements.push(
      db
        .prepare(
          // Un solo aviso abierto por problema (índice único parcial).
          `INSERT INTO system_alerts (id, dedupe_key, message, created_at)
           VALUES ${placeholders(group.length, 4)} ON CONFLICT DO NOTHING`,
        )
        .bind(...group.flatMap((a) => [crypto.randomUUID(), a.dedupeKey, a.message, nowIso])),
    );
  }

  statements.push(db.prepare(LINK_SUBMISSION_SQL).bind(leadId, submission.id));

  await db.batch(statements);

  logEvent('lead_created', {
    submissionId: submission.id,
    leadId,
    missingFields: result.missingFields.join(',') || null,
    alerts: result.alerts.length,
  });
  return { status: 'created', leadId };
}

interface SubmissionRow {
  id: string;
  form_id: string | null;
  submitted_at: string;
  payload: string;
  lead_id: string | null;
}

/** Lee el envío de D1 y crea su lead. Lo usan el cron y el reproceso de Campos. */
export async function processSubmission(
  db: D1Database,
  submissionId: string,
  now: Date = new Date(),
): Promise<ProcessResult> {
  const nowIso = now.toISOString();
  const progress: { stage: Stage } = { stage: 'read' };
  try {
    const row = await single(
      db
        .prepare('SELECT id, form_id, submitted_at, payload, lead_id FROM submissions WHERE id = ?')
        .bind(submissionId)
        .first<SubmissionRow>(),
    );
    if (!row) return { status: 'not_found' };
    if (row.lead_id) return { status: 'already_processed' };
    const payload: unknown = JSON.parse(row.payload);
    const submission = { id: row.id, formId: row.form_id, submittedAt: row.submitted_at };
    return await createLead(db, submission, payload, nowIso, progress);
  } catch (error) {
    return recordFailure(db, submissionId, progress.stage, error, nowIso);
  }
}

/**
 * Para el webhook: el envío que acaba de guardar, con el JSON que ya leyó del cuerpo. Es el mismo
 * texto que quedó en submissions.payload, así que no hace falta volver a leerlo de D1.
 */
export async function processNewSubmission(
  db: D1Database,
  submission: StoredSubmission,
  payload: unknown,
  now: Date = new Date(),
): Promise<ProcessResult> {
  const nowIso = now.toISOString();
  const progress: { stage: Stage } = { stage: 'read' };
  try {
    return await createLead(db, submission, payload, nowIso, progress);
  } catch (error) {
    return recordFailure(db, submission.id, progress.stage, error, nowIso);
  }
}

async function recordFailure(
  db: D1Database,
  submissionId: string,
  stage: Stage,
  error: unknown,
  nowIso: string,
): Promise<ProcessResult> {
  // Mensaje de D1 o nombre del error: nunca los parámetros de la consulta (CLAUDE.md).
  const message = `${stage}_failed: ${d1Message(error)}`.slice(0, MAX_ERROR_LENGTH);
  try {
    // Si otro proceso ya creó el lead, el choque de llave no es un error del envío.
    const current = await single(
      db
        .prepare('SELECT lead_id FROM submissions WHERE id = ?')
        .bind(submissionId)
        .first<{ lead_id: string | null }>(),
    );
    if (current?.lead_id) return { status: 'already_processed' };

    await db.batch([
      db
        .prepare('UPDATE submissions SET error = ? WHERE id = ? AND lead_id IS NULL')
        .bind(message, submissionId),
      db
        .prepare(
          `INSERT INTO system_alerts (id, dedupe_key, message, created_at)
           VALUES (?, 'processing_failed', ?, ?) ON CONFLICT DO NOTHING`,
        )
        .bind(
          crypto.randomUUID(),
          'Hay envíos de Tally sin procesar; revisa submissions.error.',
          nowIso,
        ),
    ]);
  } catch (secondary) {
    logEvent('lead_failure_not_recorded', { submissionId, error: d1Message(secondary) });
  }
  logEvent('lead_failed', { submissionId, error: message });
  return { status: 'failed', error: message };
}

/** Para el cron: los pendientes sin error primero, luego los que fallaron, por antigüedad. */
export async function processPendingSubmissions(
  db: D1Database,
  limit: number = PENDING_BATCH_SIZE,
): Promise<{ processed: number; created: number; failed: number }> {
  const { results: pending } = await db
    .prepare(
      `SELECT id FROM submissions WHERE lead_id IS NULL
        ORDER BY error IS NOT NULL, received_at ASC LIMIT ?`,
    )
    .bind(limit)
    .all<{ id: string }>();

  let created = 0;
  let failed = 0;
  for (const { id } of pending) {
    const result = await processSubmission(db, id);
    if (result.status === 'created') created++;
    if (result.status === 'failed') failed++;
  }
  logEvent('pending_submissions', { processed: pending.length, created, failed });
  return { processed: pending.length, created, failed };
}
