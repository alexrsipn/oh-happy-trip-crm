// TEMPORAL, solo en la rama phase-2-task-3-push-benchmark: nunca llega a main.
// GET /api/admin/push-benchmark?n=0..5 cifra y firma n avisos de prueba para una suscripción
// inventada en memoria, sin enviar nada. El CPU se lee con `wrangler tail --env staging`.

import type { Context } from 'hono';
import type { AppEnv } from '../auth/context';
import { logEvent } from '../log';
import { base64UrlEncode, encryptPayload, importVapidKey, vapidAuthorization } from './web-push';

const MAX_N = 5;
const ENDPOINT = 'https://web.push.apple.com/benchmark';

export async function pushBenchmark(c: Context<AppEnv>) {
  const n = Math.min(MAX_N, Math.max(0, Number.parseInt(c.req.query('n') ?? '0', 10) || 0));

  // Preparación (no ocurre así en producción): una suscripción y una llave VAPID inventadas.
  const device = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ])) as CryptoKeyPair;
  const p256dh = base64UrlEncode(
    new Uint8Array((await crypto.subtle.exportKey('raw', device.publicKey)) as ArrayBuffer),
  );
  const auth = base64UrlEncode(crypto.getRandomValues(new Uint8Array(16)));
  const vapidPair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
  ])) as CryptoKeyPair;
  const vapidJwk = JSON.stringify(await crypto.subtle.exportKey('jwk', vapidPair.privateKey));

  // Lo que sí hace cada envío: importar la llave del secreto, cifrar y firmar.
  let bytes = 0;
  if (n > 0) {
    const key = await importVapidKey(vapidJwk);
    for (let i = 0; i < n; i++) {
      const payload = new TextEncoder().encode(
        JSON.stringify({
          title: 'Cliente nuevo: Disney World',
          leadId: `tally_bench${String(i)}`,
          badge: 3,
        }),
      );
      const body = await encryptPayload({ p256dh, auth }, payload);
      const authorization = await vapidAuthorization(key, ENDPOINT, 'mailto:bench@example.com');
      bytes += body.length + authorization.length;
    }
  }
  logEvent('push_benchmark', { n, bytes });
  return c.json({ n, bytes });
}
