// Cola de envíos (fase 2, tarea 3a). En el plan gratuito cada invocación tiene 10 ms de CPU: el
// webhook guarda el envío y lo encola, y el consumidor lo interpreta en otra invocación.
// La cola entrega al menos una vez y sin orden garantizado. Procesar un envío dos veces no cambia
// nada: el id del lead sale del envío (leadIdFor) y el enlace exige `lead_id IS NULL`.
// Los mensajes solo llevan ids (regla 5); el cuerpo se lee de submissions.
//
// Hay dos tipos de mensaje en la misma cola. `{ submissionId }` crea el lead. Si el lead tiene
// avisos de cliente nuevo por mandar (fase 2, tarea 3), el consumidor encola `{ noticeLeadId }`
// y esos avisos salen en otra invocación: en staging, crear el lead y cifrar el aviso en la misma
// pasaban de 10 ms. Mandar un aviso dos veces no pasa: solo salen los que siguen `pending`.

import { d1Message, logEvent } from '../log';
import { sendLeadNotices, type PushEnv } from '../push/send';
import { processSubmission } from './process';

export interface SubmissionMessage {
  submissionId: string;
}

export interface NoticeMessage {
  noticeLeadId: string;
}

/** Cuántos pendientes encola cada corrida del cron. Encolar es barato; procesar va aparte. */
export const PENDING_BATCH_SIZE = 20;

/** El cron no toca los envíos más recientes: lo normal es que todavía vayan en la cola. */
export const PENDING_MIN_AGE_MS = 2 * 60 * 1000;

const messageFor = (submissionId: string): SubmissionMessage => ({ submissionId });

/**
 * Encola un envío que ya quedó guardado. Si la cola falla lo registra y devuelve false: el envío
 * sigue en submissions sin lead, y el cron lo vuelve a encolar (regla 1).
 */
export async function enqueueSubmission(queue: Queue, submissionId: string): Promise<boolean> {
  try {
    await queue.send(messageFor(submissionId));
    return true;
  } catch (error) {
    logEvent('queue_send_failed', { submissionIds: submissionId, error: d1Message(error) });
    return false;
  }
}

type Message = { kind: 'submission'; submissionId: string } | { kind: 'notice'; leadId: string };

function readMessage(body: unknown): Message | null {
  if (typeof body !== 'object' || body === null) return null;
  const fields = body as Record<string, unknown>;
  const submissionId = fields['submissionId'];
  if (typeof submissionId === 'string' && submissionId.length > 0)
    return { kind: 'submission', submissionId };
  const leadId = fields['noticeLeadId'];
  if (typeof leadId === 'string' && leadId.length > 0) return { kind: 'notice', leadId };
  return null;
}

/**
 * Encola los avisos del lead que se acaba de crear. Si la cola falla, quedan pendientes en
 * push_deliveries y el cron los manda (retryNotices), en 10 minutos o menos.
 */
async function enqueueNotices(queue: Queue, leadId: string): Promise<void> {
  const body: NoticeMessage = { noticeLeadId: leadId };
  try {
    await queue.send(body);
  } catch (error) {
    logEvent('queue_send_failed', { leadId, error: d1Message(error) });
  }
}

export type QueueEnv = PushEnv & Pick<Env, 'SUBMISSIONS_QUEUE'>;

/**
 * Consumidor de la cola: un mensaje por invocación (`max_batch_size: 1` en wrangler.jsonc).
 * processSubmission no lanza: si el envío falla, su error queda en submissions.error y el cron lo
 * reintenta, así que el mensaje se confirma. Si Cloudflare corta la invocación, el mensaje queda
 * sin confirmar y la cola lo entrega otra vez.
 * sendLeadNotices tampoco lanza: un aviso que no sale queda pendiente para el cron, y el mensaje
 * se confirma igual.
 */
export async function consumeSubmissions(
  batch: MessageBatch,
  env: QueueEnv,
  now: Date = new Date(),
): Promise<void> {
  for (const message of batch.messages) {
    const body = readMessage(message.body);
    // Cuánto esperó en la cola, desde que se encoló hasta el inicio de esta invocación.
    const waitedMs = now.getTime() - message.timestamp.getTime();
    if (!body) {
      logEvent('queue_message', { messageId: message.id, status: 'invalid' });
    } else if (body.kind === 'notice') {
      logEvent('queue_message', {
        leadId: body.leadId,
        status: 'notice',
        attempts: message.attempts,
        waitedMs,
      });
      await sendLeadNotices(env, body.leadId, now);
    } else {
      const result = await processSubmission(env.DB, body.submissionId);
      logEvent('queue_message', {
        submissionId: body.submissionId,
        status: result.status,
        attempts: message.attempts,
        waitedMs,
      });
      if (result.status === 'created' && result.notices > 0)
        await enqueueNotices(env.SUBMISSIONS_QUEUE, result.leadId);
    }
    message.ack();
  }
}

/**
 * Cron: vuelve a encolar los envíos sin lead con más de PENDING_MIN_AGE_MS, los sin error primero.
 * Si la cola falla, procesa uno directamente, para que una falla de la cola no detenga los leads
 * (uno solo, para no rebasar el CPU de la corrida).
 */
export async function enqueuePendingSubmissions(
  db: D1Database,
  queue: Queue,
  now: Date,
  limit: number = PENDING_BATCH_SIZE,
): Promise<{ found: number; queued: number; processedInline: number }> {
  const cutoff = new Date(now.getTime() - PENDING_MIN_AGE_MS).toISOString();
  const { results: pending } = await db
    .prepare(
      `SELECT id FROM submissions WHERE lead_id IS NULL AND received_at < ?
        ORDER BY error IS NOT NULL, received_at ASC LIMIT ?`,
    )
    .bind(cutoff, limit)
    .all<{ id: string }>();

  const summary = { found: pending.length, queued: 0, processedInline: 0 };
  const first = pending[0];
  if (first) {
    try {
      await queue.sendBatch(pending.map(({ id }) => ({ body: messageFor(id) })));
      summary.queued = pending.length;
    } catch (error) {
      logEvent('queue_send_failed', {
        submissionIds: pending.map(({ id }) => id).join(','),
        error: d1Message(error),
      });
      await processSubmission(db, first.id);
      summary.processedInline = 1;
    }
  }
  logEvent('pending_submissions', summary);
  return summary;
}
