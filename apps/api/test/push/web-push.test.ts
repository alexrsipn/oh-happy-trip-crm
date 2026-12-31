// Cifrado (RFC 8291) y firma VAPID (RFC 8292). El ejemplo es el de la sección 5 del RFC 8291.

import { describe, expect, it } from 'vitest';
import {
  base64UrlDecode,
  base64UrlEncode,
  encryptPayload,
  importVapidKey,
  vapidAuthorization,
} from '../../src/push/web-push';

const RFC = {
  plaintext: 'When I grow up, I want to be a watermelon',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  asPublic:
    'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  uaPublic:
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  header:
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  ciphertext: '8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ',
};

function jwkFor(publicKey: string, d: string) {
  const raw = base64UrlDecode(publicKey);
  return {
    kty: 'EC',
    crv: 'P-256',
    d,
    x: base64UrlEncode(raw.slice(1, 33)),
    y: base64UrlEncode(raw.slice(33, 65)),
  };
}

describe('encryptPayload', () => {
  it('reproduce el ejemplo del RFC 8291', async () => {
    const jwk = jwkFor(RFC.asPublic, RFC.asPrivate);
    const algorithm = { name: 'ECDH', namedCurve: 'P-256' };
    const privateKey = await crypto.subtle.importKey('jwk', jwk, algorithm, true, ['deriveBits']);
    const publicJwk: JsonWebKey = { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y };
    const publicKey = await crypto.subtle.importKey('jwk', publicJwk, algorithm, true, []);

    const body = await encryptPayload(
      { p256dh: RFC.uaPublic, auth: RFC.auth },
      new TextEncoder().encode(RFC.plaintext),
      { salt: base64UrlDecode(RFC.salt), serverKeys: { privateKey, publicKey } },
    );

    // 86 octetos de encabezado: se comparan bytes, no el base64 pegado.
    expect(base64UrlEncode(body.slice(0, 86))).toBe(RFC.header);
    expect(base64UrlEncode(body.slice(86))).toBe(RFC.ciphertext);
  });

  it('rechaza llaves del dispositivo mal formadas', async () => {
    const plaintext = new TextEncoder().encode('x');
    await expect(encryptPayload({ p256dh: 'AAAA', auth: RFC.auth }, plaintext)).rejects.toThrow(
      'invalid_p256dh',
    );
    await expect(encryptPayload({ p256dh: RFC.uaPublic, auth: 'AAAA' }, plaintext)).rejects.toThrow(
      'invalid_auth',
    );
  });
});

describe('vapidAuthorization', () => {
  it('firma un JWT ES256 que la llave pública verifica', async () => {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
      'sign',
      'verify',
    ])) as CryptoKeyPair;
    const jwk = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey;
    const key = await importVapidKey(JSON.stringify(jwk));
    const now = new Date('2026-12-31T12:00:00Z');

    const value = await vapidAuthorization(
      key,
      'https://web.push.apple.com/abc?x=1',
      'mailto:test@example.com',
      now,
    );

    const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(value);
    expect(match).not.toBeNull();
    const [, header = '', claims = '', signature = '', k] = match ?? [];
    const raw = new Uint8Array(
      (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer,
    );
    expect(k).toBe(base64UrlEncode(raw));
    expect(JSON.parse(new TextDecoder().decode(base64UrlDecode(claims)))).toEqual({
      aud: 'https://web.push.apple.com',
      exp: now.getTime() / 1000 + 12 * 3600,
      sub: 'mailto:test@example.com',
    });
    const valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pair.publicKey,
      base64UrlDecode(signature),
      new TextEncoder().encode(`${header}.${claims}`),
    );
    expect(valid).toBe(true);
  });

  it('rechaza un secreto que no es una llave P-256 privada', async () => {
    await expect(importVapidKey('{"kty":"EC","crv":"P-256"}')).rejects.toThrow('invalid_vapid_key');
  });
});
