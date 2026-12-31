import { DestroyRef, inject } from '@angular/core';
import { ConnectionService } from '../pwa/connection.service';

/**
 * Llama a `refresh` cada vez que la persona vuelve a la app después de dejarla en segundo plano,
 * y cada vez que vuelve la red (docs/diseno.md, App instalada). La consulta es ligera y se hace
 * sin pantalla de carga. Debe llamarse en un contexto de inyección (constructor o inicializador
 * de campo).
 */
export function onReturnToApp(refresh: () => void): void {
  let wasHidden = false;
  const listener = () => {
    if (document.visibilityState === 'hidden') {
      wasHidden = true;
    } else if (wasHidden) {
      wasHidden = false;
      refresh();
    }
  };
  document.addEventListener('visibilitychange', listener);
  const stopReconnect = inject(ConnectionService).onReconnect(refresh);
  inject(DestroyRef).onDestroy(() => {
    document.removeEventListener('visibilitychange', listener);
    stopReconnect();
  });
}
