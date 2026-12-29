// Convierte un envío de Tally en lead, preguntas vistas, campos faltantes y avisos.
//
// Función pura: no toca la base, no genera ids ni lee la hora.
// Regla 2: cada pregunta se identifica por su `key` y su campo sale de `form_questions`.
// El texto de la pregunta se guarda para mostrarlo, nunca para buscarla.

import type { LeadAnswer, LeadField } from '../db/schema';
// Con extensión: scripts/import-sheet.ts carga este archivo directamente con Node.
import { normalizePhone } from './phone.ts';

/** Campos sin los cuales el lead queda incompleto (docs/decisiones.md). */
export const KEY_FIELDS = ['name', 'phone', 'destination', 'start_date'] as const;
type KeyField = (typeof KEY_FIELDS)[number];

const KEY_FIELD_NAMES: Record<KeyField, string> = {
  name: 'nombre',
  phone: 'teléfono',
  destination: 'destino',
  start_date: 'fecha de inicio',
};

export interface InterpretContext {
  formId: string | null;
  /** Llave de la pregunta → campo que alimenta, según form_questions. */
  questionFields: ReadonlyMap<string, LeadField>;
  destinations: readonly { id: string; formText: string }[];
}

export interface LeadDraft {
  name: string | null;
  phoneRaw: string | null;
  phoneE164: string | null;
  email: string | null;
  destinationRaw: string | null;
  destinationId: string | null;
  startDate: string | null;
  endDate: string | null;
  partySize: number | null;
  budgetRaw: string | null;
  channel: string | null;
}

export interface SeenQuestion {
  key: string;
  label: string;
  type: string;
}

export interface AlertDraft {
  dedupeKey: string;
  message: string;
}

export interface Interpretation {
  lead: LeadDraft;
  answers: LeadAnswer[];
  questions: SeenQuestion[];
  missingFields: KeyField[];
  alerts: AlertDraft[];
}

interface TallyOption {
  id: string;
  text: string;
}

interface TallyField {
  key: string;
  label: string;
  type: string;
  value: unknown;
  options: TallyOption[];
}

type AnswerValue = LeadAnswer['value'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function readOptions(value: unknown): TallyOption[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((option) =>
    isRecord(option) && typeof option['id'] === 'string' && typeof option['text'] === 'string'
      ? [{ id: option['id'], text: option['text'] }]
      : [],
  );
}

function readFields(payload: unknown): TallyField[] {
  if (!isRecord(payload) || !isRecord(payload['data'])) return [];
  const fields = payload['data']['fields'];
  if (!Array.isArray(fields)) return [];
  return fields.flatMap((field) => {
    if (!isRecord(field) || typeof field['key'] !== 'string' || field['key'] === '') return [];
    return [
      {
        key: field['key'],
        label: typeof field['label'] === 'string' ? field['label'] : '',
        type: typeof field['type'] === 'string' ? field['type'] : '',
        value: field['value'],
        options: readOptions(field['options']),
      },
    ];
  });
}

/**
 * Llaves de los booleanos que Tally agrega por cada opción de un grupo de casillas:
 * `<llave del grupo>_<id de la opción>`. Se reconocen por esa forma, no por su texto.
 */
function perOptionKeys(fields: readonly TallyField[]): Set<string> {
  const keys = new Set<string>();
  for (const field of fields) {
    if (field.type !== 'CHECKBOXES') continue;
    for (const option of field.options) keys.add(`${field.key}_${option.id}`);
  }
  return keys;
}

/** Valor legible: ids de opción traducidos con la lista del propio envío. */
function toAnswerValue(field: TallyField): AnswerValue {
  const { value } = field;
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value.trim() === '' ? null : value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    const items = value.flatMap((item): string[] => {
      if (typeof item === 'string') {
        // Un valor sin opción que le corresponda (por ejemplo, el texto de "Otro") queda tal cual.
        const option = field.options.find((o) => o.id === item);
        return [option ? option.text : item];
      }
      if (typeof item === 'number' || typeof item === 'boolean') return [String(item)];
      if (isRecord(item) && typeof item['name'] === 'string') return [item['name']];
      return item === null || item === undefined ? [] : [JSON.stringify(item)];
    });
    return items.length > 0 ? items : null;
  }
  return JSON.stringify(value);
}

function asText(value: AnswerValue): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.join(', ');
  return null;
}

/** YYYY-MM-DD existente en el calendario, sin pasar por Date. */
export function parseTripDate(value: string | null): string | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const [, y, m, d] = match.map(Number) as [number, number, number, number];
  if (m < 1 || m > 12 || d < 1) return null;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1] ?? 0;
  return d <= daysInMonth ? value.trim() : null;
}

export function parsePartySize(value: AnswerValue): number | null {
  if (typeof value === 'number') return Number.isInteger(value) && value > 0 ? value : null;
  if (typeof value === 'string' && /^\d{1,4}$/.test(value.trim())) {
    const n = Number(value.trim());
    return n > 0 ? n : null;
  }
  return null;
}

export function parseEmail(value: string | null): string | null {
  if (!value) return null;
  const email = value.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export function interpretSubmission(payload: unknown, context: InterpretContext): Interpretation {
  const fields = readFields(payload);
  const derived = perOptionKeys(fields);
  const questionFields = fields.filter((field) => !derived.has(field.key));

  const questions: SeenQuestion[] = [];
  const answers: LeadAnswer[] = [];
  /** Primer valor con respuesta para cada campo, en el orden del formulario. */
  const firstValue = new Map<LeadField, AnswerValue>();
  const mappedFields = new Set<LeadField>();
  const seenKeys = new Set<string>();

  for (const field of questionFields) {
    if (seenKeys.has(field.key)) continue;
    seenKeys.add(field.key);
    questions.push({ key: field.key, label: field.label, type: field.type });

    const value = toAnswerValue(field);
    if (value !== null) {
      answers.push({ key: field.key, label: field.label, type: field.type, value });
    }

    const target = context.questionFields.get(field.key);
    if (!target) continue;
    mappedFields.add(target);
    if (value !== null && !firstValue.has(target)) firstValue.set(target, value);
  }

  const text = (field: LeadField): string | null => asText(firstValue.get(field) ?? null);

  const phoneRaw = text('phone');
  const destinationRaw = text('destination');
  const destinationId =
    context.destinations.find((d) => destinationRaw !== null && d.formText === destinationRaw)
      ?.id ?? null;

  const lead: LeadDraft = {
    name: text('name'),
    phoneRaw,
    phoneE164: normalizePhone(phoneRaw),
    email: parseEmail(text('email')),
    destinationRaw,
    destinationId,
    startDate: parseTripDate(text('start_date')),
    endDate: parseTripDate(text('end_date')),
    partySize: parsePartySize(firstValue.get('party_size') ?? null),
    budgetRaw: text('budget'),
    channel: text('channel'),
  };

  const present: Record<KeyField, boolean> = {
    name: lead.name !== null,
    phone: lead.phoneRaw !== null,
    destination: lead.destinationRaw !== null,
    start_date: lead.startDate !== null,
  };
  const missingFields = KEY_FIELDS.filter((field) => !present[field]);

  const alerts: AlertDraft[] = [];
  const formLabel = context.formId ?? 'sin-id';
  for (const field of KEY_FIELDS) {
    if (mappedFields.has(field)) continue;
    alerts.push({
      dedupeKey: `unmapped_field:${formLabel}:${field}`,
      message: `El formulario ${formLabel} no tiene una pregunta asignada a «${KEY_FIELD_NAMES[field]}». Asígnala en Campos.`,
    });
  }
  if (destinationRaw !== null && destinationId === null) {
    alerts.push({
      dedupeKey: `unknown_destination:${destinationRaw}`,
      message: `Destino sin catálogo: «${destinationRaw}». Agrégalo a destinos o corrige la opción en Tally.`,
    });
  }

  return { lead, answers, questions, missingFields, alerts };
}
