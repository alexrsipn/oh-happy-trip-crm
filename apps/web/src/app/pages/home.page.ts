import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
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
        <button type="button" class="boton secundario" (click)="logout()">Cerrar sesión</button>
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

  protected async logout(): Promise<void> {
    try {
      await this.auth.logout();
    } finally {
      await this.router.navigateByUrl('/entrar');
    }
  }
}
