// POST /api/webhooks/tally. Público por la regla 3: lo protege la firma, no una sesión.
//
// Regla 1: primero se guarda el envío original; la interpretación llega después (tarea 5).
// - 401 si la firma no es válida, sin guardar nada.
// - 200 si se guardó o si el id ya existía (Tally reintenta y no debe duplicar).
// - 500 si falta el secreto o D1 falla, para que Tally reintente más tarde.

import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { createDb } from '../db/client';
import { submissions } from '../db/schema';
import { d1Message, logEvent } from '../log';
import { verifyTallySignature } from './signature';
import { parseTallyEnvelope, peekEventId } from './tally-envelope';

/** Un envío normal pesa unos KB; D1 admite hasta 2 MB por fila. */
export const MAX_TALLY_BODY_BYTES = 512 * 1024;

const EVENT = 'tally_webhook';

export const tallyWebhook = new Hono<{ Bindings: Env }>();

tallyWebhook.post(
  '/',
  bodyLimit({
    maxSize: MAX_TALLY_BODY_BYTES,
    onError: (c) => {
      logEvent(EVENT, { result: 'too_large', contentLength: c.req.header('content-length') });
      return c.json({ error: 'payload_too_large' }, 413);
    },
  }),
  async (c) => {
    const secret = (c.env as Partial<Env>).TALLY_SIGNING_SECRET;
    if (!secret) {
      logEvent(EVENT, { result: 'secret_missing' });
      return c.json({ error: 'not_configured' }, 500);
    }

    const body = new Uint8Array(await c.req.arrayBuffer());
    const signature = await verifyTallySignature(body, c.req.header('tally-signature'), secret);
    if (!signature.valid) {
      logEvent(EVENT, { result: 'invalid_signature', reason: signature.reason });
      return c.json({ error: 'invalid_signature' }, 401);
    }

    const text = new TextDecoder().decode(body);
    const envelope = parseTallyEnvelope(text);
    if (!envelope) {
      logEvent(EVENT, { result: 'invalid_payload', eventId: peekEventId(text) });
      return c.json({ error: 'invalid_payload' }, 422);
    }
    const ids = {
      submissionId: envelope.submissionId,
      formId: envelope.formId,
      eventId: envelope.eventId,
      signatureMode: signature.mode,
    };

    if (envelope.eventType !== 'FORM_RESPONSE') {
      logEvent(EVENT, { result: 'ignored', eventType: envelope.eventType, ...ids });
      return c.json({ status: 'ignored' });
    }

    try {
      const inserted = await createDb(c.env.DB)
        .insert(submissions)
        .values({
          id: envelope.submissionId,
          source: 'tally',
          formId: envelope.formId,
          submittedAt: envelope.createdAt,
          receivedAt: new Date().toISOString(),
          // El cuerpo crudo, tal como llegó; con un valor normal Drizzle lo volvería a serializar.
          payload: sql`${text}`,
        })
        .onConflictDoNothing({ target: submissions.id })
        .returning({ id: submissions.id });

      const status = inserted.length > 0 ? 'stored' : 'duplicate';
      logEvent(EVENT, { result: status, ...ids });
      return c.json({ status });
    } catch (error) {
      logEvent(EVENT, { result: 'db_error', error: d1Message(error), ...ids });
      return c.json({ error: 'storage_failed' }, 500);
    }
  },
);
