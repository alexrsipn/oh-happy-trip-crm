import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../auth/auth.service';

/** Inicio provisional: la lista de clientes llega en la tarea 8. */
@Component({
  selector: 'oht-home-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="pagina pila">
      <h1>Hola, {{ auth.user()?.name }}</h1>
      <section class="tarjeta pila">
        <p>
          Entraste como <strong>{{ roleLabel() }}</strong>.
        </p>
        <p>Muy pronto aquí verás tus clientes.</p>
        <button type="button" class="boton secundario" [disabled]="busy()" (click)="logout()">
          {{ busy() ? 'Cerrando sesión…' : 'Cerrar sesión' }}
        </button>
        @if (error()) {
          <p class="error" role="alert">
            No se pudo cerrar la sesión. Revisa tu conexión y vuelve a intentar.
          </p>
        }
      </section>
    </main>
  `,
})
export class HomePage {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly roleLabel = computed(() =>
    this.auth.user()?.role === 'owner' ? 'dueña' : 'administrador',
  );

  protected readonly busy = signal(false);
  protected readonly error = signal(false);

  protected async logout(): Promise<void> {
    this.busy.set(true);
    this.error.set(false);
    try {
      await this.auth.logout();
    } catch {
      // La sesión sigue abierta en el servidor: quedarse aquí y decirlo.
      this.error.set(true);
      return;
    } finally {
      this.busy.set(false);
    }
    await this.router.navigateByUrl('/entrar');
  }
}
