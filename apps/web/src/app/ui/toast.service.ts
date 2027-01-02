import { DestroyRef, inject, Injectable, signal } from '@angular/core';

/** Lo que dura un aviso (DESIGN.md, Toast). */
export const TOAST_MS = 7000;

export interface Toast {
  message: string;
  action?: { label: string; run: () => void };
}

/**
 * El aviso de abajo (docs/diseno.md, Detalle; lo dibuja pwa/bottom-notices.ts). Uno a la vez: el
 * nuevo reemplaza al anterior. Sobrevive al cambio de pantalla, así que «Deshacer» sigue a la vista
 * al volver a la lista. Con la app en segundo plano no corre el tiempo: los 7 s empiezan al volver,
 * porque abrir WhatsApp la oculta justo cuando sale «Deshacer».
 */
@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly current = signal<Toast | null>(null);
  private timer: ReturnType<typeof setTimeout> | null = null;
  private sticky = false;

  constructor() {
    const listener = () => {
      this.startTimer();
    };
    document.addEventListener('visibilitychange', listener);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('visibilitychange', listener);
    });
  }

  /** `sticky`: se queda hasta que se toque o llegue otro. */
  show(toast: Toast, { sticky = false } = {}): void {
    this.clear();
    this.current.set(toast);
    this.sticky = sticky;
    this.startTimer();
  }

  private startTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.current() || this.sticky || document.visibilityState === 'hidden') return;
    this.timer = setTimeout(() => {
      this.clear();
    }, TOAST_MS);
  }

  clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.current.set(null);
  }
}
