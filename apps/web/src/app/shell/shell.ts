import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { SwPush } from '@angular/service-worker';
import { AuthService } from '../auth/auth.service';
import { AddClient } from '../clients/add-client';
import { ClientsMemory } from '../clients/clients-memory';
import { DetailState } from '../clients/detail-state';
import { Icon } from '../ui/icon';
import { Viewport } from '../ui/viewport';
import { WorkModeService } from '../mode/work-mode.service';
import { AppBadge } from '../pwa/app-badge.service';
import { isStandalone } from '../pwa/display-mode';
import { NoticeLayout } from '../pwa/notice-layout';
import { PushService } from '../pwa/push.service';
import { onReturnToApp } from '../ui/on-return';
import { AccountSheet } from './account-sheet';

/**
 * Marco de las pantallas con sesión. docs/diseno.md: en la fase 2 la barra lleva Hoy, Clientes y
 * «+», más las iniciales de la cuenta; Viajes y Ganancias llegan en su fase.
 * Con menos de 700 px va abajo y el detalle la tapa; desde 700 px va al costado y queda a la vista.
 */
@Component({
  selector: 'oht-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, AddClient, Icon, AccountSheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="contenido"><router-outlet /></div>
    <nav #nav aria-label="Secciones" [inert]="detail.open() && !viewport.rail()">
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
        [queryParams]="memory.params()"
        routerLinkActive="activa"
        ariaCurrentWhenActive="page"
        aria-label="Clientes"
        ><oht-icon name="people"
      /></a>
      <oht-add-client />
      <oht-account-sheet class="cuenta" />
    </nav>
  `,
  styles: `
    :host {
      position: fixed;
      inset: 0;
      display: flex;
      flex-direction: column;
      background: var(--blanco);
    }
    .contenido {
      position: relative;
      flex: 1;
      min-height: 0;
      min-width: 0;
      /* La lista se recorre a la izquierda bajo el detalle: no debe pasar sobre la barra lateral. */
      overflow: hidden;
    }
    nav {
      display: grid;
      /* Una columna por elemento: «+» solo está en modo app. */
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
      background: var(--blanco);
      border-top: 1px solid var(--linea);
      padding: 0.375rem 0.375rem calc(20px + env(safe-area-inset-bottom));
    }
    /* docs/diseno.md, Pantallas grandes: barra lateral de 84 px, con las iniciales al final. */
    @media (min-width: 700px) {
      :host {
        flex-direction: row;
      }
      nav {
        order: -1;
        flex: none;
        width: calc(84px + env(safe-area-inset-left));
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
        border-top: 0;
        border-right: 1px solid var(--linea);
        padding: calc(20px + env(safe-area-inset-top)) 0 calc(20px + env(safe-area-inset-bottom))
          env(safe-area-inset-left);
      }
      a {
        width: 3.5rem;
      }
      .cuenta {
        margin-top: auto;
      }
    }
    a {
      height: 3.25rem;
      display: grid;
      justify-items: center;
      align-content: center;
      gap: 0.25rem;
      color: var(--nav-inactiva);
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
      fill: var(--relleno-activo);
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
  /** Con el detalle encima, la barra inferior queda tapada: el foco no debe llegar a ella. */
  protected readonly detail = inject(DetailState);
  protected readonly viewport = inject(Viewport);
  /** Clientes regresa con el filtro y la búsqueda de la última visita. */
  protected readonly memory = inject(ClientsMemory);

  private readonly destroyRef = inject(DestroyRef);
  private readonly nav = viewChild.required<ElementRef<HTMLElement>>('nav');

  constructor() {
    // El modo de trabajo se lee al entrar y al volver a la app (docs/diseno.md, Modo de trabajo).
    const workMode = inject(WorkModeService);
    void workMode.refresh();
    onReturnToApp(() => void workMode.refresh());

    // Avisos de cliente nuevo (docs/diseno.md, Avisos). El número del ícono se pide en los mismos
    // momentos que el modo. La dueña, con la app instalada, deja lista la llave para «Activar
    // avisos» y liga de nuevo su dispositivo a esta sesión.
    const badge = inject(AppBadge);
    void badge.refresh();
    onReturnToApp(() => void badge.refresh());
    if (inject(AuthService).user()?.role === 'owner' && isStandalone()) {
      const push = inject(PushService);
      void push.prepare().then(() => push.resync());
    }
    // Tocar un aviso con la app ya abierta la enfoca; aquí se lleva al cliente sin recargar.
    const router = inject(Router);
    // Sin service worker (ng serve, demo, pruebas) no hay avisos que tocar.
    inject(SwPush, { optional: true })
      ?.notificationClicks.pipe(takeUntilDestroyed())
      .subscribe(({ notification }) => {
        const leadId = (notification.data as { leadId?: unknown } | undefined)?.leadId;
        if (typeof leadId === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(leadId))
          void router.navigate(['/clientes', leadId]);
      });

    // Los avisos de abajo (pwa/bottom-notices.ts) flotan encima de la barra inferior cuando se ve.
    const layout = inject(NoticeLayout);
    const navHeight = signal(0);
    layout.inShell.set(true);
    afterNextRender(() => {
      const nav = this.nav().nativeElement;
      navHeight.set(nav.offsetHeight);
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => {
        navHeight.set(nav.offsetHeight);
      });
      observer.observe(nav);
      this.destroyRef.onDestroy(() => {
        observer.disconnect();
      });
    });
    effect(() => {
      const covers = !this.viewport.rail() && !this.detail.open();
      layout.navInset.set(covers ? navHeight() : 0);
    });
    this.destroyRef.onDestroy(() => {
      layout.inShell.set(false);
      layout.navInset.set(0);
    });
  }
}
