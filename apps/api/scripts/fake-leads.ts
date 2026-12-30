// Genera leads inventados para probar la lista y el detalle (aceptación de la tarea 8).
//
//   npm run fake-leads -w @oht/api -- --count 1000 --out /ruta/fake-leads.sql
//
// Solo escribe un archivo SQL; no toca ninguna base. Para aplicarlo:
//   npx wrangler d1 execute DB --config wrangler.jsonc --local --persist-to <carpeta> --file <archivo>
//   npx wrangler d1 execute DB --config wrangler.jsonc --env staging --remote --file <archivo>
// Nunca en producción ni en la base local con los datos reales de la hoja. Los ids empiezan
// con `fake_`, así que se borran con `DELETE FROM leads WHERE id LIKE 'fake\_%' ESCAPE '\'`
// (lead_events se borra en cascada). Los datos salen de packages/shared/src/fake-leads.ts,
// los mismos que usa el modo demo de la web.

import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { fakeLeads } from '../../../packages/shared/src/fake-leads.ts';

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

const sql = (v: string | number | null) =>
  v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replace(/'/g, "''")}'`;

const lines: string[] = [];
for (const lead of fakeLeads(count, Number(values.seed))) {
  lines.push(
    `INSERT INTO leads (id, origin, name, phone_raw, phone_e164, email, destination_raw, start_date, end_date, party_size, budget_raw, channel, status, status_changed_at, notes, lost_reason, answers, missing_fields, created_at, updated_at) VALUES (${[
      sql(lead.id),
      sql('form'),
      sql(lead.name),
      sql(lead.phone),
      sql(lead.phoneE164),
      sql(lead.email),
      sql(lead.destination),
      sql(lead.startDate),
      sql(lead.endDate),
      sql(lead.partySize),
      sql(lead.budget),
      sql(lead.channel),
      sql(lead.status),
      sql(lead.createdAt),
      sql(lead.notes),
      sql(lead.lostReason),
      sql(JSON.stringify(lead.answers)),
      sql(JSON.stringify(lead.missingFields)),
      sql(lead.createdAt),
      sql(lead.createdAt),
    ].join(', ')});`,
  );
  for (const event of lead.events) {
    lines.push(
      event.fromStatus === null
        ? `INSERT INTO lead_events (id, lead_id, type, to_status, created_at) VALUES (${sql(event.id)}, ${sql(lead.id)}, ${sql(event.type)}, ${sql(event.toStatus)}, ${sql(event.createdAt)});`
        : `INSERT INTO lead_events (id, lead_id, type, from_status, to_status, created_at) VALUES (${sql(event.id)}, ${sql(lead.id)}, ${sql(event.type)}, ${sql(event.fromStatus)}, ${sql(event.toStatus)}, ${sql(event.createdAt)});`,
    );
  }
}

writeFileSync(values.out, `${lines.join('\n')}\n`);
console.log(`${String(count)} leads inventados en ${values.out}`);
