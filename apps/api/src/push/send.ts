// Envío de avisos de cliente nuevo (fase 2, tarea 3).
//
// El aviso se crea en el mismo batch() que el lead (src/leads/process.ts) y se manda después:
// - el consumidor de la cola lo manda en cuanto crea el lead (sendLeadNotices);
// - el cron reintenta los pendientes y da por fallidos los que no salen (retryNotices).
// Nada de aquí lanza: un aviso que falla nunca afecta al lead (regla 1).
// Los logs llevan ids y códigos HTTP; nunca el endpoint, las llaves ni el contenido (regla 5).

import type { NewLeadNotice } from '@oht/shared';
import { d1Message, logEvent } from '../log';
import { unreadCountSql } from '../leads/unread';
import { isAllowedEndpoint } from './endpoint';
import { encryptPayload, importVapidKey, vapidAuthorization, type VapidKey } from './web-push';

export type PushEnv = Pick<Env, 'DB' | 'VAPID_PRIVATE_JWK' | 'VAPID_SUBJECT'>;

/** Intentos antes de dar un aviso por fallido. */
export const MAX_ATTEMPTS = 5;
/** Cuántos pendientes reintenta cada corrida del cron, para no rebasar su CPU. */
export const RETRY_BATCH_SIZE = 3;
/** El cron no reintenta lo que el consumidor acaba de intentar. */
export const RETRY_MIN_AGE_MS = 60 * 1000;
/** Un aviso de hace más de un día ya no sirve: el servicio tampoco lo guarda más (TTL). */
export const GIVE_UP_AFTER_MS = 24 * 60 * 60 * 1000;
export const PUSH_TTL_SECONDS = GIVE_UP_AFTER_MS / 1000;
/** Los avisos enviados o fallidos se guardan 30 días, para la revisión diaria. */
export const KEEP_FINISHED_MS = 30 * 24 * 60 * 60 * 1000;

export const PUSH_FAILED_ALERT = 'push_failed';
const PUSH_FAILED_MESSAGE =
  'Hay avisos de cliente nuevo que no se pudieron enviar; revisa push_deliveries.';

const encoder = new TextEncoder();

interface DeliveryRow {
  subscription_id: string;
  lead_id: string;
  attempts: number;
  endpoint: string;
  p256dh: string;
  auth: string;
  app_origin: string;
  /** Texto del catálogo; null si el destino no está en él. */
  destination: string | null;
  badge: number;
}

/**
 * Lo que hace falta para mandar cada aviso. El destino sale del catálogo, nunca de
 * `destination_raw`, que es texto libre del cliente. `badge` usa la condición de la lista.
 */
const DELIVERY_SELECT = `SELECT d.subscription_id, d.lead_id, d.attempts, s.endpoint, s.p256dh,
    s.auth, s.app_origin, dest.form_text AS destination, ${unreadCountSql('s.user_id')} AS badge
  FROM push_deliveries d
  JOIN push_subscriptions s ON s.id = d.subscription_id
  JOIN leads l ON l.id = d.lead_id
  LEFT JOIN destinations dest ON dest.id = l.destination_id`;

/** El contenido del aviso: solo el destino del catálogo, nunca el nombre ni el teléfono. */
export function noticeFor(row: {
  lead_id: string;
  app_origin: string;
  destination: string | null;
  badge: number;
}): NewLeadNotice {
  const path = `/clientes/${encodeURIComponent(row.lead_id)}`;
  return {
    web_push: 8030,
    notification: {
      title: row.destination ? `Cliente nuevo: ${row.destination}` : 'Cliente nuevo',
      lang: 'es-MX',
      dir: 'ltr',
      navigate: new URL(path, row.app_origin).href,
      tag: row.lead_id,
      data: {
        leadId: row.lead_id,
        badge: row.badge,
        onActionClick: { default: { operation: 'focusLastFocusedOrOpen', url: path } },
      },
    },
  };
}

type Outcome =
  | { kind: 'sent'; status: number }
  /** El dispositivo dio de baja la suscripción (404, 410) o su servicio ya no se acepta: se borra. */
  | { kind: 'gone'; status: number | null }
  /** Pasajero (429, 5xx, red): se intenta otra vez. */
  | { kind: 'retry'; status: number | null }
  /** No se arregla solo (400, 403, 413 y demás 4xx): se da por fallido. */
  | { kind: 'failed'; status: number | null };

function classify(status: number): Outcome {
  if (status >= 200 && status < 300) return { kind: 'sent', status };
  if (status === 404 || status === 410) return { kind: 'gone', status };
  if (status === 429 || status >= 500) return { kind: 'retry', status };
  return { kind: 'failed', status };
}

let cachedKey: { jwk: string; key: VapidKey } | null = null;

/** La llave VAPID del ambiente, importada una vez por isolate; null si falta o no es válida. */
async function vapidKey(env: PushEnv): Promise<VapidKey | null> {
  const jwk = env.VAPID_PRIVATE_JWK;
  if (!jwk || !env.VAPID_SUBJECT) return null;
  if (cachedKey?.jwk === jwk) return cachedKey.key;
  try {
    const key = await importVapidKey(jwk);
    cachedKey = { jwk, key };
    return key;
  } catch {
    return null;
  }
}

/** Manda un aviso. El JWT de VAPID se firma una vez por servicio en cada invocación. */
async function sendOne(
  row: DeliveryRow,
  key: VapidKey,
  subject: string,
  jwts: Map<string, string>,
  now: Date,
): Promise<Outcome> {
  // Se revisó al guardar; se repite por si la lista cambió desde entonces.
  if (!isAllowedEndpoint(row.endpoint)) return { kind: 'gone', status: null };
  try {
    const body = await encryptPayload(
      { p256dh: row.p256dh, auth: row.auth },
      encoder.encode(JSON.stringify(noticeFor(row))),
    );
    const audience = new URL(row.endpoint).origin;
    let authorization = jwts.get(audience);
    if (!authorization) {
      authorization = await vapidAuthorization(key, row.endpoint, subject, now);
      jwts.set(audience, authorization);
    }
    const response = await fetch(row.endpoint, {
      method: 'POST',
      // Un servicio de avisos no redirige; seguir una redirección abriría la puerta al SSRF.
      redirect: 'manual',
      headers: {
        authorization,
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        ttl: String(PUSH_TTL_SECONDS),
        urgency: 'high',
      },
      body,
    });
    // El cuerpo de la respuesta no se lee ni se registra.
    await response.body?.cancel();
    return classify(response.status);
  } catch {
    return { kind: 'retry', status: null };
  }
}

/** Manda cada aviso y guarda el resultado de todos en un solo batch(). */
async function sendRows(
  env: PushEnv,
  rows: DeliveryRow[],
  now: Date,
  trigger: 'queue' | 'cron',
): Promise<{ sent: number; pending: number; failed: number; gone: number }> {
  const summary = { sent: 0, pending: 0, failed: 0, gone: 0 };
  if (rows.length === 0) return summary;

  const key = await vapidKey(env);
  if (!key) {
    // Sin secretos no se intenta: siguen pendientes y, pasado un día, el cron avisa en Campos.
    logEvent('push_not_configured', { leads: rows.map((r) => r.lead_id).join(',') });
    summary.pending = rows.length;
    return summary;
  }

  const nowIso = now.toISOString();
  const jwts = new Map<string, string>();
  const statements: D1PreparedStatement[] = [];
  let openAlert = false;
  for (const row of rows) {
    const outcome = await sendOne(row, key, env.VAPID_SUBJECT, jwts, now);
    const attempts = row.attempts + 1;
    let status: 'sent' | 'pending' | 'failed' | 'gone';
    if (outcome.kind === 'gone') {
      // Borra también sus avisos pendientes (ON DELETE CASCADE).
      statements.push(
        env.DB.prepare('DELETE FROM push_subscriptions WHERE id = ?').bind(row.subscription_id),
      );
      status = 'gone';
    } else {
      status =
        outcome.kind === 'sent'
          ? 'sent'
          : outcome.kind === 'retry' && attempts < MAX_ATTEMPTS
            ? 'pending'
            : 'failed';
      if (status === 'failed') openAlert = true;
      statements.push(
        env.DB.prepare(
          `UPDATE push_deliveries SET status = ?, attempts = ?, last_status = ?, updated_at = ?
            WHERE subscription_id = ? AND lead_id = ? AND status = 'pending'`,
        ).bind(status, attempts, outcome.status, nowIso, row.subscription_id, row.lead_id),
      );
    }
    summary[status]++;
    logEvent('push_delivery', {
      trigger,
      leadId: row.lead_id,
      subscriptionId: row.subscription_id,
      httpStatus: outcome.status,
      result: status,
      attempts,
    });
  }
  if (openAlert) statements.push(pushFailedAlert(env.DB, nowIso));
  try {
    await env.DB.batch(statements);
  } catch (error) {
    // Los avisos ya salieron o no; si no quedó escrito, el cron puede repetir alguno.
    logEvent('push_result_not_recorded', { trigger, error: d1Message(error) });
  }
  return summary;
}

function pushFailedAlert(db: D1Database, nowIso: string): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO system_alerts (id, dedupe_key, message, created_at)
       VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`,
    )
    .bind(crypto.randomUUID(), PUSH_FAILED_ALERT, PUSH_FAILED_MESSAGE, nowIso);
}

/** Consumidor de la cola: manda los avisos del lead que acaba de crear. */
export async function sendLeadNotices(
  env: PushEnv,
  leadId: string,
  now: Date = new Date(),
): Promise<void> {
  try {
    const { results } = await env.DB.prepare(
      `${DELIVERY_SELECT} WHERE d.lead_id = ? AND d.status = 'pending'`,
    )
      .bind(leadId)
      .all<DeliveryRow>();
    await sendRows(env, results, now, 'queue');
  } catch (error) {
    logEvent('push_send_failed', { leadId, error: d1Message(error) });
  }
}

/**
 * Cron: da por fallidos los pendientes de más de un día, borra los terminados de más de 30 días
 * y reintenta hasta RETRY_BATCH_SIZE pendientes de más de un minuto, los más viejos primero.
 */
export async function retryNotices(
  env: PushEnv,
  now: Date,
  limit: number = RETRY_BATCH_SIZE,
): Promise<void> {
  const nowIso = now.toISOString();
  const giveUp = new Date(now.getTime() - GIVE_UP_AFTER_MS).toISOString();
  const forget = new Date(now.getTime() - KEEP_FINISHED_MS).toISOString();
  const retryBefore = new Date(now.getTime() - RETRY_MIN_AGE_MS).toISOString();
  try {
    const [expired, removed] = await env.DB.batch([
      env.DB.prepare(
        `UPDATE push_deliveries SET status = 'failed', updated_at = ?
          WHERE status = 'pending' AND created_at < ?`,
      ).bind(nowIso, giveUp),
      env.DB.prepare(
        `DELETE FROM push_deliveries WHERE status IN ('sent', 'failed') AND updated_at < ?`,
      ).bind(forget),
    ]);
    const expiredCount = expired?.meta.changes ?? 0;
    if (expiredCount > 0) await pushFailedAlert(env.DB, nowIso).run();

    const { results } = await env.DB.prepare(
      `${DELIVERY_SELECT} WHERE d.status = 'pending' AND d.created_at < ?
        ORDER BY d.created_at ASC LIMIT ?`,
    )
      .bind(retryBefore, limit)
      .all<DeliveryRow>();
    const summary = await sendRows(env, results, now, 'cron');
    const removedCount = removed?.meta.changes ?? 0;
    // Sin nada que hacer no se escribe: es lo normal en casi todas las corridas.
    if (results.length > 0 || expiredCount > 0 || removedCount > 0)
      logEvent('push_retry', { expired: expiredCount, removed: removedCount, ...summary });
  } catch (error) {
    logEvent('push_retry_failed', { error: d1Message(error) });
  }
}
