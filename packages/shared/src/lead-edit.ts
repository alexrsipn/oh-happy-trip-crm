// Editar a un cliente (docs/diseno.md, Edición). Una sola ruta para sus datos, las notas, la
// prioridad, la fecha de reservación y el próximo contacto.

import type { LeadField } from './fields';
import type { LeadDetail } from './leads';

/** Cada valor editable. Los de un campo del formulario se llaman igual que en Campos. */
export interface LeadEdits extends Record<Exclude<LeadField, 'party_size'>, string | null> {
  party_size: number | null;
  priority: LeadDetail['priority'];
  /** YYYY-MM-DD. Solo en Reservado. */
  reserved_on: string | null;
  notes: string;
  /** YYYY-MM-DD en la Ciudad de México; null lo quita. */
  next_contact: string | null;
}

export type LeadEditField = keyof LeadEdits;

export const LEAD_EDIT_FIELDS = [
  'name',
  'phone',
  'email',
  'destination',
  'start_date',
  'end_date',
  'party_size',
  'budget',
  'channel',
  'priority',
  'reserved_on',
  'notes',
  'next_contact',
] as const satisfies readonly LeadEditField[];

export function isLeadEditField(value: unknown): value is LeadEditField {
  return (LEAD_EDIT_FIELDS as readonly unknown[]).includes(value);
}

export const LEAD_PRIORITIES = ['alta', 'media', 'baja'] as const;

/** Topes de lo que se escribe a mano. */
export const LEAD_MAX_TEXT = 200;
export const LEAD_MAX_PHONE = 40;
export const LEAD_MAX_NOTES = 10_000;
export const LEAD_MAX_PARTY = 9999;

/** Lo que tiene hoy el cliente en cada valor editable, para mandar solo lo que cambió. */
export function editableValues(lead: LeadDetail): LeadEdits {
  return {
    name: lead.name,
    phone: lead.phone,
    email: lead.email,
    destination: lead.destination,
    start_date: lead.startDate,
    end_date: lead.endDate,
    party_size: lead.partySize,
    budget: lead.budget,
    channel: lead.channel,
    priority: lead.priority,
    reserved_on: lead.reservedOn,
    notes: lead.notes,
    next_contact: lead.nextContactOn,
  };
}

/** Cuerpo de `PATCH /api/leads/:id`. */
export interface LeadEditRequest {
  requestId: string;
  version: number;
  /** Solo lo que cambió; al menos uno. */
  changes: Partial<LeadEdits>;
}
