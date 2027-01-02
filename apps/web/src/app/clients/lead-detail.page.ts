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
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import {
  isFarTrip,
  leadStatusName,
  type LeadDetail,
  type LeadListItem,
  type LeadStatusId,
} from '@oht/shared';
import {
  ageLabel,
  answerGroups,
  answerText,
  arrivedLabel,
  businessDate,
  displayName,
  eventText,
  initials,
  instantLabel,
  partyLabel,
  PRIORITY_NAMES,
  shortDate,
  tripDates,
} from '../leads/format';
import { LeadChanges, type LeadChange } from '../leads/lead-changes';
import { LeadsApi } from '../leads/leads.api';
import { NoteDrafts } from '../leads/note-drafts';
import { WorkModeService } from '../mode/work-mode.service';
import { Icon } from '../ui/icon';
import { LoadingService } from '../ui/loading.service';
import { StarBurst } from '../ui/star-burst';
import { ConnectionService } from '../pwa/connection.service';
import { OfflineState } from '../pwa/offline-state';
import { onReturnToApp } from '../ui/on-return';
import { AppBadge } from '../pwa/app-badge.service';
import { Viewport } from '../ui/viewport';
import { DETAIL_TRANSITION_MS, DetailState, prefersReducedMotion } from './detail-state';
import { EditSheet } from './edit-sheet';
import { FarTrip } from './far-trip';
import { LeadActions } from './lead-actions';
import { LeadRow } from './lead-row';
import { NextContact } from './next-contact';
import { NotesEditor } from './notes-editor';

type Tab = 'viaje' | 'respuestas' | 'historial';

const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'viaje', label: 'Viaje' },
  { id: 'respuestas', label: 'Respuestas' },
  { id: 'historial', label: 'Historial' },
];

/** Lo que tarda el color nuevo en cubrir el encabezado (DESIGN.md, Cambio de estado). */
const WASH_MS = 600;
/** Cuánto dura «Copiado». */
const COPIED_MS = 2000;

/**
 * Detalle de un cliente (docs/diseno.md, Detalle). Entra desde la derecha encima de la lista,
 * que no se destruye. La barra de acciones (lead-actions.ts) solo aparece en modo app.
 */
@Component({
  selector: 'oht-lead-detail-page',
  imports: [
    EditSheet,
    FarTrip,
    Icon,
    LeadActions,
    LeadRow,
    NextContact,
    NotesEditor,
    OfflineState,
    StarBurst,
  ],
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
  private readonly drafts = inject(NoteDrafts);
  protected readonly connection = inject(ConnectionService);
  protected readonly workMode = inject(WorkModeService);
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
  /** El estado del que viene, mientras el color nuevo se extiende sobre él. */
  protected readonly washFrom = signal<LeadStatusId | null>(null);
  protected readonly celebrating = signal(false);
  protected readonly copied = signal<'yes' | 'failed' | null>(null);
  private washTimer: ReturnType<typeof setTimeout> | null = null;
  private copiedTimer: ReturnType<typeof setTimeout> | null = null;
  protected readonly now = new Date();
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
  protected readonly far = computed(() => {
    const l = this.lead();
    return l !== null && isFarTrip(l, businessDate(this.now));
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

  /** Solo en Reservado: al cancelar, la base la conserva pero ya no cuenta. */
  protected readonly reservedOn = computed(() => {
    const d = this.full();
    return d?.status === 'reservado' && d.reservedOn ? shortDate(d.reservedOn, this.year) : null;
  });

  protected readonly answers = computed(() => answerGroups(this.full()?.answers ?? []));

  protected readonly answerText = answerText;
  protected readonly eventText = eventText;
  protected readonly instantLabel = instantLabel;

  constructor() {
    effect(() => {
      const id = this.id();
      untracked(() => {
        this.full.set(null);
        this.notFound.set(false);
        this.stopWash();
        this.celebrating.set(false);
        this.copied.set(null);
        // Junto a la lista, el mismo detalle pasa de un cliente a otro: empieza en Viaje y arriba.
        this.tab.set('viaje');
        const view = this.host.nativeElement.querySelector('.vista');
        if (view) view.scrollTop = 0;
        void this.load(id);
      });
    });
    onReturnToApp(() => void this.load(this.id(), true));
    const changes = inject(LeadChanges);
    changes.groupsChanged.pipe(takeUntilDestroyed()).subscribe(() => {
      this.reload();
    });
    changes.changed.pipe(takeUntilDestroyed()).subscribe((change) => {
      if (change.lead.id === this.id()) this.show(change);
    });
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
      this.stopWash();
      if (this.copiedTimer) clearTimeout(this.copiedTimer);
      if (target?.isConnected) target.focus({ preventScroll: true });
      // El renglón salió del filtro al cambiar de estado: el foco queda en el filtro elegido.
      else if (target) {
        document
          .querySelector<HTMLElement>('oht-clients-page .filtros [aria-pressed=true]')
          ?.focus({ preventScroll: true });
      }
    });
  }

  private async load(id: string, quiet = false): Promise<void> {
    // Sin renglón de la lista (enlace directo), la espera puede mostrar la animación.
    const showWait = !quiet && !this.api.cached(id);
    try {
      const work = this.api.detail(id);
      const detail = await (showWait ? this.loading.track(work) : work);
      if (id !== this.id()) return;
      this.setFull(detail);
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
      if (error instanceof HttpErrorResponse && error.status === 404) {
        this.notFound.set(true);
        // De un cliente que ya no existe no queda nada en el dispositivo.
        this.drafts.remove(id);
      } else if (!this.full()) this.failed.set(true);
    }
  }

  /** Una lectura que salió antes de un cambio puede llegar después: no lo pisa. */
  private setFull(detail: LeadDetail): void {
    const current = this.full();
    if (current?.id === detail.id && current.version > detail.version) return;
    this.full.set(detail);
  }

  private show({ lead, from, action }: LeadChange): void {
    this.setFull(lead);
    this.failed.set(false);
    if (prefersReducedMotion()) return;
    this.stopWash();
    if (from !== lead.status) {
      this.washFrom.set(from);
      this.washTimer = setTimeout(() => {
        this.stopWash();
      }, WASH_MS);
    }
    this.celebrating.set(action === 'reserved');
  }

  private stopWash(): void {
    if (this.washTimer) clearTimeout(this.washTimer);
    this.washTimer = null;
    this.washFrom.set(null);
  }

  protected async copyPhone(phone: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(phone);
      this.copied.set('yes');
    } catch {
      this.copied.set('failed');
    }
    if (this.copiedTimer) clearTimeout(this.copiedTimer);
    this.copiedTimer = setTimeout(() => {
      this.copied.set(null);
    }, COPIED_MS);
  }

  protected reload(): void {
    void this.load(this.id(), true);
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
