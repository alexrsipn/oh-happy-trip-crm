// Aceptación de la tarea 4: firma inválida da 401 sin guardar; el mismo envío tres veces
// deja una sola fila. El fixture es un envío con datos inventados.

import { env, exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fixture from '../../../../fixtures/tally-ejemplo.json';
import { app } from '../../src/index';
import { MAX_TALLY_BODY_BYTES } from '../../src/webhooks/tally';
import { recordingQueue } from '../queue-helpers';

const URL_WEBHOOK = 'http://localhost/api/webhooks/tally';
const encoder = new TextEncoder();
const body = JSON.stringify(fixture);
const submissionId = fixture.data.submissionId;

async function sign(text: string, secret: string = env.TALLY_SIGNING_SECRET): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(text)));
  return btoa(String.fromCharCode(...mac));
}

function post(text: string, signature?: string): Promise<Response> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (signature !== undefined) headers['tally-signature'] = signature;
  return exports.default.fetch(URL_WEBHOOK, { method: 'POST', headers, body: text });
}

async function countSubmissions(): Promise<number> {
  const row = await env.DB.prepare('SELECT count(*) AS n FROM submissions').first<{ n: number }>();
  return row?.n ?? 0;
}

let logs: string[] = [];

beforeEach(async () => {
  await env.DB.batch(
    ['submissions', 'lead_events', 'leads', 'form_questions', 'system_alerts'].map((table) =>
      env.DB.prepare(`DELETE FROM ${table}`),
    ),
  );
  logs = [];
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    logs.push(args.map(String).join(' '));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('POST /api/webhooks/tally', () => {
  it('guarda un envío con firma válida, con el cuerpo crudo intacto', async () => {
    const res = await post(body, await sign(body));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'stored' });

    const row = await env.DB.prepare('SELECT * FROM submissions WHERE id = ?')
      .bind(submissionId)
      .first();
    expect(row).toMatchObject({
      id: submissionId,
      source: 'tally',
      form_id: fixture.data.formId,
      submitted_at: fixture.data.createdAt,
      payload: body,
      // Lo interpreta el consumidor de la cola, en otra invocación (tarea 3a).
      lead_id: null,
      error: null,
    });
    expect(row?.['received_at']).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it('el mismo envío tres veces deja una sola fila', async () => {
    const signature = await sign(body);
    const statuses: unknown[] = [];
    for (let i = 0; i < 3; i++) {
      const res = await post(body, signature);
      expect(res.status).toBe(200);
      statuses.push(await res.json());
    }

    expect(statuses).toEqual([
      { status: 'stored' },
      { status: 'duplicate' },
      { status: 'duplicate' },
    ]);
    expect(await countSubmissions()).toBe(1);
  });

  it('firma inválida da 401 y no guarda nada', async () => {
    const res = await post(body, await sign(body, 'otro-secreto'));

    expect(res.status).toBe(401);
    expect(await countSubmissions()).toBe(0);
  });

  it('sin encabezado de firma da 401 y no guarda nada', async () => {
    const res = await post(body);

    expect(res.status).toBe(401);
    expect(await countSubmissions()).toBe(0);
  });

  it('una firma que no es base64 da 401', async () => {
    const res = await post(body, 'esto no es una firma');

    expect(res.status).toBe(401);
    expect(await countSubmissions()).toBe(0);
  });

  it('un cuerpo alterado después de firmar da 401', async () => {
    const signature = await sign(body);
    const altered = body.replace(submissionId, `${submissionId}-x`);

    const res = await post(altered, signature);

    expect(res.status).toBe(401);
    expect(await countSubmissions()).toBe(0);
  });

  it('el mismo JSON con otro formato que el firmado da 401', async () => {
    const pretty = JSON.stringify(fixture, null, 2);

    const res = await post(pretty, await sign(body));

    expect(res.status).toBe(401);
    expect(await countSubmissions()).toBe(0);
  });

  it('guarda el cuerpo tal como llegó, aunque no sea JSON compacto', async () => {
    const pretty = JSON.stringify(fixture, null, 2);

    const res = await post(pretty, await sign(pretty));

    expect(res.status).toBe(200);
    const row = await env.DB.prepare('SELECT payload FROM submissions WHERE id = ?')
      .bind(submissionId)
      .first<{ payload: string }>();
    expect(row?.payload).toBe(pretty);
  });

  it('sin secreto configurado da 500 y no guarda nada', async () => {
    const res = await app.request(
      URL_WEBHOOK,
      { method: 'POST', headers: { 'tally-signature': await sign(body) }, body },
      { ...env, TALLY_SIGNING_SECRET: '' },
    );

    expect(res.status).toBe(500);
    expect(await countSubmissions()).toBe(0);
  });

  it('un cuerpo de más de 512 KiB da 413 y no guarda nada', async () => {
    const big = JSON.stringify({ ...fixture, relleno: 'x'.repeat(MAX_TALLY_BODY_BYTES) });

    const res = await post(big, await sign(big));

    expect(res.status).toBe(413);
    expect(await countSubmissions()).toBe(0);
  });

  it('también corta un cuerpo grande sin Content-Length', async () => {
    const chunk = encoder.encode('x'.repeat(64 * 1024));
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent > MAX_TALLY_BODY_BYTES) {
          controller.close();
          return;
        }
        sent += chunk.length;
        controller.enqueue(chunk);
      },
    });

    const res = await exports.default.fetch(URL_WEBHOOK, {
      method: 'POST',
      headers: { 'tally-signature': await sign(body) },
      body: stream,
    });

    expect(res.status).toBe(413);
    expect(await countSubmissions()).toBe(0);
  });

  it('JSON firmado sin submissionId da 422 y no guarda nada', async () => {
    const incomplete = JSON.stringify({ ...fixture, data: { ...fixture.data, submissionId: '' } });

    const res = await post(incomplete, await sign(incomplete));

    expect(res.status).toBe(422);
    expect(await countSubmissions()).toBe(0);
  });

  it('otro tipo de evento responde 200 sin guardar', async () => {
    const other = JSON.stringify({ ...fixture, eventType: 'FORM_DELETED' });

    const res = await post(other, await sign(other));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ignored' });
    expect(await countSubmissions()).toBe(0);
  });

  it('si D1 falla responde 500 para que Tally reintente', async () => {
    const brokenDb = {
      prepare: () => {
        throw new Error('D1_ERROR: falla simulada');
      },
    } as unknown as D1Database;

    const res = await app.request(
      URL_WEBHOOK,
      { method: 'POST', headers: { 'tally-signature': await sign(body) }, body },
      { ...env, DB: brokenDb },
    );

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'storage_failed' });
  });

  describe('cola de envíos (tarea 3a)', () => {
    async function postWith(queue: Queue, text: string = body) {
      return app.request(
        URL_WEBHOOK,
        { method: 'POST', headers: { 'tally-signature': await sign(text) }, body: text },
        { ...env, SUBMISSIONS_QUEUE: queue },
      );
    }

    it('guarda, encola solo el id y responde sin interpretar', async () => {
      const { queue, sent } = recordingQueue();

      const res = await postWith(queue);

      expect(await res.json()).toEqual({ status: 'stored' });
      expect(sent).toEqual([{ submissionId }]);
      expect(await env.DB.prepare('SELECT count(*) AS n FROM leads').first('n')).toBe(0);
    });

    it('un duplicado no se vuelve a encolar', async () => {
      const { queue, sent } = recordingQueue();

      await postWith(queue);
      const res = await postWith(queue);

      expect(await res.json()).toEqual({ status: 'duplicate' });
      expect(sent).toHaveLength(1);
    });

    it('si no se puede encolar, responde 200 y el envío queda pendiente para el cron', async () => {
      const { queue } = recordingQueue({ fail: true });

      const res = await postWith(queue);

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: 'stored' });
      const row = await env.DB.prepare('SELECT lead_id FROM submissions WHERE id = ?')
        .bind(submissionId)
        .first();
      expect(row).toEqual({ lead_id: null });
      expect(logs).toContainEqual(
        JSON.stringify({
          event: 'queue_send_failed',
          submissionIds: submissionId,
          error: 'Error',
        }),
      );
    });

    it('con el binding real, encolar no falla', async () => {
      const res = await post(body, await sign(body));

      expect(await res.json()).toEqual({ status: 'stored' });
      expect(logs.some((line) => line.includes('queue_send_failed'))).toBe(false);
    });
  });

  it('GET al webhook responde JSON, no la página de Angular; sin sesión, 401', async () => {
    const res = await exports.default.fetch(URL_WEBHOOK);

    // Solo POST es público; cualquier otro método exige sesión (regla 3).
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'unauthorized' });
  });

  it('los logs solo llevan ids: ninguna respuesta del formulario', async () => {
    await post(body, await sign(body));
    await post(body, await sign(body, 'otro-secreto'));

    const answers = fixture.data.fields
      .flatMap((field) => [field.value, ...(field.options ?? []).map((o) => o.text)])
      .filter((value): value is string => typeof value === 'string' && value.length > 3);

    expect(logs.length).toBeGreaterThan(0);
    for (const line of logs) {
      for (const answer of answers) expect(line).not.toContain(answer);
      expect(line).not.toContain(env.TALLY_SIGNING_SECRET);
    }
  });
});
