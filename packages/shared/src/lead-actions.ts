// Cambios de estado (docs/diseno.md, Detalle). Una sola tabla: la web saca de aquí los botones y
// la API decide con ella qué se permite, así que no pueden contradecirse.

import type { LeadDetail, LeadStatusId } from './leads';
import type { TemplateId } from './templates';

interface ActionRule {
  from: readonly LeadStatusId[];
  /** null: el estado que tenía antes de Perdido; lo busca la API en el historial. */
  to: LeadStatusId | null;
}

/**
 * De Nuevo a Contactado no hay acción: pasa solo al abrir WhatsApp (`POST /:id/whatsapp`).
 * «Comisión lista», «Ya liquidó» y «Calendario» llegan en las fases 3 y 4.
 */
export const LEAD_ACTIONS = {
  /** Ya confirmó. */
  confirmed: { from: ['nuevo', 'contactado'], to: 'por_cotizar' },
  /** Ya coticé. */
  quoted: { from: ['por_cotizar'], to: 'cotizacion_enviada' },
  /** Ya reservó: pide la fecha de reservación. */
  reserved: { from: ['cotizacion_enviada'], to: 'reservado' },
  /** En espera de apertura. */
  wait: { from: ['nuevo', 'contactado', 'por_cotizar', 'cotizacion_enviada'], to: 'en_espera' },
  /** Ya abrió. */
  opened: { from: ['en_espera'], to: 'por_cotizar' },
  /** Perdido, con motivo opcional. */
  lost: {
    from: ['nuevo', 'contactado', 'por_cotizar', 'cotizacion_enviada', 'en_espera'],
    to: 'perdido',
  },
  /** Canceló la reservación: Perdido, con motivo opcional. */
  cancelled: { from: ['reservado'], to: 'perdido' },
  /** Reabrir. */
  reopened: { from: ['perdido'], to: null },
} as const satisfies Record<string, ActionRule>;

export type LeadAction = keyof typeof LEAD_ACTIONS;

export function isLeadAction(value: unknown): value is LeadAction {
  return typeof value === 'string' && Object.hasOwn(LEAD_ACTIONS, value);
}

export function canApply(action: LeadAction, status: LeadStatusId): boolean {
  return (LEAD_ACTIONS[action].from as readonly LeadStatusId[]).includes(status);
}

/** A dónde regresa Reabrir si el cliente llegó de la hoja ya como Perdido. */
export const REOPEN_FALLBACK: LeadStatusId = 'nuevo';

/** Motivos de Perdido. Es opcional; se guarda el texto. */
export const LOST_REASONS = [
  'No respondió',
  'Presupuesto',
  'Eligió otra agencia',
  'Canceló el viaje',
  'Otro',
] as const;

export type LostReason = (typeof LOST_REASONS)[number];

/** El motivo con el que empieza «Canceló la reservación». */
export const CANCELLED_REASON: LostReason = 'Canceló el viaje';

export function isLostReason(value: unknown): value is LostReason {
  return (LOST_REASONS as readonly unknown[]).includes(value);
}

/** Una reservación no puede ser anterior: evita un año mal escrito, como 0026. */
export const MIN_RESERVED_ON = '2020-01-01';

/** Cuerpo de `POST /api/leads/:id/actions`. */
export interface LeadActionRequest {
  /**
   * UUID que pone la web y será el id del evento. Reintentar con el mismo no repite el cambio.
   */
  requestId: string;
  /** La que se vio en pantalla: si ya cambió, 409. */
  version: number;
  action: LeadAction;
  /** YYYY-MM-DD. Obligatoria en `reserved`; no va en las demás. */
  reservedOn?: string;
  /** Solo en `lost` y `cancelled`. */
  lostReason?: LostReason | null;
}

/** Cuerpo de `POST /api/leads/:id/undo`. */
export interface LeadUndoRequest {
  requestId: string;
  /** El `requestId` del cambio que se deshace. */
  eventId: string;
}

/**
 * Cuerpo de `POST /api/leads/:id/whatsapp`: se abrió WhatsApp. Desde Nuevo pasa a Contactado y se
 * deshace con el mismo `requestId`; en los demás estados solo queda en el historial. Sin versión:
 * abrirlo nunca es un conflicto.
 */
export interface LeadWhatsappRequest {
  requestId: string;
  template: TemplateId;
  /** Si Andy cambió el texto en ese envío. El texto no se guarda. */
  edited: boolean;
}

/** Cuerpo de `PUT /api/leads/:id/phone`. */
export interface LeadPhoneRequest {
  requestId: string;
  version: number;
  phone: string;
}

/** Respuesta 200 de todas: el cliente como quedó. */
export interface LeadChangeResponse {
  lead: LeadDetail;
}

/** Respuesta 409 `conflict`: alguien lo cambió antes; `lead` es como está ahora. */
export interface LeadConflictResponse {
  error: 'conflict';
  lead: LeadDetail;
}
