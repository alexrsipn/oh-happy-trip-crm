import { describe, expect, it } from 'vitest';
import { decodeBase64, verifyTallySignature } from '../../src/webhooks/signature';

const secret = 'secreto-solo-para-pruebas';
const encoder = new TextEncoder();

async function sign(body: string, key = secret): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(body)));
  return btoa(String.fromCharCode(...mac));
}

describe('decodeBase64', () => {
  it('decodifica base64 válido', () => {
    expect(decodeBase64('AQID')).toEqual(new Uint8Array([1, 2, 3]));
  });

  it.each(['', 'no es base64', 'AQI', 'AQID====', 'AQ-_'])('rechaza %j', (value) => {
    expect(decodeBase64(value)).toBeNull();
  });
});

describe('verifyTallySignature', () => {
  const body = '{"eventType":"FORM_RESPONSE","data":{"submissionId":"abc"}}';

  it('acepta la firma del cuerpo crudo', async () => {
    const result = await verifyTallySignature(encoder.encode(body), await sign(body), secret);
    expect(result).toEqual({ valid: true, mode: 'raw' });
  });

  it('acepta la firma del JSON re-serializado cuando el crudo difiere', async () => {
    const pretty = JSON.stringify(JSON.parse(body), null, 2);
    const result = await verifyTallySignature(encoder.encode(pretty), await sign(body), secret);
    expect(result).toEqual({ valid: true, mode: 'reserialized' });
  });

  it('rechaza si falta el encabezado', async () => {
    expect(await verifyTallySignature(encoder.encode(body), null, secret)).toEqual({
      valid: false,
      reason: 'missing',
    });
  });

  it('rechaza una firma que no es base64 o no mide 32 bytes', async () => {
    for (const header of ['%%%', 'AQID']) {
      expect(await verifyTallySignature(encoder.encode(body), header, secret)).toEqual({
        valid: false,
        reason: 'malformed',
      });
    }
  });

  it('rechaza otro secreto y un cuerpo alterado', async () => {
    const otherSecret = await sign(body, 'otro-secreto');
    expect(await verifyTallySignature(encoder.encode(body), otherSecret, secret)).toMatchObject({
      valid: false,
      reason: 'mismatch',
    });

    const altered = body.replace('abc', 'abd');
    expect(
      await verifyTallySignature(encoder.encode(altered), await sign(body), secret),
    ).toMatchObject({ valid: false, reason: 'mismatch' });
  });

  it('rechaza un cuerpo que no es JSON con firma ajena', async () => {
    expect(
      await verifyTallySignature(encoder.encode('no es json'), await sign(body), secret),
    ).toMatchObject({ valid: false, reason: 'mismatch' });
  });
});
