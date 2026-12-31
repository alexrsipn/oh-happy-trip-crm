// Convierte un envío guardado en lead. Lead, evento, preguntas vistas, avisos y el enlace en
// submissions se escriben en un solo db.batch(): todo o nada (CLAUDE.md).
// Si algo falla, el envío conserva su error y el cron lo vuelve a intentar (regla 1).

import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '../db/client';
import {
  destinations,
  formQuestions,
  leadEvents,
  leads,
  submissions,
  systemAlerts,
} from '../db/schema';
import type { LeadField } from '../db/schema';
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

/** El id del lead sale del envío: dos procesos simultáneos no pueden crear dos leads. */
export const leadIdFor = (submissionId: string) => `tally_${submissionId}`;

function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

/** Asignaciones vigentes del formulario y catálogo de destinos. */
export async function loadContext(db: Db, formId: string | null): Promise<InterpretContext> {
  const assigned = formId
    ? await db
        .select({ key: formQuestions.questionKey, field: formQuestions.field })
        .from(formQuestions)
        .where(and(eq(formQuestions.formId, formId), isNotNull(formQuestions.field)))
    : [];
  const catalog = await db
    .select({ id: destinations.id, formText: destinations.formText })
    .from(destinations);
  return {
    formId,
    questionFields: new Map(
      assigned.flatMap((q): [string, LeadField][] => (q.field ? [[q.key, q.field]] : [])),
    ),
    destinations: catalog,
  };
}

export async function processSubmission(
  db: Db,
  submissionId: string,
  now: Date = new Date(),
): Promise<ProcessResult> {
  const nowIso = now.toISOString();
  let stage = 'read';
  try {
    const [submission] = await db
      .select({
        id: submissions.id,
        formId: submissions.formId,
        submittedAt: submissions.submittedAt,
        payload: submissions.payload,
        leadId: submissions.leadId,
      })
      .from(submissions)
      .where(eq(submissions.id, submissionId));
    if (!submission) return { status: 'not_found' };
    if (submission.leadId) return { status: 'already_processed' };

    const context = await loadContext(db, submission.formId);

    stage = 'interpret';
    const result = interpretSubmission(submission.payload, context);

    stage = 'store';
    const leadId = leadIdFor(submission.id);
    const statements: BatchItem<'sqlite'>[] = [
      db.insert(leads).values({
        id: leadId,
        origin: 'form',
        ...result.lead,
        status: 'nuevo',
        statusChangedAt: submission.submittedAt,
        answers: result.answers,
        missingFields: result.missingFields,
        createdAt: submission.submittedAt,
        updatedAt: nowIso,
        // Llega de Tally: queda sin abrir para cada persona hasta que lo abra (fase 2, tarea 1).
        trackUnread: true,
      }),
      db.insert(leadEvents).values({
        id: crypto.randomUUID(),
        leadId,
        type: 'created',
        toStatus: 'nuevo',
        data: { submissionId: submission.id },
        createdAt: nowIso,
      }),
    ];

    const formId = submission.formId;
    if (formId) {
      for (const group of chunk(result.questions, QUESTIONS_PER_STATEMENT)) {
        statements.push(
          db
            .insert(formQuestions)
            .values(
              group.map((q) => ({
                formId,
                questionKey: q.key,
                label: q.label,
                type: q.type,
                firstSeenAt: nowIso,
                lastSeenAt: nowIso,
              })),
            )
            // Conserva el campo asignado; actualiza texto, tipo y última vez vista.
            .onConflictDoUpdate({
              target: [formQuestions.formId, formQuestions.questionKey],
              set: {
                label: sql`excluded.label`,
                type: sql`excluded.type`,
                lastSeenAt: sql`excluded.last_seen_at`,
              },
            }),
        );
      }
    }

    for (const group of chunk(result.alerts, ALERTS_PER_STATEMENT)) {
      statements.push(
        db
          .insert(systemAlerts)
          .values(
            group.map((a) => ({
              id: crypto.randomUUID(),
              dedupeKey: a.dedupeKey,
              message: a.message,
              createdAt: nowIso,
            })),
          )
          // Un solo aviso abierto por problema (índice único parcial).
          .onConflictDoNothing(),
      );
    }

    statements.push(
      db
        .update(submissions)
        .set({ leadId, error: null })
        .where(and(eq(submissions.id, submission.id), isNull(submissions.leadId))),
    );

    const [first, ...rest] = statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]];
    await db.batch([first, ...rest]);

    logEvent('lead_created', {
      submissionId: submission.id,
      leadId,
      missingFields: result.missingFields.join(',') || null,
      alerts: result.alerts.length,
    });
    return { status: 'created', leadId };
  } catch (error) {
    return recordFailure(db, submissionId, stage, error, nowIso);
  }
}

async function recordFailure(
  db: Db,
  submissionId: string,
  stage: string,
  error: unknown,
  nowIso: string,
): Promise<ProcessResult> {
  // Mensaje de D1 o nombre del error: nunca los parámetros de la consulta (CLAUDE.md).
  const message = `${stage}_failed: ${d1Message(error)}`.slice(0, MAX_ERROR_LENGTH);
  try {
    // Si otro proceso ya creó el lead, el choque de llave no es un error del envío.
    const [current] = await db
      .select({ leadId: submissions.leadId })
      .from(submissions)
      .where(eq(submissions.id, submissionId));
    if (current?.leadId) return { status: 'already_processed' };

    await db.batch([
      db
        .update(submissions)
        .set({ error: message })
        .where(and(eq(submissions.id, submissionId), isNull(submissions.leadId))),
      db
        .insert(systemAlerts)
        .values({
          id: crypto.randomUUID(),
          dedupeKey: 'processing_failed',
          message: 'Hay envíos de Tally sin procesar; revisa submissions.error.',
          createdAt: nowIso,
        })
        .onConflictDoNothing(),
    ]);
  } catch (secondary) {
    logEvent('lead_failure_not_recorded', { submissionId, error: d1Message(secondary) });
  }
  logEvent('lead_failed', { submissionId, error: message });
  return { status: 'failed', error: message };
}

/** Para el cron: los pendientes sin error primero, luego los que fallaron, por antigüedad. */
export async function processPendingSubmissions(
  db: Db,
  limit: number = PENDING_BATCH_SIZE,
): Promise<{ processed: number; created: number; failed: number }> {
  const pending = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(isNull(submissions.leadId))
    .orderBy(sql`${submissions.error} IS NOT NULL`, asc(submissions.receivedAt))
    .limit(limit);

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
