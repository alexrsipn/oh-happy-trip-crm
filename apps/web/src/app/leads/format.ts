// Textos de la lista y el detalle. Las fechas de viaje (YYYY-MM-DD) se leen como texto y nunca
// pasan por Date, porque se recorrerían un día. Los instantes se muestran en la zona del negocio.

import {
  BUSINESS_TIME_ZONE,
  businessDate,
  LEAD_FIELD_NAMES,
  type LeadAnswerView,
  type LeadEditField,
  type LeadEventView,
  leadStatusName,
  normalizeSearch,
  type WaitingGroup,
} from '@oht/shared';

export { businessDate };

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

interface DateParts {
  year: number;
  month: number;
  day: number;
}

function parts(date: string): DateParts | null {
  const m = DATE.exec(date);
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

const businessTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: BUSINESS_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Días entre dos fechas YYYY-MM-DD, por aritmética de calendario. */
export function daysBetween(from: string, to: string): number {
  const a = parts(from);
  const b = parts(to);
  if (!a || !b) return 0;
  return Math.round(
    (Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86_400_000,
  );
}

/** «19 jul», o «19 jul 2027» si no es el año en curso. */
export function shortDate(date: string, currentYear: number): string {
  const p = parts(date);
  if (!p) return date;
  const base = `${String(p.day)} ${MONTHS[p.month - 1] ?? ''}`;
  return p.year === currentYear ? base : `${base} ${String(p.year)}`;
}

/** «19 al 25 jul 2027», «28 jun al 3 jul», «Fechas por definir». */
export function tripDates(start: string | null, end: string | null, currentYear: number): string {
  const a = start ? parts(start) : null;
  const b = end ? parts(end) : null;
  if (!a) return 'Fechas por definir';
  if (!b || (a.year === b.year && a.month === b.month && a.day === b.day)) {
    return shortDate(start ?? '', currentYear);
  }
  const yearSuffix = b.year === currentYear && a.year === currentYear ? '' : ` ${String(b.year)}`;
  if (a.year !== b.year) {
    return `${shortDate(start ?? '', -1)} al ${shortDate(end ?? '', -1)}`;
  }
  if (a.month === b.month) {
    return `${String(a.day)} al ${String(b.day)} ${MONTHS[b.month - 1] ?? ''}${yearSuffix}`;
  }
  return `${String(a.day)} ${MONTHS[a.month - 1] ?? ''} al ${String(b.day)} ${MONTHS[b.month - 1] ?? ''}${yearSuffix}`;
}

export function partyLabel(size: number | null): string {
  if (size === null || size <= 0) return 'personas por definir';
  return size === 1 ? '1 persona' : `${String(size)} personas`;
}

/** Cuánto lleva esperando: «hoy», «ayer», «hace 5 días» o la fecha. */
export function ageLabel(createdAt: string, now: Date): string {
  return dueLabel(businessDate(createdAt), now);
}

/** Cuánto falta o cuánto pasó de un día: «hoy», «hace 3 días», «mañana», «en 3 días» o la fecha. */
export function dueLabel(day: string, now: Date): string {
  const today = businessDate(now);
  const days = daysBetween(day, today);
  if (days === 0) return 'hoy';
  if (days === -1) return 'mañana';
  if (days < 0 && days >= -30) return `en ${String(-days)} días`;
  if (days === 1) return 'ayer';
  if (days > 0 && days <= 30) return `hace ${String(days)} días`;
  return shortDate(day, Number(today.slice(0, 4)));
}

/** «llegó hoy», «llegó hace 5 días», «llegó el 25 nov». */
export function arrivedLabel(createdAt: string, now: Date): string {
  const age = ageLabel(createdAt, now);
  return /^\d/.test(age) ? `llegó el ${age}` : `llegó ${age}`;
}

/** «28 dic 2026, 10:42», en la hora de la Ciudad de México. */
export function instantLabel(instant: string): string {
  const date = new Date(instant);
  return `${shortDate(businessDate(date), -1)}, ${businessTime.format(date)}`;
}

/** Iniciales para el círculo: dos letras como máximo. */
/**
 * Primera letra de las dos primeras palabras que tienen letras. El nombre llega como lo escribió
 * el cliente: un emoji, un paréntesis o una comilla al inicio no deben salir en el círculo, y
 * charAt(0) partiría un emoji a la mitad.
 */
export function initials(name: string | null): string {
  const letters = (name ?? '')
    .split(/\s+/)
    .map((word) => /\p{L}/u.exec(word)?.[0])
    .filter((letter) => letter !== undefined)
    .slice(0, 2)
    .map((letter) => letter.toLocaleUpperCase('es-MX'));
  return letters.join('') || '?';
}

export function displayName(name: string | null): string {
  const trimmed = name?.trim() ?? '';
  return trimmed === '' ? 'Sin nombre' : trimmed;
}

export function answerText(value: string | number | boolean | string[] | null): string {
  if (value === null || value === '') return 'Sin respuesta';
  if (Array.isArray(value)) return value.length ? value.join(', ') : 'Sin respuesta';
  if (typeof value === 'boolean') return value ? 'Sí' : 'No';
  return String(value);
}

/** Un título de la pestaña Respuestas con lo que se contestó debajo de él. */
export interface AnswerGroup {
  title: string;
  values: LeadAnswerView['value'][];
}

/**
 * Las respuestas con el mismo nombre van juntas, donde estaba la primera; «edades» y «Edades» son
 * el mismo. Sin nombre, cada una lleva su texto original y no se junta con otra.
 */
export function answerGroups(answers: readonly LeadAnswerView[]): AnswerGroup[] {
  const groups: AnswerGroup[] = [];
  const byName = new Map<string, AnswerGroup>();
  for (const { name, label, value } of answers) {
    const key = name ? normalizeSearch(name) : null;
    const known = key === null ? undefined : byName.get(key);
    if (known) {
      known.values.push(value);
      continue;
    }
    const group = { title: name ?? label, values: [value] };
    groups.push(group);
    if (key !== null) byName.set(key, group);
  }
  return groups;
}

export function eventText(event: LeadEventView): string {
  const opened = event.whatsapp
    ? `Abrió WhatsApp: ${event.whatsapp.template}${event.whatsapp.edited ? ' (editado)' : ''}`
    : null;
  switch (event.type) {
    case 'created':
      return event.userName ? 'Se agregó a mano' : 'Llegó del formulario';
    case 'imported':
      return 'Se importó de la hoja';
    case 'fields_filled':
      return 'Se completaron datos del formulario';
    case 'status_changed':
      return [
        opened,
        event.fromStatus && event.toStatus
          ? `Pasó de ${leadStatusName(event.fromStatus)} a ${leadStatusName(event.toStatus)}`
          : 'Cambió de estado',
      ]
        .filter((text) => text !== null)
        .join('. ');
    case 'whatsapp_opened':
      return opened ?? 'Abrió WhatsApp';
    case 'phone_corrected':
      return 'Corrigió el teléfono';
    case 'lead_edited':
      return event.edited ? editText(event.edited) : 'Editó al cliente';
    case 'status_undone':
      return event.toStatus
        ? `Se deshizo: volvió a ${leadStatusName(event.toStatus)}`
        : 'Se deshizo un cambio';
    default:
      return event.type;
  }
}

export const EDIT_FIELD_NAMES: Record<LeadEditField, string> = {
  ...LEAD_FIELD_NAMES,
  priority: 'Prioridad',
  reserved_on: 'Fecha de reservación',
  notes: 'Notas',
  next_contact: 'Próximo contacto',
};

/** «Editó: Nombre, Teléfono», «Próximo contacto: 5 ene 2027». Nunca los demás valores. */
function editText({ fields, nextContactOn }: NonNullable<LeadEventView['edited']>): string {
  const names = fields.filter((f) => f !== 'next_contact').map((f) => EDIT_FIELD_NAMES[f]);
  return [
    names.length ? `Editó: ${names.join(', ')}` : null,
    !fields.includes('next_contact')
      ? null
      : nextContactOn
        ? `Próximo contacto: ${shortDate(nextContactOn, -1)}`
        : 'Quitó el próximo contacto',
  ]
    .filter((text) => text !== null)
    .join('. ');
}

export const clientsLabel = (n: number) => (n === 1 ? '1 cliente' : `${String(n)} clientes`);

/** «Disney World, FL 2028», «Destino por definir 2028» o «Sin fecha». */
export function groupLabel({ destination, year }: Pick<WaitingGroup, 'destination' | 'year'>) {
  return year === null ? 'Sin fecha' : `${destination ?? 'Destino por definir'} ${year}`;
}

export const PRIORITY_NAMES: Record<string, string> = {
  alta: 'Alta',
  media: 'Media',
  baja: 'Baja',
};
