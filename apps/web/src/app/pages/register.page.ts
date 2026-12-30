import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  signal,
  type OnInit,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { authErrorMessage } from '../auth/auth-errors';
import { AuthService } from '../auth/auth.service';
import { RecoveryCodes } from './recovery-codes';

/**
 * Alta de una llave en este teléfono. Con invitación (`/invitacion#CODIGO`) o con un código de
 * recuperación (`/recuperar`). El código viaja después del #, así que no llega a ningún servidor.
 */
@Component({
  selector: 'oht-register-page',
  imports: [FormsModule, RouterLink, RecoveryCodes],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="pagina pila">
      <h1>{{ kind() === 'invite' ? 'Te damos la bienvenida' : 'Recuperar acceso' }}</h1>
      @if (recoveryCodes(); as codes) {
        <oht-recovery-codes [codes]="codes" (done)="finish()" />
      } @else {
        <form class="tarjeta pila" (ngSubmit)="register()">
          <p>
            @if (kind() === 'invite') {
              Crea la llave de acceso de este teléfono. Después entrarás solo con Face ID, huella o
              el código del equipo.
            } @else {
              Escribe uno de tus códigos de recuperación para registrar la llave de este teléfono.
              El código se gasta al usarlo.
            }
          </p>
          <div>
            <label for="codigo">{{
              kind() === 'invite' ? 'Código de invitación' : 'Código de recuperación'
            }}</label>
            <input
              id="codigo"
              name="codigo"
              type="text"
              autocomplete="one-time-code"
              autocapitalize="characters"
              spellcheck="false"
              placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
              required
              [(ngModel)]="code"
            />
          </div>
          <button type="submit" class="boton" [disabled]="busy() || !code()">
            {{ busy() ? 'Esperando tu llave…' : 'Crear llave de acceso' }}
          </button>
          @if (error(); as message) {
            <p class="error" role="alert">{{ message }}</p>
          }
        </form>
        <p><a routerLink="/entrar">Ya tengo llave en este teléfono</a></p>
      }
    </main>
  `,
})
export class RegisterPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** De la ruta (app.routes.ts). */
  readonly kind = input.required<'invite' | 'recovery'>();

  protected readonly code = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly recoveryCodes = signal<string[] | null>(null);

  ngOnInit(): void {
    const fragment = window.location.hash.slice(1);
    if (fragment) {
      this.code.set(decodeURIComponent(fragment));
      // Que el código no quede en la barra ni en el historial.
      history.replaceState(history.state, '', window.location.pathname);
    }
  }

  protected async register(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const result = await this.auth.register(this.kind(), this.code());
      this.code.set('');
      if (result.recoveryCodes) this.recoveryCodes.set(result.recoveryCodes);
      else await this.finish();
    } catch (error) {
      this.error.set(authErrorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async finish(): Promise<void> {
    this.recoveryCodes.set(null);
    await this.router.navigateByUrl('/');
  }
}
