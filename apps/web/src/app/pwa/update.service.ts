import { ApplicationRef, inject, Injectable, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { filter, first } from 'rxjs';

/**
 * Versión nueva (docs/diseno.md, App instalada). Se busca al abrir y cada vez que se vuelve a la
 * app; cuando está lista, `ready` muestra el aviso. Nunca recarga sola: solo al tocar
 * «Actualizar», para no perder nada a media edición.
 */
@Injectable({ providedIn: 'root' })
export class UpdateService {
  private readonly updates = inject(SwUpdate);
  readonly ready = signal(false);

  constructor() {
    if (!this.updates.isEnabled) return;
    this.updates.versionUpdates
      .pipe(filter((event) => event.type === 'VERSION_READY'))
      .subscribe(() => {
        this.ready.set(true);
      });
    // El worker ya no puede servir esta versión: lo único que la arregla es recargar.
    this.updates.unrecoverable.subscribe(() => {
      this.ready.set(true);
    });
    inject(ApplicationRef)
      .isStable.pipe(first(Boolean))
      .subscribe(() => {
        this.check();
      });
  }

  /** Busca una versión nueva sin interrumpir. Sin red o sin worker, no pasa nada. */
  check(): void {
    if (!this.updates.isEnabled || this.ready()) return;
    this.updates.checkForUpdate().catch(() => undefined);
  }

  /** Solo desde el botón del aviso. */
  apply(): void {
    document.location.reload();
  }
}
