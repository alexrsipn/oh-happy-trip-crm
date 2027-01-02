import { Injectable, signal } from '@angular/core';

/** docs/diseno.md: la animación solo aparece si la espera pasa de 300 ms. */
export const LOADING_DELAY_MS = 300;

/**
 * Al abrir la app, la animación se ve completa: 1.9 s de escritura (loading-stars.ts) y un momento
 * con el nombre ya escrito (docs/diseno.md, Carga).
 */
export const INTRO_MS = 2200;

/**
 * Esperas de la app. Cada `begin()` devuelve su propio `end()`; la pantalla de carga se ve
 * mientras haya alguna pendiente desde hace más de 300 ms, y se corta en cuanto terminan todas.
 */
@Injectable({ providedIn: 'root' })
export class LoadingService {
  private pending = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  readonly visible = signal(false);

  begin(): () => void {
    this.pending++;
    if (this.pending === 1) {
      this.timer = setTimeout(() => {
        this.timer = null;
        if (this.pending > 0) this.visible.set(true);
      }, LOADING_DELAY_MS);
    }
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.pending--;
      if (this.pending === 0) {
        if (this.timer) clearTimeout(this.timer);
        this.timer = null;
        this.visible.set(false);
      }
    };
  }

  /** Una vez, al abrir la app: sin esperar 300 ms y aunque el contenido llegue antes. */
  intro(): void {
    const end = this.begin();
    this.visible.set(true);
    setTimeout(end, INTRO_MS);
  }

  /** Espera una promesa con la pantalla de carga si tarda. */
  async track<T>(work: Promise<T>): Promise<T> {
    const end = this.begin();
    try {
      return await work;
    } finally {
      end();
    }
  }
}
