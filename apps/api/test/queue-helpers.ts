// La cola de envíos en las pruebas (fase 2, tarea 3a). vitest.config.ts manda el binding real a
// una cola sin consumidor; aquí se reemplaza por una que guarda lo enviado y se entrega a mano.

import {
  createExecutionContext,
  createMessageBatch,
  createScheduledController,
  getQueueResult,
  waitOnExecutionContext,
} from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import worker from '../src/index';

export interface RecordingQueue {
  queue: Queue;
  /** Cuerpos de los mensajes enviados, en orden. */
  sent: unknown[];
}

/** Una cola que guarda lo que se le manda. Con `fail`, send y sendBatch lanzan como la real. */
export function recordingQueue(options: { fail?: boolean } = {}): RecordingQueue {
  const sent: unknown[] = [];
  const check = () => {
    if (options.fail) throw new Error('Queue send failed: cola simulada caída');
  };
  const queue: Queue = {
    send(body: unknown) {
      check();
      sent.push(body);
      return Promise.resolve({ metadata: { metrics: { backlogCount: 0, backlogBytes: 0 } } });
    },
    sendBatch(messages: Iterable<MessageSendRequest>) {
      check();
      for (const message of messages) sent.push(message.body);
      return Promise.resolve({ metadata: { metrics: { backlogCount: 0, backlogBytes: 0 } } });
    },
    metrics() {
      return Promise.resolve({ backlogCount: 0, backlogBytes: 0 });
    },
  };
  return { queue, sent };
}

let nextMessage = 0;

/** Entrega cada cuerpo al consumidor del Worker, uno por invocación como en wrangler.jsonc. */
export async function deliver(bodies: readonly unknown[], attempts = 1) {
  const results = [];
  for (const body of bodies) {
    const id = `mensaje-${String(nextMessage++)}`;
    const batch = createMessageBatch('oh-happy-trip-submissions', [
      { id, timestamp: new Date(), body, attempts },
    ]);
    const ctx = createExecutionContext();
    await worker.queue(batch, env);
    results.push({ id, ...(await getQueueResult(batch, ctx)) });
  }
  return results;
}

/** Corre el cron con la cola dada. `scheduledTime` decide qué envíos ya cuentan como viejos. */
export async function runCron(queue: Queue, scheduledTime: number = Date.now()) {
  const ctx = createExecutionContext();
  worker.scheduled(
    createScheduledController({ cron: '*/10 * * * *', scheduledTime }),
    { ...env, SUBMISSIONS_QUEUE: queue },
    ctx,
  );
  await waitOnExecutionContext(ctx);
}
