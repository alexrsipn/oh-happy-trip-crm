// Web Push sin dependencias, con WebCrypto (fase 2, tarea 3).
// - Cifrado del contenido: RFC 8291 (aes128gcm, RFC 8188), un solo registro.
// - Identificación del servidor: VAPID, RFC 8292 (JWT ES256).
// Nada de aquí escribe en logs: el endpoint y las llaves de un dispositivo no salen de este módulo.

const encoder = new TextEncoder();

/** Tamaño de registro del encabezado aes128gcm; el contenido cabe en uno solo. */
const RECORD_SIZE = 4096;
/** Llave pública P-256 sin comprimir (0x04 || x || y). */
export const P256_PUBLIC_KEY_BYTES = 65;
export const AUTH_SECRET_BYTES = 16;
/** El JWT de VAPID dura 12 h; el RFC 8292 admite hasta 24 h. */
const VAPID_JWT_SECONDS = 12 * 60 * 60;

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Lanza si el texto no es base64url válido. */
export function base64UrlDecode(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('invalid_base64url');
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((total, p) => total + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

async function hkdf(
  salt: Uint8Array<ArrayBuffer>,
  ikm: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  bytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    key,
    bytes * 8,
  );
  return new Uint8Array(bits);
}

/**
 * Los tipos de workerd llaman `$public` a este campo, pero el runtime lee `public`, como en
 * WebCrypto (la prueba del RFC 8291 lo confirma).
 */
function ecdhParams(publicKey: CryptoKey): SubtleCryptoDeriveKeyAlgorithm {
  return { name: 'ECDH', public: publicKey } as SubtleCryptoDeriveKeyAlgorithm;
}

export interface PushTarget {
  /** Llave pública del dispositivo (`p256dh`), en base64url. */
  p256dh: string;
  /** Secreto de autenticación del dispositivo (`auth`), en base64url. */
  auth: string;
}

/** Solo para pruebas: llave efímera y salt fijos, como en el ejemplo del RFC 8291. */
export interface EncryptOverrides {
  salt?: Uint8Array<ArrayBuffer>;
  serverKeys?: CryptoKeyPair;
}

/** Cuerpo cifrado para enviar con `Content-Encoding: aes128gcm`. */
export async function encryptPayload(
  target: PushTarget,
  plaintext: Uint8Array<ArrayBuffer>,
  overrides: EncryptOverrides = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublic = base64UrlDecode(target.p256dh);
  const authSecret = base64UrlDecode(target.auth);
  if (uaPublic.length !== P256_PUBLIC_KEY_BYTES || uaPublic[0] !== 0x04)
    throw new Error('invalid_p256dh');
  if (authSecret.length !== AUTH_SECRET_BYTES) throw new Error('invalid_auth');
  if (plaintext.length + 1 + 16 + 86 > RECORD_SIZE) throw new Error('payload_too_large');

  const serverKeys =
    overrides.serverKeys ??
    ((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
      'deriveBits',
    ])) as CryptoKeyPair);
  const asPublic = new Uint8Array(
    (await crypto.subtle.exportKey('raw', serverKeys.publicKey)) as ArrayBuffer,
  );
  const uaKey = await crypto.subtle.importKey(
    'raw',
    uaPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(ecdhParams(uaKey), serverKeys.privateKey, 256),
  );

  // RFC 8291 §3.4: IKM combina el secreto ECDH con el de autenticación y las dos llaves públicas.
  const keyInfo = concat(encoder.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);

  const salt = overrides.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12);

  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  // Último (y único) registro: delimitador 0x02, sin relleno.
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce },
      aesKey,
      concat(plaintext, new Uint8Array([2])),
    ),
  );

  // Encabezado RFC 8188: salt (16) || rs (uint32) || idlen (1) || keyid (llave pública efímera).
  const header = new Uint8Array(16 + 4 + 1 + asPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concat(header, ciphertext);
}

/** Llave privada VAPID como JWK de ECDSA P-256 (`d`, `x`, `y`). */
export interface VapidJwk {
  kty: 'EC';
  crv: 'P-256';
  d: string;
  x: string;
  y: string;
}

export interface VapidKey {
  privateKey: CryptoKey;
  /** Llave pública sin comprimir, en base64url: la `applicationServerKey` del navegador. */
  publicKey: string;
}

/** Lanza si el secreto no es una JWK P-256 privada. */
export async function importVapidKey(jwkText: string): Promise<VapidKey> {
  const jwk = JSON.parse(jwkText) as Partial<VapidJwk>;
  if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.d || !jwk.x || !jwk.y)
    throw new Error('invalid_vapid_key');
  const privateKey = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', d: jwk.d, x: jwk.x, y: jwk.y },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const publicKey = base64UrlEncode(
    concat(new Uint8Array([4]), base64UrlDecode(jwk.x), base64UrlDecode(jwk.y)),
  );
  return { privateKey, publicKey };
}

/** Valor del encabezado `Authorization` para el servicio de avisos del endpoint. */
export async function vapidAuthorization(
  key: VapidKey,
  endpoint: string,
  subject: string,
  now: Date = new Date(),
): Promise<string> {
  const header = base64UrlEncode(encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = base64UrlEncode(
    encoder.encode(
      JSON.stringify({
        aud: new URL(endpoint).origin,
        exp: Math.floor(now.getTime() / 1000) + VAPID_JWT_SECONDS,
        sub: subject,
      }),
    ),
  );
  const unsigned = `${header}.${claims}`;
  // WebCrypto firma en formato IEEE P1363 (r || s), que es el que pide JWS.
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      key.privateKey,
      encoder.encode(unsigned),
    ),
  );
  return `vapid t=${unsigned}.${base64UrlEncode(signature)}, k=${key.publicKey}`;
}
