// Códigos de invitación y de recuperación. Los genera el script de la terminal o la API;
// los escribe una persona. Ambos lados normalizan igual antes de calcular el hash.
// Sin importaciones: scripts/invite.ts lo carga directamente con Node.

/** Base32 de Crockford: sin I, L, O ni U, para no confundirlos al leer. */
export const ACCESS_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** 20 símbolos de 5 bits: 100 bits aleatorios. */
export const ACCESS_CODE_LENGTH = 20;

/** Mayúsculas, sin espacios ni guiones. Devuelve null si no tiene la forma de un código. */
export function normalizeAccessCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '');
  if (code.length !== ACCESS_CODE_LENGTH) return null;
  for (const char of code) if (!ACCESS_CODE_ALPHABET.includes(char)) return null;
  return code;
}

/** Grupos de cinco para leerlo y copiarlo: XXXXX-XXXXX-XXXXX-XXXXX. */
export function formatAccessCode(code: string): string {
  return code.match(/.{1,5}/g)?.join('-') ?? code;
}

/** Código nuevo con `crypto.getRandomValues`; 32 símbolos, así que cada byte da uno sin sesgo. */
export function generateAccessCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(ACCESS_CODE_LENGTH));
  let code = '';
  for (const byte of bytes) code += ACCESS_CODE_ALPHABET.charAt(byte % 32);
  return code;
}

/** SHA-256 en hexadecimal. Basta para valores aleatorios largos; no es para contraseñas. */
export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
