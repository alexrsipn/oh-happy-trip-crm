import { HttpClient, HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { isWorkMode, SHEET_MODE_ERROR, type WorkMode, type WorkModeResponse } from '@oht/shared';
import { catchError, firstValueFrom, throwError } from 'rxjs';

/**
 * Modo de trabajo (docs/diseno.md, Modo de trabajo). La app lo lee al entrar y al volver a ella,
 * y oculta lo que no aplica. No hay control para cambiarlo: lo cambia Alex desde la terminal.
 *
 * Empieza en `hoja` y se queda ahí mientras no se sepa otra cosa: ante la duda no se muestran
 * acciones. Si una lectura posterior falla (sin señal), conserva el último modo conocido; la
 * API rechaza igual cualquier cambio fuera de modo.
 */
@Injectable({ providedIn: 'root' })
export class WorkModeService {
  private readonly http = inject(HttpClient);

  readonly mode = signal<WorkMode>('hoja');
  /** Estados, WhatsApp, edición y alta (fase 2, tareas 4 a 7) solo se muestran en modo app. */
  readonly canEdit = computed(() => this.mode() === 'app');

  async refresh(): Promise<void> {
    try {
      const { mode } = await firstValueFrom(this.http.get<WorkModeResponse>('/api/work-mode'));
      if (isWorkMode(mode)) this.mode.set(mode);
    } catch {
      // Se queda como estaba.
    }
  }

  /** Al cerrar sesión, de vuelta al valor seguro. */
  clear(): void {
    this.mode.set('hoja');
  }
}

/** La API rechazó un cambio porque el modo pasó a hoja: la app lo nota en ese momento. */
export function isSheetModeError(error: unknown): boolean {
  return (
    error instanceof HttpErrorResponse &&
    error.status === 409 &&
    (error.error as { error?: unknown } | null)?.error === SHEET_MODE_ERROR
  );
}

/**
 * Con un 409 `sheet_mode`, pasa la app a modo hoja para que oculte las acciones. El error sigue
 * su camino: cada pantalla que escribe muestra el aviso y deja visible lo escrito (tarea 4).
 */
export const workModeInterceptor: HttpInterceptorFn = (req, next) => {
  const workMode = inject(WorkModeService);
  return next(req).pipe(
    catchError((error: unknown) => {
      if (isSheetModeError(error)) workMode.mode.set('hoja');
      return throwError(() => error);
    }),
  );
};
