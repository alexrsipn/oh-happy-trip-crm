import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationStart,
  Router,
  RouterOutlet,
} from '@angular/router';
import { BottomNotices } from './pwa/bottom-notices';
import { prefersReducedMotion } from './clients/detail-state';
import { LoadingService } from './ui/loading.service';
import { LoadingStars } from './ui/loading-stars';

@Component({
  imports: [RouterOutlet, LoadingStars, BottomNotices],
  selector: 'oht-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <router-outlet />
    <oht-bottom-notices />
    @if (loading.visible()) {
      <oht-loading-stars animate.leave="se-va" />
    }
  `,
  styles: `
    /* DESIGN.md, Carga: al terminar, la capa se desvanece y ya deja tocar lo de abajo. */
    .se-va {
      pointer-events: none;
      animation: desvanecer 0.35s ease-out forwards;
    }
    @keyframes desvanecer {
      to {
        opacity: 0;
      }
    }
  `,
})
export class App {
  protected readonly loading = inject(LoadingService);

  constructor() {
    // Con movimiento reducido el nombre sale ya escrito: no hay animación que esperar.
    if (!prefersReducedMotion()) this.loading.intro();
    // Una navegación que espera (por ejemplo, el guard preguntando por la sesión) también cuenta.
    let end: (() => void) | null = null;
    const subscription = inject(Router).events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        end?.();
        end = this.loading.begin();
      } else if (
        event instanceof NavigationEnd ||
        event instanceof NavigationCancel ||
        event instanceof NavigationError
      ) {
        end?.();
        end = null;
      }
    });
    inject(DestroyRef).onDestroy(() => {
      subscription.unsubscribe();
      end?.();
    });
  }
}
