// Genera leads inventados para probar la lista y el detalle (aceptación de la tarea 8).
//
//   npm run fake-leads -w @oht/api -- --count 1000 --out /ruta/fake-leads.sql
//
// Solo escribe un archivo SQL; no toca ninguna base. Para aplicarlo:
//   npx wrangler d1 execute DB --local --persist-to <carpeta> --file <archivo>   (base aparte)
//   npx wrangler d1 execute DB --env staging --remote --file <archivo>          (con aprobación)
// Nunca en producción ni en la base local con los datos reales de la hoja. Los ids empiezan
// con `fake_`, así que se borran con `DELETE FROM leads WHERE id LIKE 'fake\_%' ESCAPE '\'`
// (lead_events se borra en cascada).

import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    count: { type: 'string', default: '1000' },
    out: { type: 'string' },
    seed: { type: 'string', default: '8' },
  },
});

const count = Number(values.count);
if (!Number.isInteger(count) || count < 1 || count > 5000) {
  console.error('--count: entre 1 y 5000');
  process.exit(1);
}
if (!values.out) {
  console.error('--out: archivo SQL de salida');
  process.exit(1);
}

// Generador con semilla: el mismo archivo cada vez.
let state = Number(values.seed) >>> 0 || 1;
function random(): number {
  state ^= state << 13;
  state ^= state >>> 17;
  state ^= state << 5;
  return (state >>> 0) / 4_294_967_296;
}
function pick<T>(list: readonly T[]): T {
  return list[Math.floor(random() * list.length)] as T;
}

// Nombres comunes combinados al azar: no corresponden a ninguna clienta real.
const FIRST = [
  'Mariana',
  'Jorge',
  'Paola',
  'Luis',
  'Fernanda',
  'Daniela',
  'Ricardo',
  'Sofía',
  'Andrea',
  'Valeria',
  'Carlos',
  'Ximena',
  'Diego',
  'Natalia',
  'Omar',
  'Camila',
  'Héctor',
  'Renata',
  'José',
  'María',
  'Ángel',
  'Lucía',
  'Iván',
  'Regina',
  'Emilio',
  'Abril',
];
const LAST = [
  'Torres',
  'Salas',
  'Ríos',
  'Medina',
  'Cruz',
  'Peña',
  'Núñez',
  'Herrera',
  'Gómez',
  'Ortiz',
  'Vega',
  'Lara',
  'Aguilar',
  'Campos',
  'Fuentes',
  'Duarte',
  'Lozano',
  'Silva',
  'Ibáñez',
  'Muñoz',
];
const DESTINATIONS = [
  'Disneyland, CA',
  'Universal Studios Hollywood',
  'Disney World, FL',
  'Universal Studios Florida',
  'Disneyland y Universal Studios Hollywood',
  'Disney World y Universal Studios Florida',
  'Disney Cruise',
  'Hoteles Xcaret',
  'Hotel Nickelodeon Riviera Maya',
];
const BUDGETS = [
  'De 3,000 a 5,000 USD',
  'De 5,000 a 7,000 USD',
  'Más de 7,000 USD',
  'Por confirmar',
];
const CHANNELS = ['TikTok', 'Instagram', 'Facebook', 'Algún conocido'];
// Peso aproximado de cada estado en la operación real.
const STATUSES = [
  ...Array<string>(30).fill('nuevo'),
  ...Array<string>(20).fill('contactado'),
  ...Array<string>(12).fill('por_cotizar'),
  ...Array<string>(14).fill('cotizacion_enviada'),
  ...Array<string>(8).fill('reservado'),
  ...Array<string>(6).fill('en_espera'),
  ...Array<string>(10).fill('perdido'),
];

const sql = (v: string | number | null) =>
  v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replace(/'/g, "''")}'`;
const day = (d: Date) => d.toISOString().slice(0, 10);

const now = Date.UTC(2026, 11, 29, 18, 0, 0);
const lines: string[] = [];
for (let i = 0; i < count; i++) {
  const id = `fake_${String(i + 1).padStart(6, '0')}`;
  const created = new Date(now - Math.floor(random() * 400 * 86_400_000));
  const start = new Date(created.getTime() + (30 + Math.floor(random() * 500)) * 86_400_000);
  const end = new Date(start.getTime() + (3 + Math.floor(random() * 6)) * 86_400_000);
  const name = `${pick(FIRST)} ${pick(LAST)} ${pick(LAST)}`;
  const phone = `55 5555 ${String(1000 + i).slice(-4)}`;
  const status = pick(STATUSES);
  const datesKnown = random() > 0.1;
  const answers = JSON.stringify([
    {
      key: null,
      label: '¿Cuenta con visa y pasaporte vigentes?',
      type: 'SHEET',
      value: pick(['Sí', 'En trámite', 'No']),
    },
    { key: null, label: 'Edades de los viajeros', type: 'SHEET', value: '38, 36, 10 y 7 años' },
    {
      key: null,
      label: 'Servicios adicionales',
      type: 'SHEET',
      value: ['Entradas a parques', 'Plan de alimentos'],
    },
  ]);
  const createdAt = created.toISOString();
  lines.push(
    `INSERT INTO leads (id, origin, name, phone_raw, phone_e164, email, destination_raw, start_date, end_date, party_size, budget_raw, channel, status, status_changed_at, notes, lost_reason, answers, missing_fields, created_at, updated_at) VALUES (${[
      sql(id),
      sql('form'),
      sql(name),
      sql(phone),
      sql(`+52${phone.replace(/\D/g, '')}`),
      random() > 0.2 ? sql(`cliente${String(i + 1)}@example.com`) : 'NULL',
      sql(pick(DESTINATIONS)),
      datesKnown ? sql(day(start)) : 'NULL',
      datesKnown ? sql(day(end)) : 'NULL',
      sql(2 + Math.floor(random() * 5)),
      sql(pick(BUDGETS)),
      sql(pick(CHANNELS)),
      sql(status),
      sql(createdAt),
      sql(random() > 0.7 ? 'Nota inventada para la prueba.' : ''),
      status === 'perdido'
        ? sql(pick(['No respondió', 'Presupuesto', 'Eligió otra agencia']))
        : 'NULL',
      sql(answers),
      sql(random() > 0.8 ? '["email"]' : '[]'),
      sql(createdAt),
      sql(createdAt),
    ].join(', ')});`,
    `INSERT INTO lead_events (id, lead_id, type, to_status, created_at) VALUES (${sql(`${id}_e1`)}, ${sql(id)}, 'created', 'nuevo', ${sql(createdAt)});`,
  );
  if (status !== 'nuevo') {
    lines.push(
      `INSERT INTO lead_events (id, lead_id, type, from_status, to_status, created_at) VALUES (${sql(`${id}_e2`)}, ${sql(id)}, 'status_changed', 'nuevo', ${sql(status)}, ${sql(createdAt)});`,
    );
  }
}

writeFileSync(values.out, `${lines.join('\n')}\n`);
console.log(`${String(count)} leads inventados en ${values.out}`);
