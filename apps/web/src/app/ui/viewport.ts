import { Injectable, signal } from '@angular/core';

/**
 * Cortes de docs/diseno.md, "Pantallas grandes". Dependen del ancho de la ventana, no del
 * dispositivo: un iPad en pantalla dividida usa la versión que le quepa. Las medidas van en CSS
 * con los mismos `@media`; estas señales solo deciden comportamiento (foco, inerte, animación).
 */
export const RAIL_QUERY = '(min-width: 700px)';
export const SPLIT_QUERY = '(min-width: 900px)';

@Injectable({ providedIn: 'root' })
export class Viewport {
  private readonly railQuery = matchMedia(RAIL_QUERY);
  private readonly splitQuery = matchMedia(SPLIT_QUERY);

  /** Desde 700 px: la navegación va al costado y el detalle deja de tapar la barra. */
  readonly rail = signal(this.railQuery.matches);
  /** Desde 900 px: lista y detalle van juntos. */
  readonly split = signal(this.splitQuery.matches);

  constructor() {
    this.railQuery.addEventListener('change', (e) => {
      this.rail.set(e.matches);
    });
    this.splitQuery.addEventListener('change', (e) => {
      this.split.set(e.matches);
    });
  }

  /** Al medir dentro de un ResizeObserver: puede llegar antes que el aviso de `change`. */
  isRail(): boolean {
    return this.railQuery.matches;
  }
}
