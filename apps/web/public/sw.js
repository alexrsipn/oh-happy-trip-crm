// Service worker de la app (fase 2, tarea 3): el de Angular más el número del ícono.
//
// ngsw-worker.js guarda los archivos de la app (ngsw-config.json), muestra cada aviso que trae
// `notification.title` y, al tocarlo, sigue `notification.data.onActionClick` (abre o enfoca la
// app en el detalle del cliente). El contenido es además Declarative Web Push de WebKit
// (`web_push: 8030`): si este worker no alcanzara a mostrarlo, Safari lo muestra solo. Así sale
// un solo aviso. Aquí solo se pone en el ícono el número de clientes sin abrir que trae el aviso.
// No guarda respuestas de la API ni escribe en el registro: el aviso no lleva nombre ni teléfono.

importScripts('./ngsw-worker.js');

self.addEventListener('push', (event) => {
  let badge;
  try {
    badge = event.data?.json()?.notification?.data?.badge;
  } catch {
    return;
  }
  const nav = self.navigator;
  if (!Number.isInteger(badge) || badge < 0 || typeof nav.setAppBadge !== 'function') return;
  event.waitUntil((badge > 0 ? nav.setAppBadge(badge) : nav.clearAppBadge()).catch(() => {}));
});
