import { describe, expect, it } from 'vitest';
import { parseCsv, readTable } from '../../src/import/csv';

describe('parseCsv', () => {
  it('comillas, comillas dobles, comas y saltos de línea dentro de un campo', () => {
    const text = 'a,b,c\r\n"uno, dos","dice ""hola""","línea 1\nlínea 2"\r\n';
    expect(parseCsv(text)).toEqual([
      ['a', 'b', 'c'],
      ['uno, dos', 'dice "hola"', 'línea 1\nlínea 2'],
    ]);
  });

  it('quita el BOM, acepta LF y la última línea sin salto', () => {
    expect(parseCsv('\uFEFFx,y\n1,2')).toEqual([
      ['x', 'y'],
      ['1', '2'],
    ]);
  });

  it('conserva campos vacíos y omite filas vacías', () => {
    expect(parseCsv('a,b,c\n,,\n1,,3\n\n')).toEqual([
      ['a', 'b', 'c'],
      ['1', '', '3'],
    ]);
  });

  it('una comilla sin cerrar es un error', () => {
    expect(() => parseCsv('a\n"sin cerrar')).toThrow();
  });
});

describe('readTable', () => {
  it('numera las filas como la hoja y rellena las celdas que faltan', () => {
    const table = readTable('id,nombre\nx1\nx2,Dos\n');
    expect(table.rows).toEqual([
      { rowNumber: 2, values: { id: 'x1', nombre: '' } },
      { rowNumber: 3, values: { id: 'x2', nombre: 'Dos' } },
    ]);
  });

  it('un encabezado repetido es un error', () => {
    expect(() => readTable('a,a\n1,2')).toThrow(/repetidos: a/);
  });
});
