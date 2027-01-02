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
  Injector,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router, RouterOutlet } from '@angular/router';
import {
  businessDate,
  isLeadStatus,
  LEAD_STATUSES,
  leadStatusName,
  LEADS_MAX_PAGE_SIZE,
  LEADS_MAX_QUERY,
  LEADS_PAGE_SIZE,
  type LeadFilterKey,
  type LeadFilters,
  matchesFilters,
  NO_DATE_GROUP,
  type WaitingGroup,
  type LeadListItem,
  type LeadSummary,
} from '@oht/shared';
import { filter as only, map } from 'rxjs';
import { groupLabel } from '../leads/format';
import { LeadChanges } from '../leads/lead-changes';
import { FOLLOW_UP, type LeadFilter, LeadsApi } from '../leads/leads.api';
import { WorkModeService } from '../mode/work-mode.service';
import { Icon } from '../ui/icon';
import { LoadingService } from '../ui/loading.service';
import { ConnectionService } from '../pwa/connection.service';
import { OfflineState } from '../pwa/offline-state';
import { onReturnToApp } from '../ui/on-return';
import { Viewport } from '../ui/viewport';
import { ClientsMemory, placeKey } from './clients-memory';
import { DetailState } from './detail-state';
import { activeFilters, filterParams, filtersFrom } from './filters';
import { FiltersSheet } from './filters-sheet';
import { LeadRow } from './lead-row';
import { WaitingSheet } from './waiting-sheet';

/** Espera entre teclas antes de buscar. */
const SEARCH_DELAY_MS = 250;

/** Si un cliente que acaba de cambiar sigue en el filtro. */
function belongs(lead: LeadListItem, filter: LeadFilter | null): boolean {
  if (filter === null) return true;
  if (filter !== FOLLOW_UP) return lead.status === filter;
  const day = lead.nextContactOn;
  return day !== null && day <= businessDate(new Date()) && lead.status !== 'perdido';
}

@Component({
  selector: 'oht-clients-page',
  imports: [RouterOutlet, FiltersSheet, LeadRow, Icon, OfflineState, WaitingSheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(keydown.escape)': 'closeDetail()',
    '(keydown)': 'rowKey($event)',
  },
  template: `
    <div class="lista" [class.debajo]="covered()" [inert]="covered()">
      <header class="arriba">
        <h1 class="solo-lector">Clientes</h1>
        <div class="busqueda">
          <label class="campo">
            <oht-icon name="search" />
            <span class="solo-lector">Buscar por nombre, destino o teléfono</span>
            <input
              type="search"
              enterkeyhint="search"
              autocomplete="off"
              placeholder="Nombre, destino, tel."
              [maxLength]="maxQuery"
              [value]="query()"
              (input)="typed($event)"
            />
          </label>
          <button
            type="button"
            class="redondo filtrar"
            aria-haspopup="dialog"
            [attr.aria-label]="
              active().length ? 'Filtros, ' + active().length + ' activos' : 'Filtros'
            "
            (click)="filtersSheet.open(filters())"
          >
            <oht-icon name="filter" />
            @if (active().length) {
              <span class="cuantos" aria-hidden="true">{{ active().length }}</span>
            }
          </button>
          <button
            type="button"
            class="redondo refrescar"
            [class.girando]="refreshing()"
            [attr.aria-label]="refreshing() ? 'Actualizando' : 'Actualizar'"
            [attr.aria-busy]="refreshing()"
            (click)="refresh()"
          >
            <oht-icon name="refresh" />
          </button>
        </div>
        @if (active().length) {
          <div class="activos" role="group" aria-label="Filtros activos">
            @for (f of active(); track f.label) {
              <button
                type="button"
                [attr.aria-label]="'Quitar filtro: ' + f.label"
                (click)="drop(f.keys)"
              >
                {{ f.label }} <span aria-hidden="true">×</span>
              </button>
            }
          </div>
        }
        <div
          #chips
          class="filtros"
          [class.hay-antes]="chipsBefore()"
          [class.hay-mas]="chipsAfter()"
          role="group"
          aria-label="Filtrar por estado"
          (scroll)="chipsScrolled()"
        >
          <button
            type="button"
            class="todos"
            [attr.aria-pressed]="status() === null"
            (click)="filter(null)"
          >
            Todos{{ countLabel(null) }}
          </button>
          <!-- En modo hoja no aparece: el próximo contacto solo se edita en modo app. -->
          @if (workMode.canEdit() || status() === followUp) {
            <button
              type="button"
              class="st-volver_a_escribir"
              [attr.aria-pressed]="status() === followUp"
              (click)="filter(followUp)"
            >
              Volver a escribir{{ countLabel(followUp) }}
            </button>
          }
          @for (s of statuses; track s.id) {
            <button
              type="button"
              class="st-{{ s.id }}"
              [attr.aria-pressed]="status() === s.id"
              (click)="filter(s.id)"
            >
              {{ s.name }}{{ countLabel(s.id) }}
            </button>
          }
        </div>
        @if (refreshFailed()) {
          <div class="aviso en-linea" role="alert">
            <p>No se pudo actualizar. Revisa tu conexión.</p>
            <button type="button" class="boton secundario" (click)="refresh()">Reintentar</button>
          </div>
        }
      </header>
      <main #view class="vista" (scroll)="scrolled($event)">
        @if (items().length) {
          @if (waiting() && workMode.canEdit() && canOpenGroups()) {
            @if (search() || filtering()) {
              <p class="tenue pista">Para usar «Ya abrió», quita la búsqueda y los filtros.</p>
            } @else {
              <button
                type="button"
                class="boton secundario abrio"
                aria-haspopup="dialog"
                (click)="waitingSheet.open()"
              >
                Ya abrió…
              </button>
            }
          }
          @for (section of sections(); track section.key) {
            @if (section.title) {
              <h2 class="grupo">
                {{ section.title }} <span>{{ section.count }}</span>
              </h2>
              @if (section.review) {
                <p class="revisar">Revisar: falta menos de un año</p>
              }
            }
            <ul class="renglones" [attr.aria-label]="section.title" [attr.aria-busy]="searching()">
              @for (lead of section.items; track lead.id) {
                <li>
                  <oht-lead-row
                    [lead]="lead"
                    [now]="now()"
                    [showStatus]="!status() || status() === followUp"
                    [followUp]="status() === followUp"
                    [inStatus]="status() === 'nuevo' || status() === 'cotizacion_enviada'"
                    [current]="lead.id === openId()"
                    (click)="remember($event)"
                  />
                </li>
              }
            </ul>
          }
          @if (nextCursor()) {
            <button
              type="button"
              class="boton secundario mas"
              [disabled]="loadingMore()"
              (click)="loadMore()"
            >
              {{ loadingMore() ? 'Cargando…' : 'Cargar más' }}
            </button>
          }
          <div #end class="fin" aria-hidden="true"></div>
        } @else if (failed() && !connection.online()) {
          <oht-offline-state (retry)="reload()" />
        } @else if (failed()) {
          <div class="aviso" role="alert">
            <p>No se pudo cargar la lista. Revisa tu conexión.</p>
            <button type="button" class="boton secundario" (click)="reload()">Reintentar</button>
          </div>
        } @else if (loaded()) {
          <div class="vacio" role="status">
            @if (filtering()) {
              <p>
                Nadie coincide con los filtros{{ search() ? ' y «' + search() + '»' : ''
                }}{{ status() ? ' en ' + statusLabel() : '' }}.
              </p>
            } @else if (search() && status()) {
              <p>Nadie en {{ statusLabel() }} coincide con «{{ search() }}».</p>
            } @else if (search()) {
              <p>Nadie coincide con «{{ search() }}».</p>
            } @else if (status() === followUp) {
              <p>Hoy no le toca a nadie. Aquí salen los de hoy y los atrasados.</p>
            } @else if (status()) {
              <p>No hay clientes en {{ statusLabel() }}.</p>
            } @else {
              <p>Todavía no hay clientes. Cuando alguien llene el formulario, aparecerá aquí.</p>
            }
            @if (search() || status() || filtering()) {
              <div class="salidas">
                @if (filtering()) {
                  <button type="button" class="boton secundario" (click)="setFilters({})">
                    Quitar filtros
                  </button>
                }
                @if (search()) {
                  <button type="button" class="boton secundario" (click)="clearSearch()">
                    Borrar búsqueda
                  </button>
                }
                @if (status()) {
                  <button type="button" class="boton secundario" (click)="filter(null)">
                    Ver todos
                  </button>
                }
              </div>
            }
          </div>
        }
        @if (moreFailed()) {
          <p class="aviso" role="alert">No se pudieron cargar más clientes. Revisa tu conexión.</p>
        }
      </main>
    </div>
    <oht-filters-sheet #filtersSheet (applied)="setFilters($event)" />
    <oht-waiting-sheet #waitingSheet [groups]="groups()" />
    <div class="sombra" [class.visible]="covered()" aria-hidden="true"></div>
    <router-outlet />
    @if (viewport.split() && !openId()) {
      <div class="elige vacio">
        <p>Elige un cliente para ver su viaje.</p>
      </div>
    }
  `,
  styleUrl: './clients.page.css',
})
export class ClientsPage {
  protected readonly detail = inject(DetailState);
  protected readonly viewport = inject(Viewport);
  private readonly api = inject(LeadsApi);
  protected readonly connection = inject(ConnectionService);
  private readonly loading = inject(LoadingService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly memory = inject(ClientsMemory);
  private readonly injector = inject(Injector);
  private readonly view = viewChild.required<ElementRef<HTMLElement>>('view');
  private readonly end = viewChild<ElementRef<HTMLElement>>('end');
  private readonly chips = viewChild.required<ElementRef<HTMLElement>>('chips');

  protected readonly workMode = inject(WorkModeService);
  protected readonly statuses = LEAD_STATUSES;
  protected readonly followUp = FOLLOW_UP;
  protected readonly maxQuery = LEADS_MAX_QUERY;

  /** El filtro vive en la dirección (?estado=), para que Hoy pueda abrir la lista filtrada. */
  protected readonly status = toSignal(
    this.route.queryParamMap.pipe(
      map((params): LeadFilter | null => {
        const value = params.get('estado');
        return isLeadStatus(value) || value === FOLLOW_UP ? value : null;
      }),
    ),
    { initialValue: null },
  );
  /** La búsqueda también vive en la dirección (?buscar=): así se conserva al volver de Hoy. */
  protected readonly search = toSignal(
    this.route.queryParamMap.pipe(
      map((params) => (params.get('buscar') ?? '').trim().slice(0, LEADS_MAX_QUERY)),
    ),
    { initialValue: '' },
  );
  /** Destino, fecha de salida y prioridad, también de la dirección. */
  protected readonly filters = toSignal(this.route.queryParamMap.pipe(map(filtersFrom)), {
    initialValue: {} satisfies LeadFilters,
    // Cambiar de estado o de búsqueda no cuenta como otro filtro.
    equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });
  protected readonly active = computed(() => activeFilters(this.filters()));
  protected readonly filtering = computed(() => this.active().length > 0);
  protected readonly waiting = computed(() => this.status() === 'en_espera');
  /** Los grupos de En espera, completos aunque falten renglones por cargar. */
  protected readonly groups = signal<readonly WaitingGroup[]>([]);
  protected readonly canOpenGroups = computed(() =>
    this.groups().some((g) => g.key !== NO_DATE_GROUP),
  );
  /** La lista; en En espera, una parte por grupo. */
  protected readonly sections = computed(() => {
    const items = this.items();
    if (!this.waiting()) return [{ key: '', title: null, count: 0, review: false, items }];
    const byGroup = new Map<string, LeadListItem[]>();
    for (const item of items) {
      const key = item.group ?? '';
      byGroup.set(key, [...(byGroup.get(key) ?? []), item]);
    }
    return [...byGroup].map(([key, members]) => {
      const group = this.groups().find((g) => g.key === key);
      return {
        key,
        title: group ? groupLabel(group) : null,
        count: group?.count ?? members.length,
        review: group?.review ?? false,
        items: members,
      };
    });
  });
  /** Lo que hay escrito en el campo; la búsqueda cambia 250 ms después de la última tecla. */
  protected readonly statusLabel = computed(() => {
    const s = this.status();
    if (s === FOLLOW_UP) return 'Volver a escribir';
    return s ? leadStatusName(s) : '';
  });
  protected readonly query = signal(
    (this.route.snapshot.queryParamMap.get('buscar') ?? '').slice(0, LEADS_MAX_QUERY),
  );

  protected readonly items = signal<LeadListItem[]>([]);
  protected readonly nextCursor = signal<string | null>(null);
  protected readonly summary = signal<LeadSummary | null>(null);
  protected readonly loaded = signal(false);
  protected readonly failed = signal(false);
  protected readonly moreFailed = signal(false);
  protected readonly searching = signal(false);
  protected readonly loadingMore = signal(false);
  protected readonly refreshing = signal(false);
  /** El refresco falló con renglones en pantalla: se quedan, pero se avisa que pueden ser viejos. */
  protected readonly refreshFailed = signal(false);
  /** La fila de filtros tiene más a la izquierda o a la derecha: el borde se desvanece. */
  protected readonly chipsBefore = signal(false);
  protected readonly chipsAfter = signal(false);
  protected readonly now = signal(new Date());

  /** Cada consulta lleva un número; una respuesta vieja no pisa a una nueva. */
  private request = 0;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * El desplazamiento de la lista, al día. Al destruirse la página la lista ya salió del
   * documento y su scrollTop vale 0, así que no se puede leer en ese momento.
   */
  private scrollTop = 0;
  private firstLoad = true;

  constructor() {
    effect(() => {
      // Al cambiar filtro o búsqueda, la lista empieza de nuevo.
      const status = this.status();
      const search = this.search();
      const filters = this.filters();
      untracked(() => {
        const params = { estado: status, buscar: search || null, ...filterParams(filters) };
        this.memory.params.set(
          Object.fromEntries(Object.entries(params).map(([k, v]) => [k, v ?? undefined])),
        );
        void this.reload();
      });
    });
    // Los conteos de los filtros siguen a la búsqueda: dicen cuántos coinciden en cada estado.
    effect(() => {
      const search = this.search();
      const filters = this.filters();
      untracked(() => void this.loadSummary(search, filters));
    });
    onReturnToApp(() => void this.refresh());
    // Un cambio de estado desde el detalle: el renglón toma su color o sale del filtro enseguida,
    // y después se piden la lista y los conteos sin mover el desplazamiento.
    const changes = inject(LeadChanges);
    changes.groupsChanged.pipe(takeUntilDestroyed()).subscribe(() => {
      this.refreshSoon();
    });
    changes.changed.pipe(takeUntilDestroyed()).subscribe(({ lead }) => {
      const status = this.status();
      const stays =
        belongs(lead, status) && matchesFilters(lead, this.filters(), businessDate(new Date()));
      this.items.update((list) =>
        list
          .map((item) =>
            item.id === lead.id ? { ...lead, ...(item.group && { group: item.group }) } : item,
          )
          .filter((item) => item.id !== lead.id || stays),
      );
      this.refreshSoon();
    });

    // Al llegar desde un mosaico de Hoy, el filtro elegido puede quedar fuera de la fila: se
    // centra. Si ya se ve (porque Andy lo acaba de tocar), la fila no se mueve. Los conteos
    // cambian el ancho de los filtros, así que también se revisa cuando llegan.
    afterRenderEffect(() => {
      this.status();
      this.summary();
      const row = this.chips().nativeElement;
      const chip = row.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (chip) {
        const r = row.getBoundingClientRect();
        const c = chip.getBoundingClientRect();
        if (c.left < r.left || c.right > r.right) {
          row.scrollLeft += c.left - r.left - (r.width - c.width) / 2;
        }
      }
      this.chipsScrolled();
    });

    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => {
      if (this.searchTimer) clearTimeout(this.searchTimer);
      // Al salir a Hoy, la lista guarda su lugar para la próxima vez.
      this.memory.place = {
        key: placeKey(this.status(), this.search(), this.filters()),
        rows: this.items().length,
        scrollTop: this.scrollTop,
      };
    });
    // La página siguiente se pide sola al llegar al final; «Cargar más» queda de respaldo.
    let observer: IntersectionObserver | null = null;
    let watched: HTMLElement | null = null;
    effect(() => {
      const el = this.end()?.nativeElement ?? null;
      untracked(() => {
        if (el === watched) return;
        observer ??= new IntersectionObserver(
          (entries) => {
            if (entries.some((e) => e.isIntersecting)) void this.loadMore();
          },
          { root: this.view().nativeElement, rootMargin: '0px 0px 400px 0px' },
        );
        if (watched) observer.unobserve(watched);
        if (el) observer.observe(el);
        watched = el;
      });
    });
    destroyRef.onDestroy(() => observer?.disconnect());
  }

  protected countLabel(status: LeadFilter | null): string {
    const s = this.summary();
    if (!s) return '';
    if (status === FOLLOW_UP) return ` ${String(s.followUps)}`;
    return ` ${String(status ? s.counts[status] : s.total)}`;
  }

  protected scrolled(event: Event): void {
    if (event.target instanceof HTMLElement) this.scrollTop = event.target.scrollTop;
  }

  protected chipsScrolled(): void {
    const row = this.chips().nativeElement;
    this.chipsBefore.set(row.scrollLeft > 1);
    this.chipsAfter.set(row.scrollLeft + row.clientWidth < row.scrollWidth - 1);
  }

  protected clearSearch(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.query.set('');
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { buscar: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected typed(event: Event): void {
    const value = event.target instanceof HTMLInputElement ? event.target.value : '';
    this.query.set(value);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { buscar: value.trim() || null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    }, SEARCH_DELAY_MS);
  }

  protected filter(status: LeadFilter | null): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { estado: status },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected setFilters(filters: LeadFilters): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: filterParams(filters),
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected drop(keys: readonly LeadFilterKey[]): void {
    const filters = { ...this.filters() };
    for (const key of keys) Reflect.deleteProperty(filters, key);
    this.setFilters(filters);
  }

  /**
   * El cliente abierto, de la dirección (/clientes/:id). Vive ahí para no perderlo al girar el
   * iPad o cambiar el tamaño de la ventana.
   */
  protected readonly openId = toSignal(
    this.router.events.pipe(
      only((e) => e instanceof NavigationEnd),
      map(() => this.route.snapshot.firstChild?.paramMap.get('id') ?? null),
    ),
    { initialValue: this.route.snapshot.firstChild?.paramMap.get('id') ?? null },
  );

  /** Con menos de 900 px el detalle va encima de la lista; desde 900 px, a su lado. */
  protected readonly covered = computed(() => this.detail.open() && !this.viewport.split());

  /** Junto a la lista, Escape cierra el detalle también con el foco en la lista. */
  protected closeDetail(): void {
    if (!this.viewport.split() || !this.openId()) return;
    void this.router.navigate(['.'], { relativeTo: this.route, queryParamsHandling: 'preserve' });
  }

  /** Flechas arriba y abajo recorren los renglones; Enter abre, porque son enlaces. */
  protected rowKey(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const list = event.target instanceof Element ? event.target.closest('.vista') : null;
    if (!list) return;
    const rows = [...list.querySelectorAll<HTMLElement>('a.renglon')];
    const at = rows.findIndex((row) => row === document.activeElement);
    if (at === -1) return;
    const next = rows[event.key === 'ArrowDown' ? at + 1 : at - 1];
    if (!next) return;
    event.preventDefault();
    next.focus();
    next.scrollIntoView({ block: 'nearest' });
  }

  protected remember(event: Event): void {
    const target = event.target;
    this.detail.returnFocus = target instanceof Element ? target.closest('a') : null;
  }

  async reload(): Promise<void> {
    const id = ++this.request;
    this.searching.set(true);
    this.moreFailed.set(false);
    this.refreshFailed.set(false);
    const query = { status: this.status(), q: this.search(), filters: this.filters() };
    // De vuelta de Hoy con el mismo filtro y la misma búsqueda: tantos renglones como había y
    // el mismo desplazamiento.
    const saved = this.memory.place;
    this.memory.place = null;
    const place = saved?.key === placeKey(query.status, query.q, query.filters) ? saved : null;
    const limit = place
      ? Math.min(LEADS_MAX_PAGE_SIZE, Math.max(LEADS_PAGE_SIZE, place.rows))
      : undefined;
    try {
      const work = this.api.list(limit ? { ...query, limit } : query);
      const page = await (this.firstLoad ? this.loading.track(work) : work);
      if (id !== this.request) return;
      this.firstLoad = false;
      this.groups.set(page.groups ?? []);
      this.items.set(page.items);
      this.nextCursor.set(page.nextCursor);
      this.now.set(new Date());
      this.failed.set(false);
      const view = this.view().nativeElement;
      if (place) {
        afterNextRender(
          { write: () => (view.scrollTop = place.scrollTop) },
          {
            injector: this.injector,
          },
        );
      } else {
        view.scrollTop = 0;
      }
    } catch {
      if (id !== this.request) return;
      this.firstLoad = false;
      this.items.set([]);
      this.nextCursor.set(null);
      this.failed.set(true);
    } finally {
      if (id === this.request) {
        this.searching.set(false);
        this.loaded.set(true);
      }
    }
  }

  async loadMore(): Promise<void> {
    const cursor = this.nextCursor();
    if (!cursor || this.loadingMore() || this.searching()) return;
    const id = this.request;
    this.loadingMore.set(true);
    this.moreFailed.set(false);
    try {
      const page = await this.api.list({
        status: this.status(),
        q: this.search(),
        filters: this.filters(),
        cursor,
      });
      if (id !== this.request) return;
      if (page.groups) this.groups.set(page.groups);
      const known = new Set(this.items().map((l) => l.id));
      this.items.update((list) => [...list, ...page.items.filter((l) => !known.has(l.id))]);
      this.nextCursor.set(page.nextCursor);
    } catch {
      if (id === this.request) this.moreFailed.set(true);
    } finally {
      this.loadingMore.set(false);
    }
  }

  /**
   * Datos nuevos sin perder el lugar: vuelve a pedir tantos renglones como ya había (hasta 200)
   * y los reemplaza, sin mover el desplazamiento.
   */
  async refresh(): Promise<void> {
    if (this.refreshing()) return;
    const id = ++this.request;
    this.refreshing.set(true);
    const limit = Math.min(LEADS_MAX_PAGE_SIZE, Math.max(LEADS_PAGE_SIZE, this.items().length));
    try {
      const [page] = await Promise.all([
        this.api.list({
          status: this.status(),
          q: this.search(),
          filters: this.filters(),
          limit,
        }),
        this.loadSummary(this.search(), this.filters()),
      ]);
      if (id !== this.request) return;
      this.groups.set(page.groups ?? []);
      this.items.set(page.items);
      this.nextCursor.set(page.nextCursor);
      this.now.set(new Date());
      this.failed.set(false);
      this.refreshFailed.set(false);
      this.loaded.set(true);
    } catch {
      // Con renglones en pantalla, se quedan y se avisa que pueden no estar al día.
      if (id === this.request) {
        if (this.items().length) this.refreshFailed.set(true);
        else this.failed.set(true);
      }
    } finally {
      this.refreshing.set(false);
      if (id === this.request) this.searching.set(false);
      if (this.refreshAgain) {
        this.refreshAgain = false;
        void this.refresh();
      }
    }
  }

  /** Algo cambió mientras se actualizaba: esa respuesta pudo salir antes del cambio. */
  private refreshAgain = false;
  private summaryRequest = 0;

  private refreshSoon(): void {
    if (this.refreshing()) this.refreshAgain = true;
    else void this.refresh();
  }

  private async loadSummary(search: string, filters: LeadFilters): Promise<void> {
    const id = ++this.summaryRequest;
    try {
      const summary = await this.api.summary(search, filters);
      // Una respuesta vieja (de lo que se escribió antes) no pisa a la nueva.
      if (id === this.summaryRequest) this.summary.set(summary);
    } catch {
      // Los filtros funcionan igual sin conteos.
    }
  }
}
