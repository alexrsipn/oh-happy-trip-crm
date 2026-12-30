import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { authErrorMessage } from '../auth/auth-errors';
import { AuthService } from '../auth/auth.service';

@Component({
  selector: 'oht-login-page',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="pagina pila">
      <h1>Oh Happy Trip</h1>
      <section class="tarjeta pila">
        <p>
          Entra con la llave de acceso de este teléfono: Face ID, huella o el código del equipo.
        </p>
        <button type="button" class="boton" [disabled]="busy()" (click)="login()">
          {{ busy() ? 'Esperando tu llave…' : 'Entrar con llave de acceso' }}
        </button>
        @if (error(); as message) {
          <p class="error" role="alert">{{ message }}</p>
        }
      </section>
      <p><a routerLink="/recuperar">¿Cambiaste de teléfono? Usa un código de recuperación</a></p>
      <p class="tenue">¿Es tu primera vez? Abre el enlace de invitación que te enviaron.</p>
    </main>
  `,
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async login(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.login();
      await this.router.navigateByUrl('/');
    } catch (error) {
      this.error.set(authErrorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
