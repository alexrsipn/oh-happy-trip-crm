import { type ParamMap } from '@angular/router';
import {
  DESTINATIONS,
  LEAD_FILTER_KEYS,
  type LeadFilterKey,
  type LeadFilters,
  OTHER_DESTINATION,
  parseLeadFilters,
  WITHOUT,
} from '@oht/shared';
import { PRIORITY_NAMES, shortDate } from '../leads/format';

/** Cómo va cada filtro en la dirección de Clientes. */
export const FILTER_PARAMS = {
  destination: 'destino',
  from: 'desde',
  to: 'hasta',
  trip: 'viaje',
  priority: 'prioridad',
} as const satisfies Record<LeadFilterKey, string>;

/** Un valor que no existe, de una dirección vieja o mal escrita, no filtra. */
export function filtersFrom(params: ParamMap): LeadFilters {
  return parseLeadFilters((key) => params.get(FILTER_PARAMS[key])).filters;
}

/** Para la dirección; null quita el parámetro. */
export function filterParams(filters: LeadFilters): Record<string, string | null> {
  return Object.fromEntries(LEAD_FILTER_KEYS.map((k) => [FILTER_PARAMS[k], filters[k] ?? null]));
}

export const hasFilters = (filters: LeadFilters) =>
  LEAD_FILTER_KEYS.some((key) => filters[key] !== undefined);

/** Cada filtro activo, con lo que hay que quitar para apagarlo. Desde y hasta son uno solo. */
export function activeFilters({
  destination,
  from,
  to,
  trip,
  priority,
}: LeadFilters): { label: string; keys: LeadFilterKey[] }[] {
  const active: { label: string; keys: LeadFilterKey[] }[] = [];
  if (destination !== undefined) {
    const label =
      destination === WITHOUT
        ? 'Sin destino'
        : destination === OTHER_DESTINATION
          ? 'Otro destino'
          : (DESTINATIONS.find((d) => d.id === destination)?.name ?? destination);
    active.push({ label, keys: ['destination'] });
  }
  if (from !== undefined || to !== undefined) {
    const day = (date: string) => shortDate(date, -1);
    const label =
      from !== undefined && to !== undefined
        ? `Sale del ${day(from)} al ${day(to)}`
        : from !== undefined
          ? `Sale desde el ${day(from)}`
          : `Sale hasta el ${day(to ?? '')}`;
    active.push({ label, keys: ['from', 'to'] });
  }
  if (trip !== undefined) {
    active.push({ label: trip === 'lejos' ? 'Más de un año' : 'Sin fecha', keys: ['trip'] });
  }
  if (priority !== undefined) {
    const label =
      priority === WITHOUT ? 'Sin prioridad' : `Prioridad ${PRIORITY_NAMES[priority] ?? priority}`;
    active.push({
      label: label.replace(/ (Alta|Media|Baja)$/, (p) => p.toLowerCase()),
      keys: ['priority'],
    });
  }
  return active;
}
