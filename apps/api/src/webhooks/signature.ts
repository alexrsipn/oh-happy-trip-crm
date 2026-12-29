// Verificación de `Tally-Signature`: HMAC SHA-256 del cuerpo, en base64.
//
// La comparación la hace crypto.subtle.verify, que Cloudflare recomienda frente a comparar
// cadenas (tiempo constante). Primero se verifica sobre los bytes crudos; si no coincide, una
// sola vez sobre JSON.stringify(JSON.parse(cuerpo)), que es lo que muestra el ejemplo de Tally.
// El modo que coincidió se registra para decidir, con envíos reales, si el respaldo sobra.

export type SignatureMode = 'raw' | 'reserialized';

export type SignatureResult =
  | { valid: true; mode: SignatureMode }
  | { valid: false; reason: 'missing' | 'malformed' | 'mismatch' };

const encoder = new TextEncoder();

/** Decodifica base64 estándar. Devuelve null si el texto no es base64 válido. */
export function decodeBase64(value: string): Uint8Array | null {
  const text = value.trim();
  if (text.length === 0 || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) {
    return null;
  }
  try {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

function importKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
}

/** Si el cuerpo es JSON, su forma re-serializada; si no, null. */
function reserialize(body: Uint8Array): Uint8Array | null {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(body));
    return encoder.encode(JSON.stringify(parsed));
  } catch {
    return null;
  }
}

export async function verifyTallySignature(
  body: Uint8Array,
  header: string | null | undefined,
  secret: string,
): Promise<SignatureResult> {
  if (!header) return { valid: false, reason: 'missing' };
  const signature = decodeBase64(header);
  // Un HMAC SHA-256 mide 32 bytes.
  if (signature?.length !== 32) return { valid: false, reason: 'malformed' };

  const key = await importKey(secret);
  if (await crypto.subtle.verify('HMAC', key, signature, body)) {
    return { valid: true, mode: 'raw' };
  }

  const reserialized = reserialize(body);
  if (reserialized && (await crypto.subtle.verify('HMAC', key, signature, reserialized))) {
    return { valid: true, mode: 'reserialized' };
  }
  return { valid: false, reason: 'mismatch' };
}
