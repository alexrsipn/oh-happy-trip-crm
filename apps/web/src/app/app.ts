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
      <oht-loading-stars />
    }
  `,
})
export class App {
  protected readonly loading = inject(LoadingService);

  constructor() {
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
