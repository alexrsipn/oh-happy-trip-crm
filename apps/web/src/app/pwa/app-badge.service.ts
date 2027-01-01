import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { UnreadCountResponse } from '@oht/shared';
import { firstValueFrom } from 'rxjs';
import { isStandalone } from './display-mode';

/**
 * Número del ícono (docs/diseno.md, Avisos): los clientes sin abrir de quien entró. Se pide al
 * entrar, al volver a la app y al abrir un cliente; el service worker lo pone al llegar un aviso.
 * Solo con la app instalada: en una pestaña del navegador no hay ícono que marcar.
 */
@Injectable({ providedIn: 'root' })
export class AppBadge {
  private readonly http = inject(HttpClient);

  private supported(): boolean {
    return 'setAppBadge' in navigator && isStandalone();
  }

  async refresh(): Promise<void> {
    if (!this.supported()) return;
    try {
      const { unread } = await firstValueFrom(
        this.http.get<UnreadCountResponse>('/api/leads/unread-count'),
      );
      await (unread > 0 ? navigator.setAppBadge(unread) : navigator.clearAppBadge());
    } catch {
      // Sin red o sin permiso: se queda el número anterior hasta la próxima vez.
    }
  }

  /** Al cerrar sesión no queda el número de la persona anterior. */
  clear(): void {
    if ('clearAppBadge' in navigator) navigator.clearAppBadge().catch(() => undefined);
  }
}
