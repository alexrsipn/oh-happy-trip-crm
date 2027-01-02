// Volver a interpretar un envío que ya tiene lead, después de asignar una pregunta en «Campos».
//
// Solo llena columnas vacías (docs/decisiones.md): nunca toca estado, notas, prioridad, próximo
// contacto, motivo de pérdida ni respuestas, y un dato que ya tiene valor se queda. Así no pisa
// lo que alguien corrigió a mano, tampoco un dato que borró. No abre avisos: esos son de los envíos que llegan.

import { and, eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '../db/client';
import { leadEvents, leads } from '../db/schema';
import type { LeadField } from '../db/schema';
import {
  interpretSubmission,
  KEY_FIELDS,
  type InterpretContext,
  type LeadDraft,
} from './interpret';

export type RefillResult = 'filled' | 'unchanged' | 'conflict' | 'missing';

/** Columnas de cada campo; las de un mismo campo se llenan juntas. */
const COLUMNS: Record<LeadField, readonly (keyof LeadDraft)[]> = {
  name: ['name'],
  phone: ['phoneRaw', 'phoneE164'],
  email: ['email'],
  destination: ['destinationRaw', 'destinationId'],
  start_date: ['startDate'],
  end_date: ['endDate'],
  party_size: ['partySize'],
  budget: ['budgetRaw'],
  channel: ['channel'],
};

/** La columna que dice si el campo está vacío. */
const PRIMARY: Record<LeadField, keyof LeadDraft> = {
  name: 'name',
  phone: 'phoneRaw',
  email: 'email',
  destination: 'destinationRaw',
  start_date: 'startDate',
  end_date: 'endDate',
  party_size: 'partySize',
  budget: 'budgetRaw',
  channel: 'channel',
};

/** Columna SQL de cada campo, para contar y elegir los envíos que quedan por completar. */
export const FIELD_COLUMN: Record<LeadField, string> = {
  name: 'name',
  phone: 'phone_raw',
  email: 'email',
  destination: 'destination_raw',
  start_date: 'start_date',
  end_date: 'end_date',
  party_size: 'party_size',
  budget: 'budget_raw',
  channel: 'channel',
};

export async function refillLead(
  db: Db,
  leadId: string,
  submissionId: string,
  payload: unknown,
  context: InterpretContext,
  now: Date = new Date(),
): Promise<RefillResult> {
  const [current] = await db
    .select({
      name: leads.name,
      phoneRaw: leads.phoneRaw,
      phoneE164: leads.phoneE164,
      email: leads.email,
      destinationRaw: leads.destinationRaw,
      destinationId: leads.destinationId,
      startDate: leads.startDate,
      endDate: leads.endDate,
      partySize: leads.partySize,
      budgetRaw: leads.budgetRaw,
      channel: leads.channel,
      version: leads.version,
    })
    .from(leads)
    .where(eq(leads.id, leadId));
  if (!current) return 'missing';

  // Lo que alguien editó a mano se queda como lo dejó, también si lo dejó vacío. Se lee después del
  // lead: una edición entre las dos lecturas cambia la versión y el UPDATE no escribe.
  const edited = await db.all<{ field: string }>(
    sql`SELECT DISTINCT f.value AS field FROM lead_events e, json_each(e.data, '$.fields') f
         WHERE e.lead_id = ${leadId} AND e.type = 'lead_edited'`,
  );
  const byHand = new Set(edited.map((row) => row.field));

  const { lead: draft } = interpretSubmission(payload, context);
  const set: Partial<LeadDraft> = {};
  const filled: LeadField[] = [];
  for (const field of Object.keys(COLUMNS) as LeadField[]) {
    if (byHand.has(field)) continue;
    if (current[PRIMARY[field]] !== null || draft[PRIMARY[field]] === null) continue;
    for (const column of COLUMNS[field]) Object.assign(set, { [column]: draft[column] });
    filled.push(field);
  }
  if (filled.length === 0) return 'unchanged';

  const after = { ...current, ...set };
  const present: Record<(typeof KEY_FIELDS)[number], boolean> = {
    name: after.name !== null,
    phone: after.phoneRaw !== null,
    destination: after.destinationRaw !== null,
    start_date: after.startDate !== null,
  };
  const nowIso = now.toISOString();
  const statements: [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]] = [
    db
      .update(leads)
      .set({
        ...set,
        missingFields: KEY_FIELDS.filter((f) => !present[f]),
        updatedAt: nowIso,
        version: sql`${leads.version} + 1`,
      })
      .where(and(eq(leads.id, leadId), eq(leads.version, current.version))),
    // El evento solo se escribe si el lead cambió: misma versión nueva, mismo batch.
    db.insert(leadEvents).select(
      db
        .select({
          id: sql<string>`${crypto.randomUUID()}`.as('id'),
          leadId: leads.id,
          userId: sql<null>`NULL`.as('user_id'),
          type: sql<string>`'fields_filled'`.as('type'),
          fromStatus: sql<null>`NULL`.as('from_status'),
          toStatus: sql<null>`NULL`.as('to_status'),
          data: sql<string>`${JSON.stringify({ submissionId, fields: filled })}`.as('data'),
          createdAt: sql<string>`${nowIso}`.as('created_at'),
        })
        .from(leads)
        .where(and(eq(leads.id, leadId), eq(leads.version, current.version + 1))),
    ),
  ];
  const results: unknown[] = await db.batch(statements);
  const changes = (results[0] as { meta?: { changes?: number } } | undefined)?.meta?.changes ?? 0;
  return changes > 0 ? 'filled' : 'conflict';
}
