import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { DetailState } from '../clients/detail-state';
import { Icon } from '../ui/icon';

/**
 * Marco de las pantallas con sesión. docs/diseno.md: en la fase 1 la barra lleva solo Hoy y
 * Clientes; «+», Viajes y Ganancias llegan en su fase. El detalle se pone encima y la tapa.
 */
@Component({
  selector: 'oht-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="contenido"><router-outlet /></div>
    <nav aria-label="Secciones" [inert]="detail.open()">
      <a
        routerLink="/"
        routerLinkActive="activa"
        [routerLinkActiveOptions]="{ exact: true }"
        ariaCurrentWhenActive="page"
        aria-label="Hoy"
        ><oht-icon name="castle"
      /></a>
      <a
        routerLink="/clientes"
        routerLinkActive="activa"
        ariaCurrentWhenActive="page"
        aria-label="Clientes"
        ><oht-icon name="people"
      /></a>
    </nav>
  `,
  styles: `
    :host {
      position: fixed;
      inset: 0;
      display: flex;
      flex-direction: column;
      background: #fff;
    }
    .contenido {
      position: relative;
      flex: 1;
      min-height: 0;
    }
    nav {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      background: #fff;
      border-top: 1px solid var(--linea);
      padding: 0.375rem 0.375rem calc(20px + env(safe-area-inset-bottom));
    }
    a {
      height: 3.25rem;
      display: grid;
      justify-items: center;
      align-content: center;
      gap: 0.25rem;
      color: #5d7684;
      border-radius: 0.75rem;
    }
    a ::ng-deep svg {
      width: 1.75rem;
      height: 1.75rem;
    }
    a.activa {
      color: var(--azul-profundo);
    }
    a.activa ::ng-deep svg {
      fill: #b5dafa;
    }
    a.activa::after {
      content: '';
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--azul);
    }
  `,
})
export class Shell {
  /** Con el detalle encima, la barra queda tapada: el foco no debe llegar a ella. */
  protected readonly detail = inject(DetailState);
}
