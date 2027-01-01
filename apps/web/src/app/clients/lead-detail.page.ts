import { HttpErrorResponse } from '@angular/common/http';
import {
  afterNextRender,
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { leadStatusName, type LeadDetail, type LeadListItem } from '@oht/shared';
import {
  ageLabel,
  answerText,
  arrivedLabel,
  businessDate,
  displayName,
  eventText,
  initials,
  instantLabel,
  partyLabel,
  PRIORITY_NAMES,
  tripDates,
} from '../leads/format';
import { LeadsApi } from '../leads/leads.api';
import { Icon } from '../ui/icon';
import { LoadingService } from '../ui/loading.service';
import { ConnectionService } from '../pwa/connection.service';
import { OfflineState } from '../pwa/offline-state';
import { onReturnToApp } from '../ui/on-return';
import { AppBadge } from '../pwa/app-badge.service';
import { Viewport } from '../ui/viewport';
import { DETAIL_TRANSITION_MS, DetailState, prefersReducedMotion } from './detail-state';

type Tab = 'viaje' | 'respuestas' | 'historial';

const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'viaje', label: 'Viaje' },
  { id: 'respuestas', label: 'Respuestas' },
  { id: 'historial', label: 'Historial' },
];

/**
 * Detalle de un cliente (docs/diseno.md, Detalle). Entra desde la derecha encima de la lista,
 * que no se destruye. En la fase 1 es de solo lectura: sin barra de acciones.
 */
@Component({
  selector: 'oht-lead-detail-page',
  imports: [Icon, OfflineState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'region',
    '[attr.aria-label]': 'notFound() ? "Cliente no encontrado" : "Detalle de " + name()',
    '[class.dentro]': 'entered()',
    '(keydown.escape)': 'back()',
  },
  templateUrl: './lead-detail.page.html',
  styleUrl: './lead-detail.page.css',
})
export class LeadDetailPage {
  private readonly api = inject(LeadsApi);
  private readonly badge = inject(AppBadge);
  protected readonly connection = inject(ConnectionService);
  private readonly loading = inject(LoadingService);
  private readonly state = inject(DetailState);
  private readonly viewport = inject(Viewport);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly backButton = viewChild.required<ElementRef<HTMLButtonElement>>('backButton');
  private readonly title = viewChild<ElementRef<HTMLElement>>('title');
  private readonly tabsRow = viewChild<ElementRef<HTMLElement>>('tabsRow');

  /** De la ruta /clientes/:id. */
  readonly id = input.required<string>();

  protected readonly tabs = TABS;
  protected readonly tab = signal<Tab>('viaje');
  protected readonly tabIndex = computed(() => TABS.findIndex((t) => t.id === this.tab()));
  protected readonly entered = signal(false);
  protected readonly scrolled = signal(false);
  protected readonly full = signal<LeadDetail | null>(null);
  protected readonly notFound = signal(false);
  protected readonly failed = signal(false);
  /** Muy angosto, las pestañas se recorren de lado: el borde con más pestañas se desvanece. */
  protected readonly tabsBefore = signal(false);
  protected readonly tabsAfter = signal(false);
  private readonly now = new Date();
  private readonly year = Number(businessDate(this.now).slice(0, 4));
  private leaving = false;
  private scrollFrame = 0;

  /** Lo que ya trajo la lista se muestra de inmediato; el resto llega sin pantalla de carga. */
  protected readonly lead = computed<LeadListItem | LeadDetail | null>(
    () => this.full() ?? this.api.cached(this.id()) ?? null,
  );
  protected readonly name = computed(() => displayName(this.lead()?.name ?? null));
  protected readonly letters = computed(() => initials(this.lead()?.name ?? null));
  protected readonly statusName = computed(() => {
    const l = this.lead();
    return l ? leadStatusName(l.status) : '';
  });
  protected readonly dates = computed(() => {
    const l = this.lead();
    return l ? tripDates(l.startDate, l.endDate, this.year) : '';
  });
  protected readonly party = computed(() => partyLabel(this.lead()?.partySize ?? null));
  /** «llegó hace 5 días», para el encabezado: cuánto lleva esperando es lo que más urge. */
  protected readonly waited = computed(() => {
    const l = this.lead();
    return l ? arrivedLabel(l.createdAt, this.now) : '';
  });
  protected readonly arrived = computed(() => {
    const l = this.lead();
    return l ? `${instantLabel(l.createdAt)} (${ageLabel(l.createdAt, this.now)})` : '';
  });
  protected readonly priority = computed(() => {
    const p = this.full()?.priority;
    return p ? (PRIORITY_NAMES[p] ?? p) : null;
  });

  protected readonly answerText = answerText;
  protected readonly eventText = eventText;
  protected readonly instantLabel = instantLabel;

  constructor() {
    effect(() => {
      const id = this.id();
      untracked(() => {
        this.full.set(null);
        this.notFound.set(false);
        // Junto a la lista, el mismo detalle pasa de un cliente a otro: empieza en Viaje y arriba.
        this.tab.set('viaje');
        const view = this.host.nativeElement.querySelector('.vista');
        if (view) view.scrollTop = 0;
        void this.load(id);
      });
    });
    onReturnToApp(() => void this.load(this.id(), true));
    // Las pestañas aparecen con el cliente; desde ahí se sabe si sobran a los lados.
    afterRenderEffect(() => {
      this.lead();
      this.tabsScrolled();
    });

    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      // Un cuadro después de montar, para que el navegador vea la posición inicial y anime.
      const frame = requestAnimationFrame(() => {
        this.entered.set(true);
        this.state.open.set(true);
        // Junto a la lista el foco se queda en ella, para seguir recorriéndola con las flechas.
        if (!this.viewport.split()) this.backButton().nativeElement.focus({ preventScroll: true });
      });
      destroyRef.onDestroy(() => {
        cancelAnimationFrame(frame);
        cancelAnimationFrame(this.scrollFrame);
      });
    });
    destroyRef.onDestroy(() => {
      // También si se sale con el gesto o el botón atrás del navegador.
      this.state.open.set(false);
      const target = this.state.returnFocus;
      this.state.returnFocus = null;
      if (target?.isConnected) target.focus({ preventScroll: true });
    });
  }

  private async load(id: string, quiet = false): Promise<void> {
    // Sin renglón de la lista (enlace directo), la espera puede mostrar la animación.
    const showWait = !quiet && !this.api.cached(id);
    try {
      const work = this.api.detail(id);
      const detail = await (showWait ? this.loading.track(work) : work);
      if (id !== this.id()) return;
      this.full.set(detail);
      this.failed.set(false);
      // Abrirlo lo marca como abierto para quien lo abrió. Si falla, sigue marcado y se
      // intenta de nuevo la próxima vez que se abra.
      // El número del ícono baja en cuanto el servidor lo registra (docs/diseno.md, Avisos).
      if (this.api.isUnread(detail))
        this.api
          .markRead(id)
          .then(() => this.badge.refresh())
          .catch(() => undefined);
    } catch (error) {
      if (id !== this.id()) return;
      if (error instanceof HttpErrorResponse && error.status === 404) this.notFound.set(true);
      else if (!this.full()) this.failed.set(true);
    }
  }

  protected tabsScrolled(): void {
    const row = this.tabsRow()?.nativeElement;
    this.tabsBefore.set(!!row && row.scrollLeft > 1);
    this.tabsAfter.set(!!row && row.scrollLeft + row.clientWidth < row.scrollWidth - 1);
  }

  protected retry(): void {
    this.failed.set(false);
    void this.load(this.id());
  }

  /**
   * El nombre pasa a la barra superior en cuanto el del encabezado deja de verse completo.
   * Así funciona también en una pestaña corta, que casi no se desplaza.
   */
  protected onScroll(event: Event): void {
    if (this.scrollFrame) return;
    const view = event.target as HTMLElement;
    this.scrollFrame = requestAnimationFrame(() => {
      this.scrollFrame = 0;
      const title = this.title()?.nativeElement;
      if (!title) return;
      this.scrolled.set(title.getBoundingClientRect().top < view.getBoundingClientRect().top);
    });
  }

  /** Volver invierte el movimiento y después cambia de ruta; la lista sigue donde estaba. */
  protected back(): void {
    if (this.leaving) return;
    this.leaving = true;
    this.entered.set(false);
    this.state.open.set(false);
    const go = () => {
      void this.router.navigate(['..'], {
        relativeTo: this.route,
        queryParamsHandling: 'preserve',
      });
    };
    // Junto a la lista no hay animación de salida.
    if (prefersReducedMotion() || this.viewport.split()) {
      go();
      return;
    }
    const el = this.host.nativeElement;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      el.removeEventListener('transitionend', onEnd);
      go();
    };
    const onEnd = (e: TransitionEvent) => {
      if (e.target === el && e.propertyName === 'transform') finish();
    };
    el.addEventListener('transitionend', onEnd);
    setTimeout(finish, DETAIL_TRANSITION_MS);
  }

  protected selectTab(tab: Tab): void {
    this.tab.set(tab);
  }

  /** Flechas, Inicio y Fin entre pestañas (patrón de pestañas de WAI-ARIA). */
  protected tabKey(event: KeyboardEvent): void {
    const keys: Record<string, number> = {
      ArrowRight: this.tabIndex() + 1,
      ArrowLeft: this.tabIndex() - 1,
      Home: 0,
      End: TABS.length - 1,
    };
    const next = keys[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const tab = TABS[(next + TABS.length) % TABS.length];
    if (!tab) return;
    this.tab.set(tab.id);
    this.host.nativeElement.querySelector<HTMLElement>(`#pestana-${tab.id}`)?.focus();
  }
}
