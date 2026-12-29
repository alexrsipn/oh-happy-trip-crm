// Lector de CSV (RFC 4180) para las exportaciones de Google Sheets: comillas, "" dentro de
// comillas, saltos de línea dentro de un campo, CRLF y BOM. Sin dependencias.

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const input = text.startsWith('\uFEFF') ? text.slice(1) : text;

  for (let i = 0; i < input.length; i++) {
    const char = input.charAt(i);
    if (quoted) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"' && field === '') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (quoted) throw new Error('CSV con comillas sin cerrar');
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Una fila sin nada escrito no es un registro.
  return rows.filter((r) => r.some((cell) => cell !== ''));
}

export interface CsvTable {
  headers: string[];
  /** Cada fila con su número en la hoja (la de encabezados es la 1). */
  rows: { rowNumber: number; values: Record<string, string> }[];
}

/** Primera fila = encabezados. Un encabezado repetido es un error: no se sabría cuál usar. */
export function readTable(text: string): CsvTable {
  const [headerRow = [], ...dataRows] = parseCsv(text);
  const headers = headerRow.map((h) => h.trim());
  const repeated = headers.filter((h, i) => h !== '' && headers.indexOf(h) !== i);
  if (repeated.length > 0) throw new Error(`Encabezados repetidos: ${repeated.join(', ')}`);
  return {
    headers,
    rows: dataRows.map((cells, index) => ({
      rowNumber: index + 2,
      values: Object.fromEntries(headers.map((h, i) => [h, cells[i] ?? ''])),
    })),
  };
}
