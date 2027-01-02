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
import {
  leadStatusName,
  type LeadListItem,
  type LeadStatusId,
  type LeadSummary,
} from '@oht/shared';
import { LeadRow } from '../clients/lead-row';
import { AuthService } from '../auth/auth.service';
import { FOLLOW_UP, type LeadFilter, LeadsApi } from '../leads/leads.api';
import { WorkModeService } from '../mode/work-mode.service';
import { Icon, type IconName } from '../ui/icon';
import { LoadingService } from '../ui/loading.service';
import { ConnectionService } from '../pwa/connection.service';
import { OfflineState } from '../pwa/offline-state';
import { onReturnToApp } from '../ui/on-return';
import { Viewport } from '../ui/viewport';
import { HeroArt } from './hero-art';

/**
 * docs/diseno.md, fase 1: solo las categorías que ya tienen datos. Cada mosaico lleva el nombre
 * del estado que abre, el mismo que su filtro en Clientes.
 */
interface Category {
  status: LeadFilter;
  label: string;
  icon: IconName;
}

const SHEET_CATEGORIES: readonly Category[] = [
  { status: 'nuevo', label: leadStatusName('nuevo'), icon: 'inbox' },
  { status: 'por_cotizar', label: leadStatusName('por_cotizar'), icon: 'pen' },
  { status: 'cotizacion_enviada', label: leadStatusName('cotizacion_enviada'), icon: 'chat' },
  { status: 'en_espera', label: leadStatusName('en_espera'), icon: 'hourglass' },
];

/**
 * En modo app, Volver a escribir toma el lugar de Cotización enviada, que sigue como filtro en
 * Clientes. En modo hoja el próximo contacto no se puede editar.
 */
const APP_CATEGORIES: readonly Category[] = SHEET_CATEGORIES.map((c) =>
  c.status === 'cotizacion_enviada'
    ? { status: FOLLOW_UP, label: 'Volver a escribir', icon: 'chat' }
    : c,
);

/**
 * docs/diseno.md, Pantallas grandes: debajo de las categorías, los más recientes por contactar
 * y por cotizar, con datos de la fase 1. Cada lista lleva el nombre del estado, como su mosaico.
 */
const RECENT: readonly LeadStatusId[] = ['nuevo', 'por_cotizar'];
const RECENT_ROWS = 3;

/**
 * docs/diseno.md: el encabezado ocupa 40 % del alto en el teléfono; desde 700 px, 28 % de la
 * pantalla, entre 230 y 320 px. En los dos casos se encoge hasta 76 px.
 */
const HERO_SHARE = 0.4;
const HERO_WIDE_SHARE = 0.28;
const HERO_WIDE_MIN_PX = 230;
const HERO_WIDE_MAX_PX = 320;
const HERO_MIN_PX = 76;
/** El saludo queda a 16 px del borde inferior; encogido, el título se reduce a 70 %. */
const GREETING_BOTTOM_PX = 16;
const COLLAPSED_SCALE = 0.7;
/** Con texto grande (zoom de página), cuánta ilustración queda a la vista sobre el saludo. */
const ART_ABOVE_GREETING_PX = 72;
/** Transición del velo hacia el cielo, sobre el saludo. */
const VEIL_FADE_PX = 24;
/**
 * Encogida, la ilustración no debe pasar de esta parte de la vista. Con el texto muy grande,
 * el saludo no cabe en ella y la ilustración se va con el contenido, como cualquier página.
 */
const COLLAPSED_MAX_SHARE = 0.2;

@Component({
  selector: 'oht-today-page',
  imports: [RouterLink, Icon, HeroArt, LeadRow, OfflineState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header #hero class="hero">
      <oht-hero-art class="arte" />
      <div #greeting class="saludo">
        <h1>Hola, {{ firstName() }}</h1>
        <p>¿A quién harás viajar hoy?</p>
      </div>
    </header>
    <main #view class="vista">
      <h2 class="solo-lector">Tus clientes por etapa</h2>
      <ul class="mosaico">
        @for (c of categories(); track c.status) {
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
      <div class="recientes">
        @for (s of recentStatuses; track s) {
          <section [attr.aria-labelledby]="'recientes-' + s">
            <h2 [id]="'recientes-' + s">{{ statusName(s) }}</h2>
            @if (recent()[s]; as rows) {
              @if (rows.length) {
                <ul class="renglones">
                  @for (lead of rows; track lead.id) {
                    <li>
                      <oht-lead-row [lead]="lead" [now]="now" [showStatus]="false" [from]="s" />
                    </li>
                  }
                </ul>
              } @else {
                <p class="tenue">No hay clientes en {{ statusName(s) }}.</p>
              }
            } @else if (recentFailed()) {
              <div class="aviso en-linea" role="alert">
                <p>No se pudieron cargar los más recientes.</p>
                <button type="button" class="boton secundario" (click)="loadRecent()">
                  Reintentar
                </button>
              </div>
            }
          </section>
        }
      </div>
      @if (failed() && !connection.online()) {
        <oht-offline-state (retry)="load(); loadRecent()" />
      } @else if (failed()) {
        <div class="aviso" role="alert">
          <p>No se pudieron cargar los conteos. Revisa tu conexión.</p>
          <button type="button" class="boton secundario" (click)="load()">Reintentar</button>
        </div>
      } @else if (stale()) {
        <div class="aviso en-linea" role="alert">
          <p>No se pudo actualizar. Revisa tu conexión.</p>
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
  protected readonly connection = inject(ConnectionService);
  private readonly loading = inject(LoadingService);
  private readonly viewport = inject(Viewport);
  private readonly hero = viewChild.required<ElementRef<HTMLElement>>('hero');
  private readonly view = viewChild.required<ElementRef<HTMLElement>>('view');
  private readonly greeting = viewChild.required<ElementRef<HTMLElement>>('greeting');

  private readonly workMode = inject(WorkModeService);
  protected readonly categories = computed(() =>
    this.workMode.canEdit() ? APP_CATEGORIES : SHEET_CATEGORIES,
  );
  protected readonly recentStatuses = RECENT;
  protected readonly statusName = leadStatusName;
  protected readonly now = new Date();
  /** Los más recientes de cada estado; falta la clave mientras no llegan. */
  protected readonly recent = signal<Partial<Record<LeadStatusId, LeadListItem[]>>>({});
  protected readonly recentFailed = signal(false);
  protected readonly summary = signal<LeadSummary | null>(null);
  protected readonly failed = signal(false);
  /** Hay conteos, pero la última actualización falló: pueden no estar al día. */
  protected readonly stale = signal(false);
  protected readonly firstName = computed(
    () => this.auth.user()?.name.trim().split(/\s+/)[0] ?? '',
  );

  constructor() {
    void this.load(true);
    void this.loadRecent();
    onReturnToApp(() => {
      void this.load();
      void this.loadRecent();
    });
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      destroyRef.onDestroy(this.followScroll());
    });
  }

  protected count(status: LeadFilter): string {
    const s = this.summary();
    // Sin conteo por un error, una raya: un hueco parecería que la pantalla no terminó de pintar.
    if (!s) return this.failed() ? '—' : '';
    return String(status === FOLLOW_UP ? s.followUps : s.counts[status]);
  }

  /** La primera carga puede mostrar la animación; las demás se hacen sin interrumpir. */
  async load(first = false): Promise<void> {
    try {
      const request = this.api.summary();
      this.summary.set(await (first ? this.loading.track(request) : request));
      this.failed.set(false);
      this.stale.set(false);
    } catch {
      // Si ya había conteos, se quedan y se avisa que pueden no estar al día.
      if (this.summary()) this.stale.set(true);
      else this.failed.set(true);
    }
  }

  /** Sin pantalla de carga: los conteos ya llenan la pantalla mientras llegan. */
  async loadRecent(): Promise<void> {
    try {
      const pages = await Promise.all(
        RECENT.map((status) => this.api.list({ status, limit: RECENT_ROWS, recent: true })),
      );
      this.recent.set(Object.fromEntries(RECENT.map((s, i) => [s, pages[i]?.items ?? []])));
      this.recentFailed.set(false);
    } catch {
      // Si ya había renglones, se quedan; si no, la sección lo dice.
      this.recentFailed.set(true);
    }
  }

  /**
   * La altura de la ilustración depende solo del desplazamiento. El contenido tiene arriba el
   * espacio de la ilustración completa, así que encogerla no lo mueve.
   *
   * Con el texto agrandado (zoom de página), el 40 % puede quedarse corto: la altura completa y
   * la encogida nunca bajan de lo que mide el saludo, y si el saludo sube por encima del mar de
   * la ilustración, un velo del mismo azul lo sigue para que el texto blanco no quede sobre el
   * cielo claro. A tamaño normal nada de esto cambia la pantalla.
   */
  private followScroll(): () => void {
    const hero = this.hero().nativeElement;
    const view = this.view().nativeElement;
    const greeting = this.greeting().nativeElement;
    let full = 0;
    let collapsed = HERO_MIN_PX;
    let scrollAway = false;
    let frame = 0;
    const apply = () => {
      frame = 0;
      if (scrollAway) {
        hero.style.setProperty('--k', '0');
        hero.style.height = `calc(${String(full)}px + env(safe-area-inset-top))`;
        // Con top y no transform: el saludo y el velo se van con el contenido.
        hero.style.top = `${String(-Math.min(view.scrollTop, hero.offsetHeight))}px`;
        return;
      }
      hero.style.top = '';
      const range = Math.max(1, full - collapsed);
      const k = Math.min(1, Math.max(0, view.scrollTop / range));
      hero.style.setProperty('--k', k.toFixed(3));
      hero.style.height = `calc(${String(Math.round(full - k * range))}px + env(safe-area-inset-top))`;
    };
    const measure = () => {
      const title = greeting.querySelector('h1');
      const titleHeight = title?.offsetHeight ?? 0;
      // Al encogerse, el título baja lo que ocupaba la frase (con su margen). La reducción se
      // hace desde el borde inferior del saludo, que también acorta esa distancia.
      const drop = greeting.offsetHeight - titleHeight;
      hero.style.setProperty('--baja', `${String(Math.round(drop * COLLAPSED_SCALE))}px`);
      const greetingTop = GREETING_BOTTOM_PX + greeting.offsetHeight;
      const share = this.viewport.isRail()
        ? Math.min(
            HERO_WIDE_MAX_PX,
            Math.max(HERO_WIDE_MIN_PX, Math.round(innerHeight * HERO_WIDE_SHARE)),
          )
        : Math.round(view.clientHeight * HERO_SHARE);
      full = Math.max(HERO_MIN_PX + 1, share, greetingTop + ART_ABOVE_GREETING_PX);
      collapsed = Math.max(
        HERO_MIN_PX,
        Math.ceil(GREETING_BOTTOM_PX * 2 + titleHeight * COLLAPSED_SCALE),
      );
      scrollAway = collapsed > view.clientHeight * COLLAPSED_MAX_SHARE;
      // Los dibujos se escalan con el alto completo, no con el actual: no se achican al encogerse.
      hero.style.setProperty('--alto', `${String(full)}px`);
      const sea = parseFloat(getComputedStyle(hero).getPropertyValue('--mar')) || 84;
      // El título lleva sombra y aguanta rozar la arena; la frase, más delgada, no.
      const subtitleTop = GREETING_BOTTOM_PX + drop;
      const veil = subtitleTop > sea ? greetingTop + VEIL_FADE_PX : 0;
      hero.style.setProperty('--velo', `${String(Math.ceil(veil))}px`);
      view.style.paddingTop = `calc(${String(full + 16)}px + env(safe-area-inset-top))`;
      apply();
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(apply);
    };
    const resize = new ResizeObserver(measure);
    resize.observe(view);
    // El saludo cambia de alto al llegar el nombre, al cargar la fuente o con el zoom.
    resize.observe(greeting);
    view.addEventListener('scroll', onScroll, { passive: true });
    measure();
    return () => {
      resize.disconnect();
      view.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }
}
