// /api/admin/*: pantalla «Campos» (tarea 9). Exige sesión (src/index.ts) y rol admin.
// Regla 2: las preguntas se identifican por formulario y llave, nunca por su texto.

import {
  isLeadField,
  REPROCESS_BATCH_SIZE,
  type AdminErrorCode,
  type AlertsResponse,
  type AssignFieldResponse,
  type FormQuestionsResponse,
  type FormQuestionView,
  type LeadField,
  type ReprocessResponse,
} from '@oht/shared';
import { Hono, type Context } from 'hono';
import { requireAdmin } from '../auth/admin';
import type { AppEnv } from '../auth/context';
import { createDb } from '../db/client';
import { logEvent } from '../log';
import { loadContext, processSubmission } from '../leads/process';
import { FIELD_COLUMN, refillLead } from '../leads/refill';

export const adminRoutes = new Hono<AppEnv>();

adminRoutes.use('*', requireAdmin);
adminRoutes.use('*', async (c, next) => {
  await next();
  c.header('cache-control', 'private, no-store');
});

function fail(c: Context, error: AdminErrorCode, status: 400 | 404 | 409) {
  return c.json({ error }, status);
}

/** Ids de Tally (formulario, pregunta, envío) y de avisos. */
const ID = /^[A-Za-z0-9_-]{1,200}$/;
const MAX_ALERTS = 100;

interface QuestionRow {
  form_id: string;
  question_key: string;
  label: string;
  type: string;
  field: string | null;
  first_seen_at: string;
  last_seen_at: string;
}

function questionView(row: QuestionRow): FormQuestionView {
  return {
    formId: row.form_id,
    key: row.question_key,
    label: row.label,
    type: row.type,
    field: isLeadField(row.field) ? row.field : null,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
  };
}

/** Envíos del formulario sin lead, o con lead que tiene vacío ese campo sin que alguien lo borrara. */
function pendingWhere(field: LeadField): string {
  return `s.source = 'tally' AND s.form_id = ?
          AND (s.lead_id IS NULL OR (l.${FIELD_COLUMN[field]} IS NULL AND NOT EXISTS (
                SELECT 1 FROM lead_events e, json_each(e.data, '$.fields') f
                 WHERE e.lead_id = l.id AND e.type = 'lead_edited' AND f.value = '${field}')))`;
}

async function countPending(db: D1Database, formId: string, field: LeadField): Promise<number> {
  const row = await db
    .prepare(
      `SELECT count(*) AS n FROM submissions s LEFT JOIN leads l ON l.id = s.lead_id
        WHERE ${pendingWhere(field)}`,
    )
    .bind(formId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

async function readBody(c: Context): Promise<Record<string, unknown> | null> {
  const body: unknown = await c.req.json().catch(() => null);
  return typeof body === 'object' && body !== null && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : null;
}

const optionalField = (value: unknown): value is LeadField | null =>
  value === null || isLeadField(value);

adminRoutes.get('/questions', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT form_id, question_key, label, type, field, first_seen_at, last_seen_at
       FROM form_questions ORDER BY last_seen_at DESC, form_id, question_key`,
  ).all<QuestionRow>();
  return c.json<FormQuestionsResponse>({ questions: results.map(questionView) });
});

adminRoutes.put('/questions/:formId/:key', async (c) => {
  const formId = c.req.param('formId');
  const key = c.req.param('key');
  if (!ID.test(formId) || !ID.test(key)) return fail(c, 'not_found', 404);
  const body = await readBody(c);
  if (!body || !optionalField(body['field']) || !optionalField(body['previous'])) {
    return fail(c, 'invalid_request', 400);
  }
  const field = body['field'];
  const previous = body['previous'];

  const exists = await c.env.DB.prepare(
    'SELECT 1 AS found FROM form_questions WHERE form_id = ? AND question_key = ?',
  )
    .bind(formId, key)
    .first();
  if (!exists) return fail(c, 'not_found', 404);

  // Edición simultánea: solo cambia si sigue teniendo el campo que vio la pantalla.
  // En el mismo batch se cierra el aviso de «campo sin pregunta», si la asignación quedó.
  const [update] = await c.env.DB.batch([
    c.env.DB.prepare(
      'UPDATE form_questions SET field = ? WHERE form_id = ? AND question_key = ? AND field IS ?',
    ).bind(field, formId, key, previous),
    c.env.DB.prepare(
      `UPDATE system_alerts SET resolved_at = ?
        WHERE dedupe_key = ? AND resolved_at IS NULL
          AND EXISTS (SELECT 1 FROM form_questions
                       WHERE form_id = ? AND question_key = ? AND field IS ? AND field IS NOT NULL)`,
    ).bind(new Date().toISOString(), `unmapped_field:${formId}:${field ?? ''}`, formId, key, field),
  ]);
  if ((update?.meta.changes ?? 0) === 0) return fail(c, 'conflict', 409);

  const row = await c.env.DB.prepare(
    `SELECT form_id, question_key, label, type, field, first_seen_at, last_seen_at
       FROM form_questions WHERE form_id = ? AND question_key = ?`,
  )
    .bind(formId, key)
    .first<QuestionRow>();
  if (!row) return fail(c, 'not_found', 404);

  const pending = field ? await countPending(c.env.DB, formId, field) : 0;
  logEvent('admin_question_assigned', {
    userId: c.get('user').id,
    formId,
    questionKey: key,
    field,
    previous,
    pending,
  });
  return c.json<AssignFieldResponse>({ question: questionView(row), pending });
});

interface PendingRow {
  id: string;
  lead_id: string | null;
  payload: string;
}

adminRoutes.post('/reprocess', async (c) => {
  const body = await readBody(c);
  const formId = body?.['formId'];
  const field = body?.['field'];
  const cursor = body?.['cursor'] ?? null;
  if (
    typeof formId !== 'string' ||
    !ID.test(formId) ||
    !isLeadField(field) ||
    (cursor !== null && (typeof cursor !== 'string' || !ID.test(cursor)))
  ) {
    return fail(c, 'invalid_request', 400);
  }

  const { results } = await c.env.DB.prepare(
    `SELECT s.id, s.lead_id, s.payload FROM submissions s LEFT JOIN leads l ON l.id = s.lead_id
      WHERE ${pendingWhere(field)} AND s.id > ?
      ORDER BY s.id LIMIT ${String(REPROCESS_BATCH_SIZE)}`,
  )
    .bind(formId, cursor ?? '')
    .all<PendingRow>();

  const db = createDb(c.env.DB);
  const context = await loadContext(c.env.DB, formId);
  const now = new Date();
  const result: ReprocessResponse = {
    processed: results.length,
    filled: 0,
    created: 0,
    failed: 0,
    nextCursor: results.length === REPROCESS_BATCH_SIZE ? (results.at(-1)?.id ?? null) : null,
  };
  for (const row of results) {
    if (row.lead_id === null) {
      const outcome = await processSubmission(c.env.DB, row.id, now);
      if (outcome.status === 'created') result.created++;
      if (outcome.status === 'failed') result.failed++;
      continue;
    }
    let payload: unknown;
    try {
      payload = JSON.parse(row.payload);
    } catch {
      result.failed++;
      continue;
    }
    const outcome = await refillLead(db, row.lead_id, row.id, payload, context, now);
    if (outcome === 'filled') result.filled++;
  }

  logEvent('reprocess_batch', { formId, field, ...result });
  return c.json<ReprocessResponse>(result);
});

adminRoutes.get('/alerts', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT id, message, created_at FROM system_alerts WHERE resolved_at IS NULL
      ORDER BY created_at DESC, id LIMIT ${String(MAX_ALERTS)}`,
  ).all<{ id: string; message: string; created_at: string }>();
  return c.json<AlertsResponse>({
    alerts: results.map((r) => ({ id: r.id, message: r.message, createdAt: r.created_at })),
  });
});

adminRoutes.post('/alerts/:id/resolve', async (c) => {
  const id = c.req.param('id');
  if (!ID.test(id)) return fail(c, 'not_found', 404);
  const result = await c.env.DB.prepare(
    'UPDATE system_alerts SET resolved_at = ? WHERE id = ? AND resolved_at IS NULL',
  )
    .bind(new Date().toISOString(), id)
    .run();
  if (result.meta.changes === 0) return fail(c, 'not_found', 404);
  logEvent('admin_alert_resolved', { userId: c.get('user').id, alertId: id });
  return c.body(null, 204);
});
