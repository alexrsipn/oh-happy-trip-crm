// Escribir por WhatsApp y corregir el teléfono (fase 2, tarea 5; docs/diseno.md, WhatsApp).
//
// - La app abre WhatsApp con un enlace: sabe que se abrió, no que el mensaje se envió.
// - Abrirlo nunca es un conflicto. El aviso puede llegar tarde, al volver de WhatsApp, y el estado
//   lo decide la base en el mismo batch(): desde Nuevo pasa a Contactado (regla 6); en los demás
//   solo queda el registro, sin subir la versión, para no invalidar un Deshacer anterior.
// - El historial guarda la plantilla y si se editó, nunca el texto ni los teléfonos.

import {
  isTemplateId,
  type LeadPhoneRequest,
  type LeadStatusId,
  type LeadWhatsappRequest,
} from '@oht/shared';
import { logEvent } from '../log';
import { isUuid, isVersion, record, repeated, type ChangeResult, type EventRow } from './actions';
import { normalizePhone } from './phone';

const FROM: LeadStatusId = 'nuevo';
const TO: LeadStatusId = 'contactado';

export function parseWhatsapp(value: unknown): LeadWhatsappRequest | null {
  const body = record(value);
  if (!body) return null;
  const { requestId, template, edited } = body;
  return isUuid(requestId) && isTemplateId(template) && typeof edited === 'boolean'
    ? { requestId, template, edited }
    : null;
}

// Con la forma de un cambio de estado (actions.ts): Deshacer funciona igual.
const INSERT_CONTACTED_SQL = `INSERT INTO lead_events
    (id, lead_id, user_id, type, from_status, to_status, data, created_at)
  SELECT ?1, l.id, ?2, 'status_changed', l.status, '${TO}',
         json_object('action', 'whatsapp', 'version', l.version + 1,
                     'whatsapp', json_object('id', t.id, 'name', t.name, 'edited', json(?3)),
                     'previous', json_object('statusChangedAt', l.status_changed_at,
                                             'reservedOn', l.reserved_on,
                                             'lostReason', l.lost_reason)), ?4
    FROM leads l, message_templates t
   WHERE l.id = ?5 AND t.id = ?6 AND l.status = '${FROM}'
  ON CONFLICT (id) DO NOTHING`;

const INSERT_OPENED_SQL = `INSERT INTO lead_events
    (id, lead_id, user_id, type, from_status, to_status, data, created_at)
  SELECT ?1, l.id, ?2, 'whatsapp_opened', NULL, NULL,
         json_object('whatsapp', json_object('id', t.id, 'name', t.name, 'edited', json(?3))), ?4
    FROM leads l, message_templates t
   WHERE l.id = ?5 AND t.id = ?6 AND l.status <> '${FROM}'
  ON CONFLICT (id) DO NOTHING`;

// Solo si el evento de esta petición se escribió para esta versión: sin él no hay cambio.
const UPDATE_CONTACTED_SQL = `UPDATE leads
    SET status = '${TO}', status_changed_at = ?1, updated_at = ?1, version = version + 1
  WHERE id = ?2 AND status = '${FROM}'
    AND EXISTS (SELECT 1 FROM lead_events e
                 WHERE e.id = ?3 AND e.lead_id = leads.id
                   AND json_extract(e.data, '$.version') = leads.version + 1)`;

export async function whatsappOpened(
  db: D1Database,
  leadId: string,
  userId: string,
  { requestId, template, edited }: LeadWhatsappRequest,
  nowIso: string,
): Promise<ChangeResult> {
  const sameRequest = (event: EventRow, data: Record<string, unknown>) =>
    event.lead_id === leadId &&
    event.user_id === userId &&
    record(data['whatsapp'])?.['id'] === template;

  const before = await repeated(db, requestId, sameRequest);
  if (before) return before;

  const values = [requestId, userId, String(edited), nowIso, leadId, template] as const;
  // «Abrió» va primero: después del UPDATE el lead ya no estaría en Nuevo y se registraría doble.
  const [opened, contacted] = await db.batch([
    db.prepare(INSERT_OPENED_SQL).bind(...values),
    db.prepare(INSERT_CONTACTED_SQL).bind(...values),
    db.prepare(UPDATE_CONTACTED_SQL).bind(nowIso, leadId, requestId),
  ]);
  if ((contacted?.meta.changes ?? 0) > 0) {
    logEvent('lead_status_changed', { leadId, userId, action: 'whatsapp', from: FROM, to: TO });
    return 'applied';
  }
  if ((opened?.meta.changes ?? 0) > 0) {
    logEvent('lead_whatsapp_opened', { leadId, userId, template });
    return 'applied';
  }
  // No se escribió nada: no existe el cliente, o esta misma petición llegó dos veces a la vez.
  return (await repeated(db, requestId, sameRequest)) ?? 'not_found';
}

/** Un teléfono más largo que esto no es un teléfono. */
const MAX_PHONE = 40;

export function parsePhoneChange(value: unknown): LeadPhoneRequest | null {
  const body = record(value);
  if (!body) return null;
  const { requestId, version, phone } = body;
  if (!isUuid(requestId) || !isVersion(version)) return null;
  if (typeof phone !== 'string' || phone.length > MAX_PHONE || !phone.trim()) return null;
  return { requestId, version, phone: phone.trim() };
}

const INSERT_PHONE_SQL = `INSERT INTO lead_events
    (id, lead_id, user_id, type, from_status, to_status, data, created_at)
  SELECT ?, id, ?, 'phone_corrected', NULL, NULL, json_object('version', version + 1), ?
    FROM leads WHERE id = ? AND version = ?`;

const UPDATE_PHONE_SQL = `UPDATE leads
    SET phone_raw = ?, phone_e164 = ?, updated_at = ?, version = version + 1,
        missing_fields = (SELECT json_group_array(value) FROM json_each(leads.missing_fields)
                           WHERE value <> 'phone')
  WHERE id = ? AND version = ?`;

/**
 * Reemplaza el teléfono que se ve. El que llegó sigue en `answers` y en el envío original, y
 * reprocesar desde Campos no lo pisa porque solo llena datos vacíos (refill.ts).
 */
export async function correctPhone(
  db: D1Database,
  leadId: string,
  userId: string,
  { requestId, version, phone }: LeadPhoneRequest,
  nowIso: string,
): Promise<ChangeResult | 'invalid_phone'> {
  const e164 = normalizePhone(phone);
  if (!e164) return 'invalid_phone';
  const sameRequest = (event: EventRow) =>
    event.lead_id === leadId && event.user_id === userId && event.type === 'phone_corrected';

  const before = await repeated(db, requestId, sameRequest);
  if (before) return before;

  const [inserted] = await db.batch([
    db.prepare(INSERT_PHONE_SQL).bind(requestId, userId, nowIso, leadId, version),
    db.prepare(UPDATE_PHONE_SQL).bind(phone, e164, nowIso, leadId, version),
  ]);
  if ((inserted?.meta.changes ?? 0) > 0) {
    logEvent('lead_phone_corrected', { leadId, userId });
    return 'applied';
  }
  // Si el cliente no existe, la ruta responde 404 al volver a leerlo.
  return (await repeated(db, requestId, sameRequest)) ?? 'conflict';
}
