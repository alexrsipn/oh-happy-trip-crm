// Búsqueda de clientes sin columna extra: la consulta transforma nombre y destino igual que
// normalizeSearch (minúsculas y sin acentos) y el teléfono a solo dígitos. Con menos de unos
// miles de leads el recorrido completo lo hace D1 y no cuenta en el CPU del Worker.

import { normalizeSearch } from '@oht/shared';

// lower() de SQLite solo cambia ASCII: las vocales acentuadas mayúsculas se reemplazan aparte.
const FOLD: readonly (readonly [string, string])[] = [
  ['á', 'a'],
  ['à', 'a'],
  ['ä', 'a'],
  ['â', 'a'],
  ['Á', 'a'],
  ['À', 'a'],
  ['Ä', 'a'],
  ['Â', 'a'],
  ['é', 'e'],
  ['è', 'e'],
  ['ë', 'e'],
  ['ê', 'e'],
  ['É', 'e'],
  ['È', 'e'],
  ['Ë', 'e'],
  ['Ê', 'e'],
  ['í', 'i'],
  ['ì', 'i'],
  ['ï', 'i'],
  ['î', 'i'],
  ['Í', 'i'],
  ['Ì', 'i'],
  ['Ï', 'i'],
  ['Î', 'i'],
  ['ó', 'o'],
  ['ò', 'o'],
  ['ö', 'o'],
  ['ô', 'o'],
  ['Ó', 'o'],
  ['Ò', 'o'],
  ['Ö', 'o'],
  ['Ô', 'o'],
  ['ú', 'u'],
  ['ù', 'u'],
  ['ü', 'u'],
  ['û', 'u'],
  ['Ú', 'u'],
  ['Ù', 'u'],
  ['Ü', 'u'],
  ['Û', 'u'],
  ['ñ', 'n'],
  ['Ñ', 'n'],
  ['ç', 'c'],
  ['Ç', 'c'],
];

const PHONE_NOISE = [' ', '-', '(', ')', '+', '.'];

/** Expresión SQL de la columna sin acentos y en minúsculas. Solo recibe nombres fijos. */
function folded(column: string): string {
  return FOLD.reduce(
    (expr, [from, to]) => `replace(${expr}, '${from}', '${to}')`,
    `lower(${column})`,
  );
}

function digitsOnly(column: string): string {
  return PHONE_NOISE.reduce(
    (expr, ch) => `replace(${expr}, '${ch}', '')`,
    `coalesce(${column}, '')`,
  );
}

const TEXT = `${folded("coalesce(l.name, '')")} || ' ' || ${folded("coalesce(l.destination_raw, '')")}`;
const PHONE = `${digitsOnly('l.phone_e164')} || ' ' || ${digitsOnly('l.phone_raw')}`;

/** A lo más cinco palabras; las demás no cambian el resultado de forma útil. */
const MAX_WORDS = 5;

function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

export interface SearchClause {
  sql: string;
  params: string[];
}

/**
 * Cada palabra debe aparecer en el nombre o el destino; una palabra de solo dígitos (tres o
 * más) también puede coincidir con el teléfono. Devuelve null si no queda nada que buscar.
 */
export function searchClause(query: string): SearchClause | null {
  const words = normalizeSearch(query).split(' ').filter(Boolean).slice(0, MAX_WORDS);
  if (words.length === 0) return null;
  const parts: string[] = [];
  const params: string[] = [];
  for (const word of words) {
    const digits = word.replace(/\D/g, '');
    if (digits.length >= 3 && /^[\d\-().+]+$/.test(word)) {
      parts.push(`(${TEXT} LIKE ? ESCAPE '\\' OR ${PHONE} LIKE ? ESCAPE '\\')`);
      params.push(likePattern(word), likePattern(digits));
    } else {
      parts.push(`${TEXT} LIKE ? ESCAPE '\\'`);
      params.push(likePattern(word));
    }
  }
  return { sql: parts.join(' AND '), params };
}
