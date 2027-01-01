// Qué servicios de avisos acepta la app (fase 2, tarea 3). El endpoint lo manda el navegador y la
// API le hace POST: sin esta lista, cualquiera con sesión de owner podría hacer que el Worker
// pidiera direcciones arbitrarias (SSRF). Se revisa al guardar la suscripción y antes de enviar.

/** Hosts exactos. */
const EXACT_HOSTS = new Set(['web.push.apple.com', 'fcm.googleapis.com']);
/** Sufijos: el host debe terminar en uno de ellos después de un punto. */
const HOST_SUFFIXES = ['.push.services.mozilla.com', '.notify.windows.com'];

export const MAX_ENDPOINT_LENGTH = 1024;

/** El endpoint es `https:` en el puerto de siempre, sin usuario, y de un servicio de la lista. */
export function isAllowedEndpoint(endpoint: string): boolean {
  if (endpoint.length > MAX_ENDPOINT_LENGTH) return false;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '')
    return false;
  const host = url.hostname;
  return EXACT_HOSTS.has(host) || HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}
