// Ida y vuelta con Drizzle sobre la base de pruebas. Todos los datos son inventados.

import { env } from 'cloudflare:workers';
import { asc, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createDb } from '../src/db/client';
import { destinations, leads, leadStatuses, passkeys, users } from '../src/db/schema';

const db = createDb(env.DB);
const now = '2026-12-28T18:00:00.000Z';

/** Mensaje original de D1. Drizzle lo envuelve en un error que incluye los parámetros. */
async function d1ErrorMessage(query: Promise<unknown>): Promise<string> {
  try {
    await query;
  } catch (error) {
    const cause = error instanceof Error ? error.cause : undefined;
    return cause instanceof Error ? cause.message : String(error);
  }
  throw new Error('La consulta no falló');
}

describe('catálogos iniciales', () => {
  it('tiene los 7 estados en orden', async () => {
    const rows = await db.select().from(leadStatuses).orderBy(asc(leadStatuses.position));

    expect(rows.map((r) => r.id)).toEqual([
      'nuevo',
      'contactado',
      'por_cotizar',
      'cotizacion_enviada',
      'reservado',
      'en_espera',
      'perdido',
    ]);
  });

  it('tiene los 9 destinos', async () => {
    const rows = await db.select().from(destinations);

    expect(rows).toHaveLength(9);
    expect(rows.find((r) => r.id === 'xcaret')).toEqual({
      id: 'xcaret',
      formText: 'Hoteles Xcaret',
      category: 'playas',
    });
  });
});

describe('leads', () => {
  it('guarda y lee un lead con sus respuestas en JSON', async () => {
    await db.insert(leads).values({
      id: 'lead_test_1',
      origin: 'form',
      name: 'Persona de Prueba',
      destinationRaw: 'Hoteles Xcaret',
      destinationId: 'xcaret',
      startDate: '2027-03-01',
      answers: [
        { key: 'question_abc', label: '¿Cuántas personas viajan?', type: 'INPUT_TEXT', value: '5' },
        {
          key: 'question_def',
          label: '¿Cuáles parques te gustaría conocer?',
          type: 'CHECKBOXES',
          value: ['Epcot', 'Magic Kingdom'],
        },
      ],
      missingFields: ['phone'],
      statusChangedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    const [lead] = await db.select().from(leads).where(eq(leads.id, 'lead_test_1'));

    expect(lead).toMatchObject({
      status: 'nuevo',
      notes: '',
      version: 1,
      startDate: '2027-03-01',
      missingFields: ['phone'],
    });
    expect(lead?.answers[1]?.value).toEqual(['Epcot', 'Magic Kingdom']);
  });

  it('la base rechaza un estado que no existe', async () => {
    const message = await d1ErrorMessage(
      db.insert(leads).values({
        id: 'lead_test_2',
        origin: 'manual',
        status: 'inventado',
        statusChangedAt: now,
        createdAt: now,
        updatedAt: now,
      }),
    );

    expect(message).toMatch(/FOREIGN KEY constraint failed/i);
  });
});

describe('passkeys', () => {
  it('guarda la llave pública como bytes', async () => {
    const publicKey = new Uint8Array([1, 2, 3, 250]);
    await db.insert(users).values({
      id: 'user_test_1',
      name: 'Usuaria de Prueba',
      email: 'prueba@example.com',
      role: 'owner',
      createdAt: now,
    });
    await db.insert(passkeys).values({
      credentialId: 'cred_test_1',
      userId: 'user_test_1',
      publicKey,
      transports: ['internal'],
      createdAt: now,
    });

    const [row] = await db.select().from(passkeys).where(eq(passkeys.credentialId, 'cred_test_1'));

    expect(row?.publicKey).toEqual(publicKey);
    expect(row?.transports).toEqual(['internal']);
    expect(row?.counter).toBe(0);
  });

  it('el correo no distingue mayúsculas', async () => {
    const message = await d1ErrorMessage(
      db.insert(users).values({
        id: 'user_test_2',
        name: 'Otra',
        email: 'PRUEBA@example.com',
        role: 'admin',
        createdAt: now,
      }),
    );

    expect(message).toMatch(/UNIQUE constraint failed: users\.email/i);
  });
});
