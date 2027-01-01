import { Injectable, signal } from '@angular/core';

/**
 * Dónde flotan los avisos de abajo, siempre encima de la barra que esté a la vista. `Shell` informa cuánto tapa su barra inferior (0 si va al
 * costado o si el detalle la cubre) y que hay sesión: el aviso de versión nueva solo sale ahí.
 */
@Injectable({ providedIn: 'root' })
export class NoticeLayout {
  readonly navInset = signal(0);
  /** Alto de la barra de acciones del detalle; 0 si no está. */
  readonly actionsInset = signal(0);
  readonly inShell = signal(false);
}
