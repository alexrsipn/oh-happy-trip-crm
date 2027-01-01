// Aceptación de la fase 2, tarea 3, del lado de la API: el cliente se guarda primero y se avisa
// después; un aviso por cliente y dispositivo; importar o completar datos no avisa; el aviso no
// lleva nombre ni teléfono; con el servicio de avisos caído el cliente se guarda; dar de baja un
// dispositivo (cerrar sesión, revoke, desactivar, sesión vencida) borra sus avisos.
// Todo con datos inventados y un servicio de avisos simulado.

import { env, exports } from 'cloudflare:workers';
import type { PushKeyResponse, UnreadCountResponse } from '@oht/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import seguimientoCsv from '../../../../fixtures/sheet-seguimiento-ejemplo.csv?raw';
import tallyCsv from '../../../../fixtures/sheet-tally-ejemplo.csv?raw';
import { deleteExpiredAuthRows } from '../../src/auth/cleanup';
import { readTable } from '../../src/import/csv';
import { buildImportSql, joinSheets } from '../../src/import/sheet';
import { leadIdFor } from '../../src/leads/process';
import { consumeSubmissions } from '../../src/leads/queue';
import {
  GIVE_UP_AFTER_MS,
  KEEP_FINISHED_MS,
  MAX_ATTEMPTS,
  PUSH_FAILED_ALERT,
  PUSH_TTL_SECONDS,
  retryNotices,
  sendLeadNotices,
} from '../../src/push/send';
import { importVapidKey } from '../../src/push/web-push';
import { revokeStatements } from '../../scripts/revoke-sql';
import { api } from '../auth/helpers';
import { FORM_ID, payload, seedAssignments, withId, type FixturePayload } from '../leads/helpers';
import { sessionFor } from '../mode/helpers';
import { deliver, recordingQueue, runCron } from '../queue-helpers';
import { device, noticeOf, pushService, sessionHash, type Device } from './helpers';
import { createMessageBatch } from 'cloudflare:test';

const MINUTE = 60 * 1000;

let logs: string[] = [];

beforeEach(async () => {
  await env.DB.batch([
    ...[
      'push_deliveries',
      'push_subscriptions',
      'lead_reads',
      'lead_events',
      'submissions',
      'leads',
      'form_questions',
      'system_alerts',
      'sessions',
      'users',
    ].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
    ...seedAssignments.map(([key, target]) =>
      env.DB.prepare(
        `INSERT INTO form_questions (form_id, question_key, label, type, field, first_seen_at, last_seen_at)
         VALUES (?, ?, 'asignada', 'INPUT_TEXT', ?, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
      ).bind(FORM_ID, key, target),
    ),
  ]);
  logs = [];
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    logs.push(args.map(String).join(' '));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ---------- Ayudas ----------

/** Activa los avisos de un dispositivo con la sesión dada, como lo hace la web. */
async function subscribe(cookie: string, target: Device): Promise<Response> {
  return api('/api/push/subscription', { method: 'PUT', body: target.request, cookie });
}

/** La dueña con un dispositivo suscrito. */
async function ownerWithDevice(id = 'u-owner') {
  const cookie = await sessionFor(id, 'owner');
  const target = await device();
  expect((await subscribe(cookie, target)).status).toBe(204);
  return { cookie, target };
}

async function store(p: FixturePayload): Promise<string> {
  await env.DB.prepare(
    `INSERT INTO submissions (id, source, form_id, submitted_at, received_at, payload)
     VALUES (?, 'tally', ?, ?, '2026-12-29T12:00:00.000Z', ?)`,
  )
    .bind(p.data.submissionId, p.data.formId, p.data.createdAt, JSON.stringify(p))
    .run();
  return p.data.submissionId;
}

/** Un envío de Tally que llega por la cola: guarda, interpreta y avisa. */
async function arrive(id = 'aviso-1'): Promise<string> {
  const submissionId = await store(withId(payload(), id));
  await deliver([{ submissionId }]);
  return leadIdFor(submissionId);
}

interface DeliveryRow {
  subscription_id: string;
  lead_id: string;
  status: string;
  attempts: number;
  last_status: number | null;
}

async function deliveries(): Promise<DeliveryRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT subscription_id, lead_id, status, attempts, last_status FROM push_deliveries
      ORDER BY lead_id, subscription_id`,
  ).all<DeliveryRow>();
  return results;
}

const count = async (table: string) =>
  (await env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>())?.n ?? 0;

async function openAlerts(): Promise<string[]> {
  const { results } = await env.DB.prepare(
    'SELECT dedupe_key FROM system_alerts WHERE resolved_at IS NULL ORDER BY dedupe_key',
  ).all<{ dedupe_key: string }>();
  return results.map((r) => r.dedupe_key);
}

/** Corre el cron `minutes` minutos después de ahora, con una cola que no falla. */
const cronAfter = (minutes: number) =>
  runCron(recordingQueue().queue, Date.now() + minutes * MINUTE);

// ---------- Cuándo se avisa ----------

describe('un cliente nuevo de Tally', () => {
  it('crea el lead y avisa a cada dispositivo de la dueña, una sola vez', async () => {
    const { target } = await ownerWithDevice();
    const other = await device('fcm.googleapis.com');
    const cookie2 = await sessionFor('u-owner', 'owner');
    expect((await subscribe(cookie2, other)).status).toBe(204);
    const service = pushService();

    const leadId = await arrive();

    expect(await count('leads')).toBe(1);
    expect(service.calls.map((c) => c.endpoint).sort()).toEqual(
      [target.endpoint, other.endpoint].sort(),
    );
    const rows = await deliveries();
    expect(rows).toHaveLength(2);
    expect(
      rows.every((r) => r.status === 'sent' && r.attempts === 1 && r.last_status === 201),
    ).toBe(true);
    expect(rows.every((r) => r.lead_id === leadId)).toBe(true);

    // Un mensaje repetido de la cola no crea ni manda otro aviso.
    await deliver([{ submissionId: 'aviso-1' }]);
    await cronAfter(5);
    expect(service.calls).toHaveLength(2);
    expect(await deliveries()).toHaveLength(2);
  });

  it('manda el aviso cifrado, con VAPID, TTL de un día y urgencia alta', async () => {
    const { target } = await ownerWithDevice();
    const service = pushService();
    await arrive();

    const [call] = service.calls;
    if (!call) throw new Error('sin aviso');
    expect(call.headers.get('content-encoding')).toBe('aes128gcm');
    expect(call.headers.get('ttl')).toBe(String(PUSH_TTL_SECONDS));
    expect(call.headers.get('urgency')).toBe('high');
    const { publicKey } = await importVapidKey(env.VAPID_PRIVATE_JWK);
    expect(call.headers.get('authorization')).toMatch(
      new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${publicKey}$`),
    );
    // Lo descifra el dispositivo, no cualquiera: con otras llaves falla.
    await expect(noticeOf(await device(), call)).rejects.toThrow();
    expect(await noticeOf(target, call)).toBeTruthy();
  });

  it('dice solo el destino del catálogo; nunca el nombre, el teléfono ni el texto libre', async () => {
    const { target } = await ownerWithDevice();
    const service = pushService();
    const leadId = await arrive();
    const lead = await env.DB.prepare(
      `SELECT l.name, l.phone_raw, l.email, l.destination_raw, d.form_text FROM leads l
         LEFT JOIN destinations d ON d.id = l.destination_id WHERE l.id = ?`,
    )
      .bind(leadId)
      .first<{
        name: string | null;
        phone_raw: string | null;
        email: string | null;
        form_text: string | null;
      }>();

    const [call] = service.calls;
    if (!call || !lead) throw new Error('sin aviso');
    const notice = await noticeOf(target, call);
    expect(lead.form_text).toBeTruthy();
    expect(notice).toEqual({
      web_push: 8030,
      notification: {
        title: `Cliente nuevo: ${String(lead.form_text)}`,
        lang: 'es-MX',
        dir: 'ltr',
        navigate: `http://localhost/clientes/${leadId}`,
        tag: leadId,
        data: {
          leadId,
          badge: 1,
          onActionClick: {
            default: { operation: 'focusLastFocusedOrOpen', url: `/clientes/${leadId}` },
          },
        },
      },
    });
    const text = JSON.stringify(notice);
    for (const personal of [lead.name, lead.phone_raw, lead.email])
      if (personal) expect(text).not.toContain(personal);
  });

  it('sin destino del catálogo dice solo «Cliente nuevo»', async () => {
    const { target } = await ownerWithDevice();
    const service = pushService();
    const p = withId(payload(), 'sin-catalogo');
    const destinationKey = seedAssignments.find(([, f]) => f === 'destination')?.[0];
    const question = p.data.fields.find((f) => f.key === destinationKey);
    if (!question) throw new Error('el ejemplo no trae destino');
    question.value = 'Destino que no está en el catálogo';
    delete question.options;
    await deliver([{ submissionId: await store(p) }]);

    const [call] = service.calls;
    if (!call) throw new Error('sin aviso');
    const notice = await noticeOf(target, call);
    expect(notice.notification.title).toBe('Cliente nuevo');
    expect(JSON.stringify(notice)).not.toContain('Destino que no está');
  });

  it('el número del aviso cuenta los clientes sin abrir de la dueña', async () => {
    const { cookie, target } = await ownerWithDevice();
    const service = pushService();
    const first = await arrive('aviso-1');
    expect((await api(`/api/leads/${first}/read`, { cookie })).status).toBe(204);
    await arrive('aviso-2');
    await arrive('aviso-3');

    const badges = [];
    for (const call of service.calls)
      badges.push((await noticeOf(target, call)).notification.data.badge);
    // El primero salió con 1; después se abrió, así que los siguientes cuentan 1 y 2.
    expect(badges).toEqual([1, 1, 2]);
  });

  it('admin, una persona desactivada o una sesión vencida no reciben avisos', async () => {
    await ownerWithDevice('u-owner');
    const { target: disabled } = await ownerWithDevice('u-otra-owner');
    await env.DB.prepare(
      "UPDATE users SET disabled_at = '2026-12-30T00:00:00.000Z' WHERE id = 'u-otra-owner'",
    ).run();
    const { target: expired } = await ownerWithDevice('u-owner-vencida');
    await env.DB.prepare(
      `UPDATE sessions SET expires_at = '2026-01-01T00:00:00.000Z'
        WHERE user_id = 'u-owner-vencida'`,
    ).run();
    // Admin no puede suscribirse por la API; se inserta directo para probar el filtro.
    const adminCookie = await sessionFor('u-admin', 'admin');
    await env.DB.prepare(
      `INSERT INTO push_subscriptions
         (id, session_hash, user_id, endpoint, p256dh, auth, app_origin, created_at, updated_at)
       VALUES ('sub-admin', ?, 'u-admin', 'https://web.push.apple.com/admin', 'x', 'y',
               'http://localhost', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z')`,
    )
      .bind(await sessionHash(adminCookie))
      .run();
    const service = pushService();

    await arrive();

    expect(service.calls).toHaveLength(1);
    const endpoints = service.calls.map((c) => c.endpoint);
    expect(endpoints).not.toContain(disabled.endpoint);
    expect(endpoints).not.toContain(expired.endpoint);
    expect(endpoints).not.toContain('https://web.push.apple.com/admin');
    expect(await deliveries()).toHaveLength(1);
  });

  it('sin dispositivos, el lead se crea igual y no hay avisos', async () => {
    const service = pushService();
    await arrive();
    expect(await count('leads')).toBe(1);
    expect(service.calls).toHaveLength(0);
    expect(await count('push_deliveries')).toBe(0);
  });
});

describe('el aviso sale en su propio mensaje de la cola', () => {
  it('crear el lead no manda el aviso: encola uno aparte, que lo manda', async () => {
    await ownerWithDevice();
    const service = pushService();
    const queue = recordingQueue();
    const submissionId = await store(withId(payload(), 'aparte'));
    const leadId = leadIdFor(submissionId);

    const [created] = await deliver([{ submissionId }], 1, { follow: false, queue });
    expect(created?.explicitAcks).toEqual([created?.id]);
    expect(await count('leads')).toBe(1);
    expect(service.calls).toHaveLength(0);
    expect(await deliveries()).toMatchObject([{ status: 'pending', attempts: 0 }]);
    // Solo ids en el mensaje (regla 5).
    expect(queue.sent).toEqual([{ noticeLeadId: leadId }]);

    const [notice] = await deliver(queue.sent);
    expect(notice?.explicitAcks).toEqual([notice?.id]);
    expect(service.calls).toHaveLength(1);
    expect(await deliveries()).toMatchObject([{ status: 'sent', attempts: 1 }]);
    expect(logs).toContainEqual(
      expect.stringContaining(`"event":"queue_message","leadId":"${leadId}","status":"notice"`),
    );
  });

  it('sin dispositivos no encola nada más', async () => {
    const queue = recordingQueue();
    const submissionId = await store(withId(payload(), 'sin-dispositivos'));
    await deliver([{ submissionId }], 1, { follow: false, queue });
    expect(await count('leads')).toBe(1);
    expect(queue.sent).toEqual([]);
  });

  it('si la cola falla al encolar el aviso, el lead queda y el cron manda el aviso', async () => {
    await ownerWithDevice();
    const service = pushService();
    const submissionId = await store(withId(payload(), 'cola-caida'));
    const [created] = await deliver([{ submissionId }], 1, {
      queue: recordingQueue({ fail: true }),
    });

    expect(created?.explicitAcks).toEqual([created?.id]);
    expect(await count('leads')).toBe(1);
    expect(service.calls).toHaveLength(0);
    expect(logs).toContainEqual(expect.stringContaining('"event":"queue_send_failed"'));
    expect(await deliveries()).toMatchObject([{ status: 'pending', attempts: 0 }]);

    await cronAfter(2);
    expect(service.calls).toHaveLength(1);
    expect(await deliveries()).toMatchObject([{ status: 'sent', attempts: 1 }]);
  });

  it('un mensaje de aviso repetido, o de un lead sin avisos, no manda nada', async () => {
    await ownerWithDevice();
    const service = pushService();
    const leadId = await arrive();
    expect(service.calls).toHaveLength(1);

    const results = await deliver([{ noticeLeadId: leadId }, { noticeLeadId: 'tally_no-existe' }]);
    expect(results.map((r) => r.explicitAcks)).toEqual(results.map((r) => [r.id]));
    expect(service.calls).toHaveLength(1);
  });
});

describe('importar o completar datos no avisa', () => {
  it('la importación de la hoja no crea avisos', async () => {
    await ownerWithDevice();
    const { results } = await env.DB.prepare('SELECT id, form_text FROM destinations').all<{
      id: string;
      form_text: string;
    }>();
    const { rows, errors } = joinSheets(
      readTable(tallyCsv),
      readTable(seguimientoCsv),
      results.map((d) => ({ id: d.id, formText: d.form_text })),
    );
    expect(errors).toEqual([]);
    await env.DB.batch(
      buildImportSql(rows, '2026-12-29T18:00:00.000Z').map((s) => env.DB.prepare(s)),
    );
    expect(await count('leads')).toBeGreaterThan(0);
    expect(await count('push_deliveries')).toBe(0);
  });

  it('completar datos desde Campos no avisa; un envío sin lead que Campos procesa sí, por el cron', async () => {
    await ownerWithDevice();
    const admin = await sessionFor('u-admin', 'admin');
    const service = pushService();
    await arrive('ya-tenia-lead');
    expect(service.calls).toHaveLength(1);
    // Otro envío que nunca se procesó (se quedó sin lead).
    await store(withId(payload(), 'sin-lead'));

    const res = await api('/api/admin/reprocess', {
      body: { formId: FORM_ID, field: 'phone', cursor: null },
      cookie: admin,
    });
    expect(res.status).toBe(200);
    // Campos creó el lead que faltaba: su aviso queda pendiente y la petición no lo manda.
    expect(service.calls).toHaveLength(1);
    expect((await deliveries()).map((d) => [d.lead_id, d.status])).toEqual([
      [leadIdFor('sin-lead'), 'pending'],
      [leadIdFor('ya-tenia-lead'), 'sent'],
    ]);

    await cronAfter(2);
    expect(service.calls).toHaveLength(2);
    expect((await deliveries()).every((d) => d.status === 'sent')).toBe(true);
  });
});

// ---------- Cuando el servicio de avisos falla ----------

describe('con el servicio de avisos caído', () => {
  it('el lead se guarda, el mensaje se confirma y el aviso queda pendiente', async () => {
    await ownerWithDevice();
    pushService(() => 503);
    const submissionId = await store(withId(payload(), 'caido'));
    const [result] = await deliver([{ submissionId }]);

    expect(result?.explicitAcks).toEqual([result?.id]);
    expect(result?.retryMessages).toEqual([]);
    expect(await count('leads')).toBe(1);
    expect(await deliveries()).toMatchObject([
      { status: 'pending', attempts: 1, last_status: 503 },
    ]);
  });

  it('si fetch lanza, también queda pendiente', async () => {
    await ownerWithDevice();
    pushService(() => new Error('sin red'));
    await arrive();
    expect(await count('leads')).toBe(1);
    expect(await deliveries()).toMatchObject([
      { status: 'pending', attempts: 1, last_status: null },
    ]);
  });

  it('el cron reintenta y, al quinto intento fallido, lo da por fallido y avisa en Campos', async () => {
    await ownerWithDevice();
    const service = pushService(() => 500);
    await arrive();

    // El cron no toca lo que el consumidor acaba de intentar.
    await cronAfter(0);
    expect(service.calls).toHaveLength(1);

    for (let run = 2; run <= MAX_ATTEMPTS; run++) await cronAfter(2);
    expect(service.calls).toHaveLength(MAX_ATTEMPTS);
    expect(await deliveries()).toMatchObject([{ status: 'failed', attempts: MAX_ATTEMPTS }]);
    expect(await openAlerts()).toEqual([PUSH_FAILED_ALERT]);

    await cronAfter(2);
    expect(service.calls).toHaveLength(MAX_ATTEMPTS);
  });

  it('cuando el servicio vuelve, el cron manda el pendiente', async () => {
    await ownerWithDevice();
    let status = 502;
    const service = pushService(() => status);
    await arrive();
    status = 201;
    await cronAfter(2);
    expect(service.calls).toHaveLength(2);
    expect(await deliveries()).toMatchObject([{ status: 'sent', attempts: 2, last_status: 201 }]);
    expect(await openAlerts()).toEqual([]);
  });

  it('con 410, el dispositivo se dio de baja: se borra su suscripción', async () => {
    await ownerWithDevice();
    pushService(() => 410);
    await arrive();
    expect(await count('push_subscriptions')).toBe(0);
    expect(await count('push_deliveries')).toBe(0);
    expect(await count('leads')).toBe(1);
  });

  it('con 403 (VAPID rechazado) falla de inmediato y avisa en Campos', async () => {
    await ownerWithDevice();
    const service = pushService(() => 403);
    await arrive();
    expect(await deliveries()).toMatchObject([{ status: 'failed', attempts: 1, last_status: 403 }]);
    expect(await openAlerts()).toEqual([PUSH_FAILED_ALERT]);
    await cronAfter(2);
    expect(service.calls).toHaveLength(1);
  });

  it('sin llaves VAPID no intenta: queda pendiente y se registra', async () => {
    await ownerWithDevice();
    const service = pushService();
    const submissionId = await store(withId(payload(), 'sin-llaves'));
    const batch = createMessageBatch('oh-happy-trip-submissions', [
      { id: 'm-1', timestamp: new Date(), body: { submissionId }, attempts: 1 },
    ]);
    const queue = recordingQueue();
    await consumeSubmissions(batch, {
      DB: env.DB,
      SUBMISSIONS_QUEUE: queue.queue,
      VAPID_PRIVATE_JWK: '',
      VAPID_SUBJECT: '',
    });
    expect(queue.sent).toEqual([{ noticeLeadId: leadIdFor(submissionId) }]);
    await consumeSubmissions(
      createMessageBatch('oh-happy-trip-submissions', [
        { id: 'm-2', timestamp: new Date(), body: queue.sent[0], attempts: 1 },
      ]),
      { DB: env.DB, SUBMISSIONS_QUEUE: queue.queue, VAPID_PRIVATE_JWK: '', VAPID_SUBJECT: '' },
    );

    expect(await count('leads')).toBe(1);
    expect(service.calls).toHaveLength(0);
    expect(await deliveries()).toMatchObject([{ status: 'pending', attempts: 0 }]);
    expect(logs).toContainEqual(expect.stringContaining('"event":"push_not_configured"'));
  });

  it('un aviso pendiente de más de un día se da por fallido; los terminados de 30 días se borran', async () => {
    await ownerWithDevice();
    pushService(() => 503);
    const leadId = await arrive();
    await sendLeadNotices(env, leadId);

    const service = pushService();
    await retryNotices(env, new Date(Date.now() + GIVE_UP_AFTER_MS + MINUTE));
    expect(service.calls).toHaveLength(0);
    expect(await deliveries()).toMatchObject([{ status: 'failed' }]);
    expect(await openAlerts()).toEqual([PUSH_FAILED_ALERT]);

    // Cuenta 30 días desde que se dio por fallido.
    await retryNotices(env, new Date(Date.now() + GIVE_UP_AFTER_MS + KEEP_FINISHED_MS));
    expect(await count('push_deliveries')).toBe(1);
    await retryNotices(
      env,
      new Date(Date.now() + GIVE_UP_AFTER_MS + KEEP_FINISHED_MS + 2 * MINUTE),
    );
    expect(await count('push_deliveries')).toBe(0);
  });

  it('los logs llevan ids y códigos, nunca el endpoint ni las llaves', async () => {
    const { target } = await ownerWithDevice();
    pushService(() => 500);
    await arrive();
    await cronAfter(2);
    const text = logs.join('\n');
    expect(text).toContain('"event":"push_delivery"');
    expect(text).not.toContain(target.endpoint);
    expect(text).not.toContain('dispositivo-inventado');
    expect(text).not.toContain(target.publicKey);
    expect(text).not.toContain(target.auth);
  });
});

// ---------- Dar de baja un dispositivo ----------

describe('dar de baja un dispositivo borra sus avisos', () => {
  async function pendingDevice() {
    const owner = await ownerWithDevice();
    pushService(() => 503);
    await arrive();
    expect(await count('push_deliveries')).toBe(1);
    return owner;
  }

  it('cerrar sesión', async () => {
    const { cookie } = await pendingDevice();
    expect((await api('/api/auth/logout', { cookie })).status).toBe(200);
    expect(await count('push_subscriptions')).toBe(0);
    expect(await count('push_deliveries')).toBe(0);
  });

  it('npm run revoke, con y sin --disable', async () => {
    const none = { passkeys: [], allPasskeys: false, codes: false, disable: false };
    await pendingDevice();
    await env.DB.batch(
      revokeStatements({ ...none, email: 'u-owner@example.com' }).map((s) => env.DB.prepare(s.sql)),
    );
    expect(await count('push_subscriptions')).toBe(0);

    const cookie = await sessionFor('u-owner', 'owner');
    expect((await subscribe(cookie, await device())).status).toBe(204);
    const results = await env.DB.batch(
      revokeStatements({ ...none, email: 'u-owner@example.com', disable: true }).map((s) =>
        env.DB.prepare(s.sql),
      ),
    );
    expect(await count('push_subscriptions')).toBe(0);
    expect(results.at(-1)?.results[0]).toMatchObject({ sessions: 0, push: 0 });
  });

  it('la limpieza del cron borra una sesión vencida y su aviso', async () => {
    await pendingDevice();
    await env.DB.prepare("UPDATE sessions SET expires_at = '2026-01-01T00:00:00.000Z'").run();
    await deleteExpiredAuthRows(env.DB);
    expect(await count('push_subscriptions')).toBe(0);
    expect(await count('push_deliveries')).toBe(0);
  });

  it('DELETE /api/push/subscription borra solo la de esa sesión', async () => {
    const { cookie } = await ownerWithDevice();
    const other = await sessionFor('u-owner', 'owner');
    expect((await subscribe(other, await device())).status).toBe(204);
    const res = await api('/api/push/subscription', { method: 'DELETE', cookie });
    expect(res.status).toBe(204);
    expect(await count('push_subscriptions')).toBe(1);
    // Repetible.
    expect((await api('/api/push/subscription', { method: 'DELETE', cookie })).status).toBe(204);
  });
});

// ---------- Rutas ----------

describe('PUT /api/push/subscription', () => {
  it('solo la dueña: admin recibe 403 y no se guarda nada', async () => {
    const cookie = await sessionFor('u-admin', 'admin');
    const res = await subscribe(cookie, await device());
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'forbidden' });
    expect(await count('push_subscriptions')).toBe(0);
  });

  it('sin sesión responde 401', async () => {
    const target = await device();
    const res = await api('/api/push/subscription', { method: 'PUT', body: target.request });
    expect(res.status).toBe(401);
  });

  it.each([
    ['http', 'http://web.push.apple.com/x'],
    ['otro host', 'https://example.com/push'],
    ['host que solo empieza igual', 'https://web.push.apple.com.example.com/x'],
    ['sufijo sin punto', 'https://evilnotify.windows.com/x'],
    ['otro puerto', 'https://web.push.apple.com:8443/x'],
    ['con usuario', 'https://user@web.push.apple.com/x'],
    ['IP interna', 'https://127.0.0.1/x'],
    ['demasiado largo', `https://web.push.apple.com/${'x'.repeat(1100)}`],
  ])('rechaza un endpoint no permitido (%s) con 422', async (_, endpoint) => {
    const cookie = await sessionFor('u-owner', 'owner');
    const target = await device();
    const res = await api('/api/push/subscription', {
      method: 'PUT',
      body: { ...target.request, endpoint },
      cookie,
    });
    expect(res.status).toBe(422);
    expect(await count('push_subscriptions')).toBe(0);
  });

  it('acepta los servicios de Apple, Google, Mozilla y Microsoft', async () => {
    const cookie = await sessionFor('u-owner', 'owner');
    for (const host of [
      'web.push.apple.com',
      'fcm.googleapis.com',
      'updates.push.services.mozilla.com',
      'wns2-par02p.notify.windows.com',
    ])
      expect((await subscribe(cookie, await device(host))).status, host).toBe(204);
    expect(await count('push_subscriptions')).toBe(4);
  });

  it('rechaza llaves de mal tamaño o que no son base64url', async () => {
    const cookie = await sessionFor('u-owner', 'owner');
    const target = await device();
    for (const keys of [
      { p256dh: target.publicKey.slice(0, 40), auth: target.auth },
      { p256dh: target.publicKey, auth: `${target.auth}AA` },
      { p256dh: `${target.publicKey.slice(0, -1)}+`, auth: target.auth },
      { p256dh: target.publicKey },
      null,
    ]) {
      const res = await api('/api/push/subscription', {
        method: 'PUT',
        body: { endpoint: target.endpoint, keys },
        cookie,
      });
      expect(res.status, JSON.stringify(keys)).toBe(422);
    }
    expect(await count('push_subscriptions')).toBe(0);
  });

  it('repetirlo con otra sesión liga el mismo dispositivo a la sesión nueva', async () => {
    const first = await sessionFor('u-owner', 'owner');
    const target = await device();
    expect((await subscribe(first, target)).status).toBe(204);
    const second = await sessionFor('u-owner', 'owner');
    expect((await subscribe(second, target)).status).toBe(204);
    expect((await subscribe(second, target)).status).toBe(204);

    const { results } = await env.DB.prepare(
      'SELECT session_hash, endpoint FROM push_subscriptions',
    ).all();
    expect(results).toEqual([
      { session_hash: await sessionHash(second), endpoint: target.endpoint },
    ]);
    // Cerrar la primera sesión ya no lo borra.
    await api('/api/auth/logout', { cookie: first });
    expect(await count('push_subscriptions')).toBe(1);
  });

  it('funciona en modo hoja', async () => {
    await env.DB.prepare("UPDATE app_settings SET work_mode = 'hoja'").run();
    await ownerWithDevice();
    expect(await count('push_subscriptions')).toBe(1);
  });

  it('rechaza un cuerpo de más de 4 KiB', async () => {
    const cookie = await sessionFor('u-owner', 'owner');
    const target = await device();
    const res = await api('/api/push/subscription', {
      method: 'PUT',
      body: { ...target.request, relleno: 'x'.repeat(5000) },
      cookie,
    });
    expect(res.status).toBe(413);
  });
});

describe('GET /api/push/key y /api/leads/unread-count', () => {
  it('la llave pública es la del secreto del ambiente', async () => {
    const cookie = await sessionFor('u-owner', 'owner');
    const res = await api('/api/push/key', { method: 'GET', cookie });
    expect(res.status).toBe(200);
    const { publicKey } = await res.json<PushKeyResponse>();
    expect(publicKey).toBe((await importVapidKey(env.VAPID_PRIVATE_JWK)).publicKey);
  });

  it('el número del ícono cuenta los sin abrir de quien pregunta, sin guardarse en caché', async () => {
    const owner = await sessionFor('u-owner', 'owner');
    const admin = await sessionFor('u-admin', 'admin');
    pushService();
    const first = await arrive('aviso-1');
    await arrive('aviso-2');
    await api(`/api/leads/${first}/read`, { cookie: owner });

    const unread = async (cookie: string) => {
      const res = await api('/api/leads/unread-count', { method: 'GET', cookie });
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      return (await res.json<UnreadCountResponse>()).unread;
    };
    expect(await unread(owner)).toBe(1);
    expect(await unread(admin)).toBe(2);
    const anonymous = await exports.default.fetch('http://localhost/api/leads/unread-count');
    expect(anonymous.status).toBe(401);
  });
});
