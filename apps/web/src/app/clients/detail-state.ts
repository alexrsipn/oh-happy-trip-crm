import { Injectable, signal } from '@angular/core';

/**
 * Lo que la lista, el detalle y el marco comparten mientras el detalle está encima: si está
 * abierto (la lista se recorre 28 % y se oscurece; la lista y la barra inferior quedan inertes)
 * y a qué renglón regresar el foco al volver.
 */
@Injectable({ providedIn: 'root' })
export class DetailState {
  readonly open = signal(false);
  returnFocus: HTMLElement | null = null;
}

/** docs/diseno.md: 340 ms. Un poco más, por si el navegador no avisa el fin de la transición. */
export const DETAIL_TRANSITION_MS = 360;

export function prefersReducedMotion(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}
