// Importación de la hoja con CSV inventados (fixtures/sheet-*-ejemplo.csv), que llevan los
// mismos encabezados que la hoja real.

import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import seguimientoCsv from '../../../../fixtures/sheet-seguimiento-ejemplo.csv?raw';
import tallyCsv from '../../../../fixtures/sheet-tally-ejemplo.csv?raw';
import type { LeadAnswer } from '../../src/db/schema';
import { setMode, snapshot } from '../mode/helpers';
import { readTable, type CsvTable } from '../../src/import/csv';
import {
  buildImportSql,
  formatErrors,
  formatSummary,
  joinSheets,
  sheetInstantToIso,
  sheetPhoneToE164,
  summarize,
  type Destination,
  type ExistingLead,
  type ImportRow,
} from '../../src/import/sheet';

const NOW = '2026-12-29T18:00:00.000Z';
let destinations: Destination[] = [];

beforeEach(async () => {
  await setMode('hoja');
  await env.DB.batch(
    ['lead_events', 'submissions', 'leads', 'system_alerts'].map((t) =>
      env.DB.prepare(`DELETE FROM ${t}`),
    ),
  );
  const { results } = await env.DB.prepare('SELECT id, form_text FROM destinations').all<{
    id: string;
    form_text: string;
  }>();
  destinations = results.map((d) => ({ id: d.id, formText: d.form_text }));
});

const tables = () => ({ tally: readTable(tallyCsv), seguimiento: readTable(seguimientoCsv) });

function join(t: { tally: CsvTable; seguimiento: CsvTable } = tables()) {
  return joinSheets(t.tally, t.seguimiento, destinations);
}

function rowsOk(): ImportRow[] {
  const { rows, errors } = join();
  expect(errors).toEqual([]);
  return rows;
}

const byId = (rows: ImportRow[], id: string) => {
  const row = rows.find((r) => r.submissionId === id);
  if (!row) throw new Error(`sin fila ${id}`);
  return row;
};

async function apply(rows: readonly ImportRow[], now = NOW) {
  await env.DB.batch(buildImportSql(rows, now).map((s) => env.DB.prepare(s)));
}

const count = async (sql: string) =>
  (await env.DB.prepare(`SELECT count(*) AS n FROM ${sql}`).first<{ n: number }>())?.n ?? 0;

async function statusTotals(): Promise<Record<string, number>> {
  const { results } = await env.DB.prepare(
    'SELECT status, count(*) AS n FROM leads GROUP BY status',
  ).all<{ status: string; n: number }>();
  return Object.fromEntries(results.map((r) => [r.status, r.n]));
}

/** Cambia una celda del CSV de Seguimiento para la fila con ese ID interno. */
function withTracking(id: string, column: string, value: string) {
  const t = tables();
  const row = t.seguimiento.rows.find((r) => r.values['ID interno'] === id);
  if (!row) throw new Error(id);
  row.values[column] = value;
  return t;
}

describe('unir las dos pestañas', () => {
  it('une las 8 filas por Submission ID y convierte los estados', () => {
    const rows = rowsOk();
    expect(rows.map((r) => [r.submissionId, r.status])).toEqual([
      ['ejem001', 'nuevo'],
      ['ejem002', 'contactado'],
      ['ejem003', 'cotizacion_enviada'],
      ['ejem004', 'cotizacion_enviada'],
      ['ejem005', 'reservado'],
      ['ejem006', 'perdido'],
      ['ejem007', 'contactado'],
      ['ejem008', 'nuevo'],
    ]);
  });

  it('el lead usa el mismo id que el webhook y la fecha del envío', () => {
    const row = byId(rowsOk(), 'ejem001');
    expect(row.leadId).toBe('tally_ejem001');
    expect(row.submittedAt).toBe('2026-11-02T15:04:05.000Z');
  });

  it('llena los campos, y Seguimiento gana cuando tiene dato', () => {
    const rows = rowsOk();
    expect(byId(rows, 'ejem001').lead).toEqual({
      name: 'Ana Prueba',
      phoneRaw: '525511112222',
      phoneE164: '+525511112222',
      email: 'ana@example.com',
      destinationRaw: 'Disneyland, CA',
      destinationId: 'disneyland',
      startDate: '2027-03-10',
      endDate: '2027-03-15',
      partySize: 4,
      budgetRaw: '2000 a 3000 dólares',
      channel: 'TikTok',
    });
    // En Tally el presupuesto viene vacío; en Seguimiento, no.
    expect(byId(rows, 'ejem003').lead.budgetRaw).toBe('1500 dólares (solo una persona)');
    expect(byId(rows, 'ejem002').lead).toMatchObject({
      phoneE164: '+14155550100',
      email: 'beto@example.com',
    });
  });

  it('notas y prioridad manual de Seguimiento', () => {
    const row = byId(rowsOk(), 'ejem002');
    expect(row.notes).toBe('Llamar después de las 6.\nPrefiere WhatsApp.');
    expect(row.priority).toBe('alta');
    expect(byId(rowsOk(), 'ejem001').priority).toBeNull();
  });

  it('datos que no se entienden se conservan como texto y se marcan los campos clave', () => {
    const row = byId(rowsOk(), 'ejem007');
    expect(row.lead).toMatchObject({
      phoneRaw: '12345',
      phoneE164: null,
      email: null,
      startDate: null,
      partySize: null,
    });
    expect(row.missingFields).toEqual(['start_date']);
    expect(row.answers).toContainEqual({
      key: null,
      label: 'cantidadPersonas',
      type: 'SHEET',
      value: 'cinco',
    });
  });

  it('destino fuera del catálogo: texto sin destination_id', () => {
    expect(byId(rowsOk(), 'ejem006').lead).toMatchObject({
      destinationRaw: 'Six Flags México',
      destinationId: null,
    });
  });

  it('las respuestas llevan key null, el encabezado como texto y omiten casillas por opción y vacíos', () => {
    const row = byId(rowsOk(), 'ejem001');
    const labels = row.answers.map((a) => a.label);
    expect(labels).toContain('serviciosAdicionalesDisneyland');
    expect(labels.some((l) => l.startsWith('serviciosAdicionalesDisneyland ('))).toBe(false);
    expect(labels).not.toContain('Submission ID');
    expect(labels).not.toContain('Submitted at');
    expect(labels).not.toContain('nacionalidad');
    expect(row.answers.every((a) => a.key === null && a.type === 'SHEET' && a.value !== '')).toBe(
      true,
    );
    expect(row.answers.find((a) => a.label === 'edadesViajeros')?.value).toBe('38 y 36\n8 y 5');
    expect(row.answers.find((a) => a.label === 'detallesExtra')?.value).toBe(
      'Quiere "Halloween" en el parque',
    );
  });
});

describe('errores: la importación se detiene sin escribir', () => {
  it('estado desconocido', () => {
    const { errors } = join(withTracking('ejem002', 'Estado', 'Por cotizar'));
    expect(errors).toEqual([
      expect.objectContaining({
        sheet: 'Tally(ReadOnly)',
        submissionId: 'ejem002',
        message: 'estado desconocido en Seguimiento: «Por cotizar»',
      }),
    ]);
  });

  it('prioridad manual desconocida', () => {
    const { errors } = join(withTracking('ejem002', 'Prioridad manual', 'Urgente'));
    expect(errors[0]?.message).toMatch(/prioridad manual desconocida/);
  });

  it('una fila sin pareja en la otra pestaña', () => {
    const t = tables();
    t.seguimiento.rows = t.seguimiento.rows.filter((r) => r.values['ID interno'] !== 'ejem004');
    const extra = t.seguimiento.rows[0];
    if (extra)
      t.seguimiento.rows.push({
        rowNumber: 99,
        values: { ...extra.values, 'ID interno': 'huerfano' },
      });
    const { errors } = join(t);
    expect(errors.map((e) => [e.sheet, e.submissionId, e.message])).toEqual([
      ['Tally(ReadOnly)', 'ejem004', 'no aparece en Seguimiento'],
      ['Seguimiento', 'huerfano', 'no aparece en Tally(ReadOnly)'],
    ]);
  });

  it('un Submission ID repetido', () => {
    const t = tables();
    const first = t.tally.rows[0];
    if (first) t.tally.rows.push({ rowNumber: 10, values: { ...first.values } });
    expect(join(t).errors.map((e) => e.message)).toEqual(['Submission ID repetido']);
  });

  it('una columna esperada que ya no existe', () => {
    const t = tables();
    t.seguimiento.headers = t.seguimiento.headers.filter((h) => h !== 'Estado');
    expect(join(t).errors).toEqual([
      expect.objectContaining({ sheet: 'Seguimiento', message: 'faltan columnas: Estado' }),
    ]);
  });

  it('los mensajes no llevan nombres ni teléfonos', () => {
    const { errors } = join(withTracking('ejem002', 'Estado', 'X'));
    const text = formatErrors(errors);
    expect(text).toContain('ejem002');
    expect(text).not.toContain('Beto');
    expect(text).not.toContain('4155550100');
  });
});

describe('escribir en la base', () => {
  it('los totales por estado coinciden con la hoja', async () => {
    const rows = rowsOk();
    await apply(rows);

    expect(await statusTotals()).toEqual(summarize(rows, new Map()).byStatus);
    expect(await statusTotals()).toEqual({
      nuevo: 2,
      contactado: 2,
      cotizacion_enviada: 2,
      reservado: 1,
      perdido: 1,
    });
    expect(await count("leads WHERE origin = 'import'")).toBe(8);
    expect(await count("lead_events WHERE type = 'imported'")).toBe(8);
    expect(await count("submissions WHERE source = 'sheet' AND lead_id IS NOT NULL")).toBe(8);
  });

  it('guarda el lead con fechas del envío, respuestas y aviso del destino desconocido', async () => {
    await apply(rowsOk());
    const lead = await env.DB.prepare("SELECT * FROM leads WHERE id = 'tally_ejem002'").first();
    expect(lead).toMatchObject({
      origin: 'import',
      status: 'contactado',
      priority: 'alta',
      notes: 'Llamar después de las 6.\nPrefiere WhatsApp.',
      created_at: '2026-11-03T09:00:00.000Z',
      status_changed_at: '2026-11-03T09:00:00.000Z',
      updated_at: NOW,
      version: 1,
    });
    const answers = JSON.parse(String(lead?.['answers'])) as LeadAnswer[];
    expect(answers.every((a) => a.key === null)).toBe(true);
    const alerts = await env.DB.prepare('SELECT dedupe_key FROM system_alerts').all();
    expect(alerts.results).toEqual([{ dedupe_key: 'unknown_destination:Six Flags México' }]);
  });

  it('una segunda corrida no crea leads, eventos, envíos ni avisos', async () => {
    const rows = rowsOk();
    await apply(rows);
    const before = await Promise.all(
      ['leads', 'lead_events', 'submissions', 'system_alerts'].map((t) => count(t)),
    );

    await apply(rows, '2026-12-30T10:00:00.000Z');

    expect(
      await Promise.all(
        ['leads', 'lead_events', 'submissions', 'system_alerts'].map((t) => count(t)),
      ),
    ).toEqual(before);
    expect(await count("leads WHERE updated_at != '2026-12-29T18:00:00.000Z'")).toBe(0);
  });

  it('al volver a correrla, actualiza estado (con su evento), notas y prioridad', async () => {
    await apply(rowsOk());
    const t = withTracking('ejem002', 'Estado', 'Cotización enviada');
    const row = t.seguimiento.rows.find((r) => r.values['ID interno'] === 'ejem002');
    if (row) {
      row.values['Notas internas'] = 'Ya tiene cotización';
      row.values['Prioridad manual'] = '';
    }
    const later = '2026-12-30T10:00:00.000Z';
    const { rows } = join(t);

    const existing = new Map<string, ExistingLead>([
      [
        'tally_ejem002',
        {
          status: 'contactado',
          notes: 'Llamar después de las 6.\nPrefiere WhatsApp.',
          priority: 'alta',
        },
      ],
    ]);
    expect(summarize(rows, existing)).toMatchObject({
      created: 7,
      existing: 1,
      statusChanges: 1,
      notesOrPriorityChanges: 1,
    });

    await apply(rows, later);

    const lead = await env.DB.prepare(
      "SELECT status, status_changed_at, notes, priority, version, name FROM leads WHERE id = 'tally_ejem002'",
    ).first();
    expect(lead).toEqual({
      status: 'cotizacion_enviada',
      status_changed_at: later,
      notes: 'Ya tiene cotización',
      priority: null,
      version: 3,
      name: 'Beto Ejemplo',
    });
    const events = await env.DB.prepare(
      "SELECT type, from_status, to_status FROM lead_events WHERE lead_id = 'tally_ejem002' ORDER BY created_at",
    ).all();
    expect(events.results).toEqual([
      { type: 'imported', from_status: null, to_status: 'contactado' },
      { type: 'status_changed', from_status: 'contactado', to_status: 'cotizacion_enviada' },
    ]);
  });

  it('un lead que llegó por webhook solo cambia estado, notas y prioridad', async () => {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO leads (id, origin, name, status, status_changed_at, answers, created_at, updated_at)
         VALUES ('tally_ejem003', 'form', 'Nombre del formulario', 'nuevo', '2026-11-04T18:30:00.000Z',
                 '[{"key":"question_x","label":"nombre","type":"INPUT_TEXT","value":"Nombre del formulario"}]',
                 '2026-11-04T18:30:00.000Z', '2026-11-04T18:30:00.000Z')`,
      ),
      env.DB.prepare(
        `INSERT INTO submissions (id, source, form_id, submitted_at, received_at, payload, lead_id)
         VALUES ('ejem003', 'tally', 'form-real', '2026-11-04T18:30:00.000Z', '2026-11-04T18:30:01.000Z', '{}', 'tally_ejem003')`,
      ),
      env.DB.prepare(
        `INSERT INTO lead_events (id, lead_id, type, to_status, created_at)
         VALUES ('evento-webhook', 'tally_ejem003', 'created', 'nuevo', '2026-11-04T18:30:01.000Z')`,
      ),
    ]);

    await apply(rowsOk());

    const lead = await env.DB.prepare(
      "SELECT origin, name, status, priority, json_extract(answers, '$[0].key') AS key FROM leads WHERE id = 'tally_ejem003'",
    ).first();
    expect(lead).toEqual({
      origin: 'form',
      name: 'Nombre del formulario',
      status: 'cotizacion_enviada',
      priority: 'media',
      key: 'question_x',
    });
    expect(
      await env.DB.prepare(
        "SELECT source, form_id, lead_id FROM submissions WHERE id = 'ejem003'",
      ).first(),
    ).toEqual({ source: 'tally', form_id: 'form-real', lead_id: 'tally_ejem003' });
    const events = await env.DB.prepare(
      "SELECT type, from_status, to_status FROM lead_events WHERE lead_id = 'tally_ejem003' ORDER BY created_at",
    ).all();
    expect(events.results).toEqual([
      { type: 'created', from_status: null, to_status: 'nuevo' },
      { type: 'status_changed', from_status: 'nuevo', to_status: 'cotizacion_enviada' },
    ]);
  });

  it('textos con comillas simples y caracteres raros no rompen el SQL', async () => {
    const t = withTracking(
      'ejem001',
      'Notas internas',
      "O'Hara dijo: '); DROP TABLE leads; --\u0000",
    );
    await apply(join(t).rows);
    const lead = await env.DB.prepare("SELECT notes FROM leads WHERE id = 'tally_ejem001'").first();
    expect(lead).toEqual({ notes: "O'Hara dijo: '); DROP TABLE leads; --" });
  });
});

describe('modo de trabajo (fase 2, tarea 1)', () => {
  const tables = ['leads', 'lead_events', 'submissions', 'system_alerts'];
  const all = async () =>
    JSON.stringify([
      await snapshot(),
      (await env.DB.prepare('SELECT * FROM system_alerts ORDER BY id').all()).results,
    ]);

  it('cada sentencia lleva la condición del modo hoja', () => {
    for (const statement of buildImportSql(rowsOk(), NOW))
      expect(statement).toContain("work_mode = 'hoja'");
  });

  it('en modo app, la primera corrida no escribe nada', async () => {
    await setMode('app');
    await apply(rowsOk());
    for (const t of tables) expect(await count(t), t).toBe(0);
  });

  it('en modo app, repetirla no pisa estado, notas ni prioridad de lo que ya existe', async () => {
    await apply(rowsOk());
    // Andy ya trabaja en la app: cambió estado y notas de un lead importado.
    await env.DB.prepare(
      "UPDATE leads SET status = 'reservado', notes = 'Trabajo de Andy', version = version + 1 WHERE id = 'tally_ejem002'",
    ).run();
    await setMode('app');
    const before = await all();

    await apply(rowsOk(), '2026-12-30T10:00:00.000Z');

    expect(await all()).toBe(before);
  });

  it('sin la fila de ajustes tampoco escribe', async () => {
    await env.DB.prepare('DELETE FROM app_settings').run();
    try {
      await apply(rowsOk());
      for (const t of tables) expect(await count(t), t).toBe(0);
    } finally {
      await env.DB.prepare(
        "INSERT INTO app_settings (id, work_mode, work_mode_changed_at) VALUES ('settings', 'hoja', '2026-12-30T12:00:00.000Z')",
      ).run();
    }
  });
});

describe('resumen', () => {
  it('solo totales: ningún nombre, teléfono ni correo', () => {
    const rows = rowsOk();
    const text = formatSummary(summarize(rows, new Map()));
    expect(text).toContain('Filas unidas por Submission ID: 8');
    expect(text).toContain('Leads nuevos: 8; ya existentes: 0');
    expect(text).toContain('Destinos fuera del catálogo: Six Flags México');
    expect(text).toContain('Teléfonos sin normalizar (se conserva el original): 1');
    for (const r of rows) {
      for (const secret of [r.lead.name, r.lead.phoneRaw, r.lead.email].filter(Boolean)) {
        expect(text).not.toContain(secret);
      }
    }
  });
});

describe('formatos de la hoja', () => {
  it('Submitted at: UTC por omisión; otra zona con su diferencia', () => {
    expect(sheetInstantToIso('2026-12-29 05:41:55')).toBe('2026-12-29T05:41:55.000Z');
    expect(sheetInstantToIso('2026-12-28 23:41:55', 'America/Mexico_City')).toBe(
      '2026-12-29T05:41:55.000Z',
    );
    for (const bad of [
      '2026-02-30 10:00:00',
      '2026-12-29',
      '29/12/2026 10:00:00',
      '2026-12-29 24:00:00',
    ]) {
      expect(sheetInstantToIso(bad)).toBeNull();
    }
  });

  it('teléfonos sin +', () => {
    expect(sheetPhoneToE164('525511112222')).toBe('+525511112222');
    expect(sheetPhoneToE164('5215511112222')).toBe('+525511112222');
    expect(sheetPhoneToE164('5511112222')).toBe('+525511112222');
    expect(sheetPhoneToE164('5491122334455')).toBe('+5491122334455');
    expect(sheetPhoneToE164('+34612345678')).toBe('+34612345678');
    expect(sheetPhoneToE164('12345')).toBeNull();
  });
});
