// Dispositivo inventado y servicio de avisos simulado (fase 2, tarea 3). El dispositivo tiene
// llaves reales, así que la prueba descifra lo que mandó el Worker (RFC 8291) y revisa su texto.

import type { NewLeadNotice, PushSubscriptionRequest } from '@oht/shared';
import { sha256Hex } from '@oht/shared';
import { vi } from 'vitest';
import { base64UrlDecode, base64UrlEncode } from '../../src/push/web-push';

const encoder = new TextEncoder();

export interface Device {
  endpoint: string;
  keys: CryptoKeyPair;
  publicKey: string;
  auth: string;
  request: PushSubscriptionRequest;
}

let nextDevice = 0;

/** Un dispositivo nuevo con su endpoint de Apple y sus llaves. */
export async function device(host = 'web.push.apple.com'): Promise<Device> {
  const keys = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ])) as CryptoKeyPair;
  const raw = new Uint8Array((await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer);
  const publicKey = base64UrlEncode(raw);
  const auth = base64UrlEncode(crypto.getRandomValues(new Uint8Array(16)));
  const endpoint = `https://${host}/dispositivo-inventado-${String(nextDevice++)}`;
  return {
    endpoint,
    keys,
    publicKey,
    auth,
    request: { endpoint, keys: { p256dh: publicKey, auth } },
  };
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8),
  );
}

/** Descifra un cuerpo aes128gcm de un solo registro, como lo haría el navegador. */
export async function decrypt(target: Device, body: Uint8Array): Promise<string> {
  const salt = body.slice(0, 16);
  const idLength = body[20] ?? 0;
  const serverPublic = body.slice(21, 21 + idLength);
  const ciphertext = body.slice(21 + idLength);
  const serverKey = await crypto.subtle.importKey(
    'raw',
    serverPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const secret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: serverKey } as SubtleCryptoDeriveKeyAlgorithm,
      target.keys.privateKey,
      256,
    ),
  );
  const uaPublic = base64UrlDecode(target.publicKey);
  const info = new Uint8Array([...encoder.encode('WebPush: info\0'), ...uaPublic, ...serverPublic]);
  const ikm = await hkdf(base64UrlDecode(target.auth), secret, info, 32);
  const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, ciphertext),
  );
  // Último registro: termina en 0x02, sin relleno.
  return new TextDecoder().decode(plain.slice(0, plain.lastIndexOf(2)));
}

export interface PushCall {
  endpoint: string;
  headers: Headers;
  body: Uint8Array;
}

/**
 * Reemplaza fetch con un servicio de avisos que responde `respond` (un código o una excepción).
 * Solo intercepta fetch global: las pruebas llaman a la API con exports.default.fetch.
 */
export function pushService(respond: () => number | Error = () => 201) {
  const calls: PushCall[] = [];
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const endpoint =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({
      endpoint,
      headers: new Headers(init?.headers),
      body: init?.body as Uint8Array,
    });
    const answer = respond();
    if (answer instanceof Error) return Promise.reject(answer);
    return Promise.resolve(new Response(null, { status: answer }));
  });
  return { calls, spy };
}

/** El aviso que recibió un dispositivo, descifrado. */
export async function noticeOf(target: Device, call: PushCall): Promise<NewLeadNotice> {
  return JSON.parse(await decrypt(target, call.body)) as NewLeadNotice;
}

export const sessionHash = (token: string) => sha256Hex(token);
