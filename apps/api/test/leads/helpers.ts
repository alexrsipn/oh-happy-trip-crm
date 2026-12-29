// Utilidades para las pruebas de interpretación. Todo parte del fixture con datos inventados.

import fixture from '../../../../fixtures/tally-ejemplo.json';
import seedSql from '../../seeds/staging-form-questions.sql?raw';
import { leadFields, type LeadField } from '../../src/db/schema';

export interface FixtureField {
  key: string;
  label: string;
  type: string;
  value: unknown;
  options?: { id: string; text: string; isOtherOption?: boolean; optionId?: string }[];
}

export interface FixturePayload {
  eventId: string;
  eventType: string;
  createdAt: string;
  data: { submissionId: string; formId: string; createdAt: string; fields: FixtureField[] };
}

/** Copia independiente del fixture, para alterarla en cada prueba. */
export function payload(): FixturePayload {
  const copy: FixturePayload = structuredClone(fixture);
  return copy;
}

export const FORM_ID = fixture.data.formId;

/** Asignaciones (llave → campo) del mismo archivo que se aplica en staging. */
export const seedAssignments: [string, LeadField][] = [
  ...seedSql.matchAll(/\('o9o2kb', '([^']+)', '(?:[^']|'')*', '[A-Z_]+', '([a-z_]+)'/g),
].map((m) => {
  const field = m[2] as LeadField;
  if (!leadFields.includes(field)) throw new Error(`Campo desconocido en el seed: ${field}`);
  return [m[1] ?? '', field];
});

export const questionFields = new Map(seedAssignments);

export function field(p: FixturePayload, key: string): FixtureField {
  const found = p.data.fields.find((f) => f.key === key);
  if (!found) throw new Error(`El fixture no tiene la pregunta ${key}`);
  return found;
}

export function keyFor(target: LeadField, index = 0): string {
  const key = seedAssignments.filter(([, f]) => f === target)[index]?.[0];
  if (!key) throw new Error(`Sin pregunta asignada a ${target}`);
  return key;
}

export function removeField(p: FixturePayload, key: string): void {
  p.data.fields = p.data.fields.filter((f) => f.key !== key);
}

export function withId(p: FixturePayload, submissionId: string): FixturePayload {
  p.data.submissionId = submissionId;
  return p;
}
