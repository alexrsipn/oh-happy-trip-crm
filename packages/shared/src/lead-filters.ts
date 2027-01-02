// Filtros de Clientes y «Más de un año» (docs/diseno.md, Clientes y En espera). La web los lleva en
// la dirección y la API los recibe como parámetros con los nombres de aquí.

import { yearAfter } from './business-date';
import { destinationId, DESTINATIONS } from './destinations';
import { LEAD_PRIORITIES } from './lead-edit';
import type { LeadDetail, LeadListItem, LeadStatusId } from './leads';

/** Un destino escrito a mano, fuera del catálogo. */
export const OTHER_DESTINATION = 'otro';
/** Sin ese dato: vale para destino y prioridad. */
export const WITHOUT = 'sin';
/** Salida en más de un año, o sin fecha de salida. */
export const TRIP_FILTERS = ['lejos', 'sin_fecha'] as const;

export interface LeadFilters {
  /** Id del catálogo, `otro` o `sin`. */
  destination?: string;
  /** Fecha de salida, YYYY-MM-DD, con los dos días incluidos. */
  from?: string;
  to?: string;
  trip?: (typeof TRIP_FILTERS)[number];
  priority?: NonNullable<LeadDetail['priority']> | typeof WITHOUT;
}

export const LEAD_FILTER_KEYS = ['destination', 'from', 'to', 'trip', 'priority'] as const;
export type LeadFilterKey = (typeof LEAD_FILTER_KEYS)[number];

/** YYYY-MM-DD que existe en el calendario. */
function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
}

const VALID: Record<LeadFilterKey, (value: string) => boolean> = {
  destination: (v) =>
    v === OTHER_DESTINATION || v === WITHOUT || DESTINATIONS.some((d) => d.id === v),
  from: isDay,
  to: isDay,
  trip: (v) => TRIP_FILTERS.some((t) => t === v),
  priority: (v) => v === WITHOUT || LEAD_PRIORITIES.some((p) => p === v),
};

/** Los filtros válidos y si alguno no lo era. Lo que no llega (null o undefined) no filtra. */
export function parseLeadFilters(get: (key: LeadFilterKey) => string | null | undefined): {
  filters: LeadFilters;
  valid: boolean;
} {
  const filters: Partial<Record<LeadFilterKey, string>> = {};
  let valid = true;
  for (const key of LEAD_FILTER_KEYS) {
    const value = get(key);
    if (value === null || value === undefined) continue;
    if (VALID[key](value)) filters[key] = value;
    else valid = false;
  }
  if (filters.from && filters.to && filters.to < filters.from) {
    delete filters.from;
    delete filters.to;
    valid = false;
  }
  return { filters: filters as LeadFilters, valid };
}

/** Lo mismo que consulta la API, para un cliente que acaba de cambiar en pantalla. */
export function matchesFilters(
  lead: Pick<LeadDetail, 'destination' | 'startDate' | 'priority'>,
  { destination, from, to, trip, priority }: LeadFilters,
  today: string,
): boolean {
  const start = lead.startDate;
  if (destination !== undefined) {
    const name = lead.destination?.trim() ?? '';
    const id = destinationId(name) ?? (name === '' ? WITHOUT : OTHER_DESTINATION);
    if (id !== destination) return false;
  }
  if (from !== undefined && (start === null || start < from)) return false;
  if (to !== undefined && (start === null || start > to)) return false;
  if (trip === 'sin_fecha' && start !== null) return false;
  if (trip === 'lejos' && (start === null || start <= yearAfter(today))) return false;
  return priority === undefined || (lead.priority ?? WITHOUT) === priority;
}

/** Los estados desde los que se puede pasar a En espera. */
const FAR_STATUSES: readonly LeadStatusId[] = [
  'nuevo',
  'contactado',
  'por_cotizar',
  'cotizacion_enviada',
];

/** Lleva la marca «Más de un año». `today` es hoy en la Ciudad de México. */
export function isFarTrip(
  lead: Pick<LeadListItem, 'startDate' | 'status'>,
  today: string,
): boolean {
  return (
    lead.startDate !== null &&
    lead.startDate > yearAfter(today) &&
    FAR_STATUSES.includes(lead.status)
  );
}
