import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import type { LeadStatusId, LeadSummary } from '@oht/shared';
import { AuthService } from '../auth/auth.service';
import { LeadsApi } from '../leads/leads.api';
import { Icon, type IconName } from '../ui/icon';
import { LoadingService } from '../ui/loading.service';
import { onReturnToApp } from '../ui/on-return';
import { AccountSheet } from './account-sheet';
import { HeroArt } from './hero-art';

/** docs/diseno.md, fase 1: solo las categorías que ya tienen datos. */
const CATEGORIES: readonly { status: LeadStatusId; label: string; icon: IconName }[] = [
  { status: 'nuevo', label: 'Por contactar', icon: 'inbox' },
  { status: 'por_cotizar', label: 'Por cotizar', icon: 'pen' },
  { status: 'cotizacion_enviada', label: 'Cotización enviada', icon: 'chat' },
  { status: 'en_espera', label: 'En espera', icon: 'hourglass' },
];

/** La ilustración ocupa 40 % del alto y se encoge hasta 76 px. */
const HERO_SHARE = 0.4;
const HERO_MIN_PX = 76;

@Component({
  selector: 'oht-today-page',
  imports: [RouterLink, Icon, HeroArt, AccountSheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header #hero class="hero">
      <oht-hero-art class="arte" />
      <div class="saludo">
        <h1>Hola, {{ firstName() }}</h1>
        <p>¿A quién harás viajar hoy?</p>
      </div>
      <oht-account-sheet class="cuenta" />
    </header>
    <main #view class="vista">
      <h2 class="solo-lector">Tus clientes por etapa</h2>
      <ul class="mosaico">
        @for (c of categories; track c.status) {
          <li>
            <a
              class="ficha st-{{ c.status }}"
              routerLink="/clientes"
              [queryParams]="{ estado: c.status }"
            >
              <oht-icon [name]="c.icon" />
              <strong>{{ count(c.status) }}</strong>
              <span>{{ c.label }}</span>
            </a>
          </li>
        }
      </ul>
      @if (failed()) {
        <div class="aviso" role="alert">
          <p>No se pudieron cargar tus clientes. Revisa tu conexión.</p>
          <button type="button" class="boton secundario" (click)="load()">Reintentar</button>
        </div>
      }
    </main>
  `,
  styleUrl: './today.page.css',
})
export class TodayPage {
  private readonly auth = inject(AuthService);
  private readonly api = inject(LeadsApi);
  private readonly loading = inject(LoadingService);
  private readonly hero = viewChild.required<ElementRef<HTMLElement>>('hero');
  private readonly view = viewChild.required<ElementRef<HTMLElement>>('view');

  protected readonly categories = CATEGORIES;
  protected readonly summary = signal<LeadSummary | null>(null);
  protected readonly failed = signal(false);
  protected readonly firstName = computed(
    () => this.auth.user()?.name.trim().split(/\s+/)[0] ?? '',
  );

  constructor() {
    void this.load(true);
    onReturnToApp(() => void this.load());
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      destroyRef.onDestroy(this.followScroll());
    });
  }

  protected count(status: LeadStatusId): string {
    const s = this.summary();
    return s ? String(s.counts[status]) : '';
  }

  /** La primera carga puede mostrar la animación; las demás se hacen sin interrumpir. */
  async load(first = false): Promise<void> {
    try {
      const request = this.api.summary();
      this.summary.set(await (first ? this.loading.track(request) : request));
      this.failed.set(false);
    } catch {
      // Si ya había conteos, se quedan; solo se avisa cuando no hay nada que mostrar.
      if (!this.summary()) this.failed.set(true);
    }
  }

  /**
   * La altura de la ilustración depende solo del desplazamiento. El contenido tiene arriba el
   * espacio de la ilustración completa, así que encogerla no lo mueve.
   */
  private followScroll(): () => void {
    const hero = this.hero().nativeElement;
    const view = this.view().nativeElement;
    let full = 0;
    let frame = 0;
    const apply = () => {
      frame = 0;
      const range = Math.max(1, full - HERO_MIN_PX);
      const k = Math.min(1, Math.max(0, view.scrollTop / range));
      hero.style.setProperty('--k', k.toFixed(3));
      hero.style.height = `calc(${String(Math.round(full - k * range))}px + env(safe-area-inset-top))`;
    };
    const measure = () => {
      full = Math.max(HERO_MIN_PX + 1, Math.round(view.clientHeight * HERO_SHARE));
      view.style.paddingTop = `calc(${String(full + 16)}px + env(safe-area-inset-top))`;
      apply();
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(apply);
    };
    const resize = new ResizeObserver(measure);
    resize.observe(view);
    view.addEventListener('scroll', onScroll, { passive: true });
    measure();
    return () => {
      resize.disconnect();
      view.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }
}
