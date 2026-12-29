// Verificación de `Tally-Signature`: HMAC SHA-256 del cuerpo crudo, en base64.
//
// La comparación la hace crypto.subtle.verify, que Cloudflare recomienda frente a comparar
// cadenas (tiempo constante). Se verifica sobre los bytes exactos que llegaron: el primer
// envío real confirmó que Tally firma el cuerpo tal como lo envía (docs/decisiones.md).

export type SignatureResult =
  { valid: true } | { valid: false; reason: 'missing' | 'malformed' | 'mismatch' };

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

export async function verifyTallySignature(
  body: Uint8Array,
  header: string | null | undefined,
  secret: string,
): Promise<SignatureResult> {
  if (!header) return { valid: false, reason: 'missing' };
  const signature = decodeBase64(header);
  // Un HMAC SHA-256 mide 32 bytes.
  if (signature?.length !== 32) return { valid: false, reason: 'malformed' };

  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const valid = await crypto.subtle.verify('HMAC', key, signature, body);
  return valid ? { valid: true } : { valid: false, reason: 'mismatch' };
}
