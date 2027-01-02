// Contrato de /api/leads/* entre la API y la web.

import type { LeadEditField } from './lead-edit';
import type { WaitingGroup } from './waiting';

/** Igual que `lead_statuses` en migrations/0001_fase1.sql, en el mismo orden. */
export const LEAD_STATUSES = [
  { id: 'nuevo', name: 'Nuevo' },
  { id: 'contactado', name: 'Contactado' },
  { id: 'por_cotizar', name: 'Por cotizar' },
  { id: 'cotizacion_enviada', name: 'Cotización enviada' },
  { id: 'reservado', name: 'Reservado' },
  { id: 'en_espera', name: 'En espera de apertura' },
  { id: 'perdido', name: 'Perdido' },
] as const;

export type LeadStatusId = (typeof LEAD_STATUSES)[number]['id'];

export function isLeadStatus(value: unknown): value is LeadStatusId {
  return LEAD_STATUSES.some((s) => s.id === value);
}

export function leadStatusName(id: LeadStatusId): string {
  return LEAD_STATUSES.find((s) => s.id === id)?.name ?? id;
}

/** Un renglón de la lista. El detalle lo usa para mostrarse sin esperar. */
export interface LeadListItem {
  id: string;
  name: string | null;
  destination: string | null;
  /** YYYY-MM-DD. */
  startDate: string | null;
  /** YYYY-MM-DD. */
  endDate: string | null;
  partySize: number | null;
  status: LeadStatusId;
  /** Desde cuándo está en ese estado, ISO 8601 UTC. */
  statusChangedAt: string;
  /** YYYY-MM-DD en la Ciudad de México: cuándo volver a escribirle. */
  nextContactOn: string | null;
  /** Instante ISO 8601 UTC en que la persona envió el formulario. */
  createdAt: string;
  /** Llegó de Tally y quien pregunta todavía no lo abre (fase 2). Es un dato por persona. */
  unread: boolean;
  /** Solo en la lista En espera: la llave de su grupo. */
  group?: string;
}

/** `GET /api/leads`. */
export interface LeadListResponse {
  items: LeadListItem[];
  /** Para pedir la página siguiente; null si no hay más. */
  nextCursor: string | null;
  /** Solo en la lista En espera: todos sus grupos, en el orden de la lista. */
  groups?: WaitingGroup[];
}

/** `GET /api/leads/summary`. */
export interface LeadSummary {
  total: number;
  counts: Record<LeadStatusId, number>;
  /** Volver a escribir: próximo contacto hoy o antes, sin contar Perdido. */
  followUps: number;
}

export interface LeadAnswerView {
  /** El texto de la pregunta cuando se contestó, o el encabezado de la hoja. */
  label: string;
  /**
   * Cómo se llama hoy esa pregunta en Campos: el nombre propio o el del campo que llena. null si no
   * tiene ninguno de los dos, y en los clientes que no llegaron de Tally.
   */
  name: string | null;
  value: string | number | boolean | string[] | null;
}

export interface LeadEventView {
  id: string;
  type: string;
  fromStatus: LeadStatusId | null;
  toStatus: LeadStatusId | null;
  /** Quién lo hizo; null si fue el sistema (formulario, importación). */
  userName: string | null;
  createdAt: string;
  /** Solo si abrió WhatsApp: el nombre que tenía la plantilla y si se editó ese envío. */
  whatsapp?: { template: string; edited: boolean };
  /** Solo si se editó: qué cambió, nunca los valores, salvo la fecha del próximo contacto. */
  edited?: { fields: LeadEditField[]; nextContactOn: string | null };
}

/** `GET /api/leads/:id`. */
export interface LeadDetail extends LeadListItem {
  /** Como llegó, o como se corrigió. */
  phone: string | null;
  /** Con lada de país, para el enlace de WhatsApp; null si el que llegó no es válido. */
  phoneE164: string | null;
  email: string | null;
  budget: string | null;
  channel: string | null;
  priority: 'alta' | 'media' | 'baja' | null;
  notes: string;
  lostReason: string | null;
  /** YYYY-MM-DD; se conserva si la reservación se canceló. */
  reservedOn: string | null;
  /** Sube con cada cambio; se manda de vuelta al editar (edición simultánea). */
  version: number;
  missingFields: string[];
  answers: LeadAnswerView[];
  /** Otros clientes con el mismo teléfono, del más reciente al más antiguo. No se fusionan. */
  samePhone: LeadListItem[];
  /** Del más reciente al más antiguo. */
  events: LeadEventView[];
}

/**
 * `conflict`: otra persona cambió al cliente antes. `not_allowed`: la acción no existe desde el
 * estado en que está. `invalid_phone`: no es un teléfono al que se pueda escribir.
 * `groups_changed`: un grupo de En espera ya no es el que se vio (GroupsChangedResponse).
 * `duplicate_phone`: al agregar a mano, otro cliente ya lo tiene (LeadDuplicateResponse).
 */
export type LeadErrorCode =
  | 'invalid_request'
  | 'not_found'
  | 'conflict'
  | 'not_allowed'
  | 'invalid_phone'
  | 'duplicate_phone'
  | 'groups_changed';

/** Página de la lista: 50 por omisión y nunca más de 200. */
export const LEADS_PAGE_SIZE = 50;
export const LEADS_MAX_PAGE_SIZE = 200;
/** Más largo que esto no es una búsqueda real. */
export const LEADS_MAX_QUERY = 100;

/**
 * Texto para buscar: minúsculas, sin acentos y con espacios simples. La API compara contra
 * columnas transformadas igual (src/leads/search.ts).
 */
export function normalizeSearch(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}
