import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { catchError, tap, throwError } from 'rxjs';

/** Cuánto se queda la franja verde después de volver la red (docs/diseno.md). */
export const BACK_ONLINE_MS = 3000;
/** Sin red por un error de la API, pero el navegador dice que hay: se vuelve a probar cada tanto. */
export const PROBE_MS = 15_000;

export type StripState = 'offline' | 'back' | null;

/**
 * Conexión (docs/diseno.md, App instalada). Sin red cuando el navegador lo dice o cuando una
 * llamada a /api/ no llega (status 0). Al volver, avisa a quien escuche con `onReconnect`.
 */
@Injectable({ providedIn: 'root' })
export class ConnectionService {
  readonly online = signal(navigator.onLine);
  /** Lo que muestra la franja de abajo. */
  readonly strip = signal<StripState>(navigator.onLine ? null : 'offline');

  private readonly listeners = new Set<() => void>();
  private backTimer: ReturnType<typeof setTimeout> | null = null;
  private probeTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    const offline = () => {
      this.markOffline();
    };
    const online = () => {
      this.markOnline();
    };
    addEventListener('offline', offline);
    addEventListener('online', online);
    inject(DestroyRef).onDestroy(() => {
      removeEventListener('offline', offline);
      removeEventListener('online', online);
      this.stopTimers();
    });
  }

  /** Llama a `listener` cada vez que vuelve la red. Devuelve cómo dejar de escuchar. */
  onReconnect(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  markOffline(): void {
    if (this.backTimer) clearTimeout(this.backTimer);
    this.backTimer = null;
    this.strip.set('offline');
    if (!this.online()) return;
    this.online.set(false);
    // Si el navegador cree que hay red, no habrá evento `online`: se prueba con /api/health.
    this.probeTimer ??= setInterval(() => void this.probe(), PROBE_MS);
  }

  markOnline(): void {
    if (this.online()) return;
    this.online.set(true);
    if (this.probeTimer) clearInterval(this.probeTimer);
    this.probeTimer = null;
    this.strip.set('back');
    this.backTimer = setTimeout(() => {
      this.backTimer = null;
      if (this.online()) this.strip.set(null);
    }, BACK_ONLINE_MS);
    for (const listener of [...this.listeners]) listener();
  }

  private async probe(): Promise<void> {
    if (!navigator.onLine) return;
    try {
      const response = await fetch('/api/health', {
        cache: 'no-store',
        headers: { 'ngsw-bypass': 'true' },
      });
      if (response.ok) this.markOnline();
    } catch {
      // Sigue sin red.
    }
  }

  private stopTimers(): void {
    if (this.backTimer) clearTimeout(this.backTimer);
    if (this.probeTimer) clearInterval(this.probeTimer);
  }
}

/** Un error de red, no una respuesta de la API: la petición no llegó. */
export function isNetworkError(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 0;
}

/**
 * Las llamadas a /api/ no pasan por el service worker (`ngsw-bypass`): así nunca se guardan y,
 * sin red, fallan con status 0 en lugar del 504 que inventaría el worker. Además dicen a
 * `ConnectionService` si hay red.
 */
export const connectionInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith('/api/')) return next(req);
  const connection = inject(ConnectionService);
  return next(req.clone({ setHeaders: { 'ngsw-bypass': 'true' } })).pipe(
    tap(() => {
      connection.markOnline();
    }),
    catchError((error: unknown) => {
      if (isNetworkError(error)) connection.markOffline();
      else if (error instanceof HttpErrorResponse) connection.markOnline();
      return throwError(() => error);
    }),
  );
};
