import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  input,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { isNetworkError } from '../pwa/connection.service';
import { ConnectionService } from '../pwa/connection.service';
import { OfflineState } from '../pwa/offline-state';

/** Solo rutas de la propia app: `volver` llega en la dirección. */
export function safeReturnUrl(value: string | undefined): string {
  return value && /^\/(?![/\\])/.test(value) ? value : '/';
}

/**
 * Abrir la app sin red (docs/diseno.md, App instalada): sin saber si hay sesión, se dice en
 * lugar de mandar a Entrar. Al volver la red, o con «Reintentar», sigue a donde iba.
 */
@Component({
  selector: 'oht-offline-page',
  imports: [OfflineState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="pagina">
      <h1>Oh Happy Trip</h1>
      <oht-offline-state (retry)="retry()" />
      @if (busy()) {
        <p class="tenue" role="status">Intentando…</p>
      }
    </main>
  `,
  styles: `
    h1 {
      text-align: center;
    }
    p {
      text-align: center;
    }
  `,
})
export class OfflinePage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  /** De `?volver=`, con `withComponentInputBinding`. */
  readonly volver = input<string>();
  protected readonly busy = signal(false);

  constructor() {
    const stop = inject(ConnectionService).onReconnect(() => void this.retry());
    inject(DestroyRef).onDestroy(stop);
  }

  protected async retry(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      const user = await this.auth.refresh();
      await this.router.navigateByUrl(user ? safeReturnUrl(this.volver()) : '/entrar');
    } catch (error) {
      // Sigue sin red: se queda aquí.
      if (!isNetworkError(error)) throw error;
    } finally {
      this.busy.set(false);
    }
  }
}
