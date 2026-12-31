// Aceptación de la tarea 2: el esquema de Drizzle coincide con la migración aplicada.
//
// Se compara lo que SQLite dice de la base (PRAGMA y sqlite_master) con lo que Drizzle
// declara (getTableConfig), en los dos sentidos.

import { env } from 'cloudflare:workers';
import { getTableName, is, SQL } from 'drizzle-orm';
import { getTableConfig, SQLiteSyncDialect, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';

// ---------- Lo que declara Drizzle ----------

const drizzleTables = new Map(
  Object.values(schema as Record<string, unknown>)
    .filter((value): value is SQLiteTable => is(value, SQLiteTable))
    .map((table) => [getTableName(table), getTableConfig(table)]),
);

const dialect = new SQLiteSyncDialect();

type DrizzleColumn = ReturnType<typeof getTableConfig>['columns'][number];

/** Columna de un índice de Drizzle: una columna o una expresión como `"created_at" desc`. */
function indexColumn(column: unknown): { name: string; desc: boolean } {
  if (is(column, SQL)) {
    const rendered = dialect.sqlToQuery(column, 'indexes').sql.trim();
    const match = /^"?(\w+)"?(?:\s+(asc|desc))?$/i.exec(rendered);
    if (!match?.[1]) throw new Error(`Expresión de índice no reconocida: ${rendered}`);
    return { name: match[1], desc: match[2]?.toLowerCase() === 'desc' };
  }
  return { name: (column as DrizzleColumn).name, desc: false };
}

function drizzleDefault(column: DrizzleColumn): string | null {
  if (!column.hasDefault) return null;
  const value = column.default as unknown;
  if (column.columnType === 'SQLiteTextJson') return `'${JSON.stringify(value)}'`;
  if (typeof value === 'string') return `'${value.replaceAll("'", "''")}'`;
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? '1' : '0';
  throw new Error(`Valor por omisión no soportado en ${column.name}`);
}

/** Normaliza una condición SQL para comparar: sin comillas, espacios ni mayúsculas. */
function normalizeSql(text: string): string {
  return text.replace(/["`]/g, '').replace(/\s+/g, '').toLowerCase();
}

// ---------- Lo que dice la base ----------

interface MasterRow {
  type: string;
  name: string;
  tbl_name: string;
  sql: string | null;
}
interface ColumnRow {
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
}
interface IndexRow {
  name: string;
  unique: number;
  origin: 'c' | 'u' | 'pk';
  partial: number;
}
interface IndexColumnRow {
  seqno: number;
  name: string | null;
  desc: number;
  key: number;
}
interface ForeignKeyRow {
  id: number;
  seq: number;
  table: string;
  from: string;
  to: string;
  on_delete: string;
}

async function all<T>(query: string): Promise<T[]> {
  return (await env.DB.prepare(query).all<T>()).results;
}

/** Los nombres vienen de sqlite_master, no del usuario; se citan igual por seguridad. */
const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

const master = await all<MasterRow>('SELECT type, name, tbl_name, sql FROM sqlite_master');
const appTables = master.filter(
  (row) =>
    row.type === 'table' &&
    !row.name.startsWith('sqlite_') &&
    !row.name.startsWith('_cf_') &&
    row.name !== 'd1_migrations',
);

function tableSql(table: string): string {
  const row = appTables.find((t) => t.name === table);
  if (!row?.sql) throw new Error(`Sin SQL para ${table}`);
  return row.sql;
}

/** Valores de cada `CHECK (col IN (...))` de una tabla. */
function checkEnums(table: string): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const match of tableSql(table).matchAll(/CHECK\s*\(\s*(\w+)\s+IN\s*\(([^)]*)\)\s*\)/gi)) {
    const values = [...(match[2] ?? '').matchAll(/'([^']*)'/g)].map((v) => v[1] ?? '');
    // `IN (0, 1)` no lleva textos: es una columna booleana (checkBooleans).
    if (values.length > 0) result.set(match[1] ?? '', values);
  }
  return result;
}

/** Columnas con `CHECK (col IN (0, 1))`: en Drizzle, `integer(..., { mode: 'boolean' })`. */
function checkBooleans(table: string): string[] {
  return [...tableSql(table).matchAll(/CHECK\s*\(\s*(\w+)\s+IN\s*\(\s*0\s*,\s*1\s*\)\s*\)/gi)].map(
    (m) => m[1] ?? '',
  );
}

/** Columnas con `json_valid(col)` en su CHECK. */
function checkJson(table: string): string[] {
  return [...tableSql(table).matchAll(/json_valid\(\s*(\w+)\s*\)/gi)].map((m) => m[1] ?? '');
}

// ---------- Pruebas ----------

describe('el esquema de Drizzle coincide con la migración', () => {
  it('tiene las mismas tablas', () => {
    expect([...drizzleTables.keys()].sort()).toEqual(appTables.map((t) => t.name).sort());
  });

  describe.each(appTables.map((t) => t.name))('%s', (table) => {
    const config = drizzleTables.get(table);
    if (!config) throw new Error(`Drizzle no declara la tabla ${table}`);

    it('columnas: nombre, tipo, NOT NULL, llave primaria y valor por omisión', async () => {
      const dbColumns = await all<ColumnRow>(`PRAGMA table_xinfo(${quote(table)})`);
      const compositePk = config.primaryKeys[0]?.columns.map((c) => c.name) ?? [];

      const fromDb = dbColumns.map((c) => ({
        name: c.name,
        type: c.type.toLowerCase(),
        // SQLite no marca NOT NULL en una llave primaria TEXT; Drizzle sí.
        notNull: c.notnull === 1 || c.pk > 0,
        pk: c.pk,
        default: c.dflt_value,
      }));
      const fromDrizzle = config.columns.map((c) => ({
        name: c.name,
        type: c.getSQLType().toLowerCase(),
        notNull: c.notNull,
        pk: c.primary ? 1 : compositePk.indexOf(c.name) + 1,
        default: drizzleDefault(c),
      }));

      const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
      expect(fromDrizzle.sort(byName)).toEqual(fromDb.sort(byName));
    });

    it('llaves foráneas y su ON DELETE', async () => {
      const rows = await all<ForeignKeyRow>(`PRAGMA foreign_key_list(${quote(table)})`);
      const fromDb = rows.map((fk) => ({
        from: fk.from,
        table: fk.table,
        to: fk.to,
        onDelete: fk.on_delete.toLowerCase(),
      }));
      const fromDrizzle = config.foreignKeys.flatMap((fk) => {
        const ref = fk.reference();
        return ref.columns.map((column, i) => ({
          from: column.name,
          table: getTableName(ref.foreignTable),
          to: ref.foreignColumns[i]?.name,
          onDelete: fk.onDelete ?? 'no action',
        }));
      });

      const key = (fk: { from: string }) => fk.from;
      expect(fromDrizzle.sort((a, b) => key(a).localeCompare(key(b)))).toEqual(
        fromDb.sort((a, b) => key(a).localeCompare(key(b))),
      );
    });

    it('índices: columnas, orden, UNIQUE y condición parcial', async () => {
      const list = await all<IndexRow>(`PRAGMA index_list(${quote(table)})`);
      const created = list.filter((i) => i.origin === 'c');

      const fromDb = await Promise.all(
        created.map(async (i) => {
          const cols = await all<IndexColumnRow>(`PRAGMA index_xinfo(${quote(i.name)})`);
          const sqlText = master.find((m) => m.type === 'index' && m.name === i.name)?.sql ?? '';
          const where = /\bWHERE\b([\s\S]*)$/i.exec(sqlText)?.[1];
          return {
            name: i.name,
            unique: i.unique === 1,
            columns: cols
              .filter((c) => c.key === 1)
              .sort((a, b) => a.seqno - b.seqno)
              .map((c) => ({ name: c.name ?? '', desc: c.desc === 1 })),
            where: where ? normalizeSql(where) : null,
          };
        }),
      );
      const fromDrizzle = config.indexes.map((i) => ({
        name: i.config.name,
        unique: i.config.unique,
        columns: i.config.columns.map(indexColumn),
        where: i.config.where
          ? normalizeSql(dialect.sqlToQuery(i.config.where, 'indexes').sql)
          : null,
      }));

      const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
      expect(fromDrizzle.sort(byName)).toEqual(fromDb.sort(byName));
    });

    it('restricciones UNIQUE de columna', async () => {
      const list = await all<IndexRow>(`PRAGMA index_list(${quote(table)})`);
      const fromDb = await Promise.all(
        list
          .filter((i) => i.origin === 'u')
          .map(async (i) =>
            (await all<IndexColumnRow>(`PRAGMA index_xinfo(${quote(i.name)})`))
              .filter((c) => c.key === 1)
              .map((c) => c.name ?? '')
              .join(','),
          ),
      );
      const fromDrizzle = [
        ...config.columns.filter((c) => c.isUnique).map((c) => c.name),
        ...config.uniqueConstraints.map((u) => u.columns.map((c) => c.name).join(',')),
      ];

      expect(fromDrizzle.sort()).toEqual(fromDb.sort());
    });

    it('valores permitidos: CHECK ... IN igual a los enum de Drizzle', () => {
      const fromDb = Object.fromEntries(checkEnums(table));
      const fromDrizzle = Object.fromEntries(
        config.columns
          .map((c): [string, unknown] => [c.name, c.enumValues as unknown])
          .filter(([, values]) => Array.isArray(values) && values.length > 0),
      );

      expect(fromDrizzle).toEqual(fromDb);
    });

    it('columnas JSON: json_valid en la base y modo json en Drizzle', () => {
      const fromDrizzle = config.columns
        .filter((c) => c.columnType === 'SQLiteTextJson')
        .map((c) => c.name);

      expect(fromDrizzle.sort()).toEqual(checkJson(table).sort());
    });

    it('columnas booleanas: CHECK IN (0, 1) en la base y modo boolean en Drizzle', () => {
      const fromDrizzle = config.columns
        .filter((c) => c.columnType === 'SQLiteBoolean')
        .map((c) => c.name);

      expect(fromDrizzle.sort()).toEqual(checkBooleans(table).sort());
    });

    it('no hay CHECK que la prueba no sepa comparar', () => {
      const checks = tableSql(table).match(/\bCHECK\b/gi)?.length ?? 0;

      expect(checks).toBe(
        checkEnums(table).size + checkJson(table).length + checkBooleans(table).length,
      );
    });
  });

  it('la única diferencia aceptada es COLLATE NOCASE en users.email', () => {
    const withCollate = appTables.flatMap((t) =>
      [...(t.sql ?? '').matchAll(/\b(\w+)\s+TEXT\b[^,]*\bCOLLATE\b/gi)].map(
        (m) => `${t.name}.${m[1] ?? ''}`,
      ),
    );

    expect(withCollate).toEqual(['users.email']);
    expect(tableSql('users')).toMatch(/email\s+TEXT\s+NOT NULL\s+COLLATE NOCASE\s+UNIQUE/);
  });
});
