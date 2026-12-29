import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterOutlet } from '@angular/router';
import {
  isLeadStatus,
  LEAD_STATUSES,
  LEADS_MAX_PAGE_SIZE,
  LEADS_MAX_QUERY,
  LEADS_PAGE_SIZE,
  type LeadListItem,
  type LeadStatusId,
  type LeadSummary,
} from '@oht/shared';
import { map } from 'rxjs';
import { LeadsApi } from '../leads/leads.api';
import { Icon } from '../ui/icon';
import { LoadingService } from '../ui/loading.service';
import { onReturnToApp } from '../ui/on-return';
import { DetailState } from './detail-state';
import { LeadRow } from './lead-row';

/** Espera entre teclas antes de buscar. */
const SEARCH_DELAY_MS = 250;

@Component({
  selector: 'oht-clients-page',
  imports: [RouterOutlet, LeadRow, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="lista" [class.debajo]="detail.open()" [inert]="detail.open()">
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
              placeholder="Buscar cliente"
              [maxLength]="maxQuery"
              [value]="query()"
              (input)="typed($event)"
            />
          </label>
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
        <div class="filtros" role="group" aria-label="Filtrar por estado">
          <button
            type="button"
            class="todos"
            [attr.aria-pressed]="status() === null"
            (click)="filter(null)"
          >
            Todos{{ countLabel(null) }}
          </button>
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
      </header>
      <main #view class="vista">
        @if (items().length) {
          <ul class="renglones" [attr.aria-busy]="searching()">
            @for (lead of items(); track lead.id) {
              <li><oht-lead-row [lead]="lead" [now]="now()" (click)="remember($event)" /></li>
            }
          </ul>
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
        } @else if (failed()) {
          <div class="aviso" role="alert">
            <p>No se pudo cargar la lista. Revisa tu conexión.</p>
            <button type="button" class="boton secundario" (click)="reload()">Reintentar</button>
          </div>
        } @else if (loaded()) {
          <p class="vacio" role="status">
            @if (query().trim() || status()) {
              Nadie coincide. Prueba con otro nombre o quita el filtro.
            } @else {
              Todavía no hay clientes. Cuando alguien llene el formulario, aparecerá aquí.
            }
          </p>
        }
        @if (moreFailed()) {
          <p class="aviso" role="alert">No se pudieron cargar más clientes. Revisa tu conexión.</p>
        }
      </main>
    </div>
    <div class="sombra" [class.visible]="detail.open()" aria-hidden="true"></div>
    <router-outlet />
  `,
  styleUrl: './clients.page.css',
})
export class ClientsPage {
  protected readonly detail = inject(DetailState);
  private readonly api = inject(LeadsApi);
  private readonly loading = inject(LoadingService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly view = viewChild.required<ElementRef<HTMLElement>>('view');
  private readonly end = viewChild<ElementRef<HTMLElement>>('end');

  protected readonly statuses = LEAD_STATUSES;
  protected readonly maxQuery = LEADS_MAX_QUERY;

  /** El filtro vive en la dirección (?estado=), para que Hoy pueda abrir la lista filtrada. */
  protected readonly status = toSignal(
    this.route.queryParamMap.pipe(
      map((params) => {
        const value = params.get('estado');
        return isLeadStatus(value) ? value : null;
      }),
    ),
    { initialValue: null },
  );
  protected readonly query = signal('');
  private readonly search = signal('');

  protected readonly items = signal<LeadListItem[]>([]);
  protected readonly nextCursor = signal<string | null>(null);
  protected readonly summary = signal<LeadSummary | null>(null);
  protected readonly loaded = signal(false);
  protected readonly failed = signal(false);
  protected readonly moreFailed = signal(false);
  protected readonly searching = signal(false);
  protected readonly loadingMore = signal(false);
  protected readonly refreshing = signal(false);
  protected readonly now = signal(new Date());

  /** Cada consulta lleva un número; una respuesta vieja no pisa a una nueva. */
  private request = 0;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private firstLoad = true;

  constructor() {
    effect(() => {
      // Al cambiar filtro o búsqueda, la lista empieza de nuevo.
      this.status();
      this.search();
      untracked(() => void this.reload());
    });
    void this.loadSummary();
    onReturnToApp(() => void this.refresh());

    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => {
      if (this.searchTimer) clearTimeout(this.searchTimer);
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

  protected countLabel(status: LeadStatusId | null): string {
    const s = this.summary();
    if (!s) return '';
    return ` ${String(status ? s.counts[status] : s.total)}`;
  }

  protected typed(event: Event): void {
    const value = event.target instanceof HTMLInputElement ? event.target.value : '';
    this.query.set(value);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.search.set(value.trim());
    }, SEARCH_DELAY_MS);
  }

  protected filter(status: LeadStatusId | null): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { estado: status },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /** Para devolver el foco al renglón al cerrar el detalle. */
  protected remember(event: Event): void {
    const target = event.target;
    this.detail.returnFocus = target instanceof Element ? target.closest('a') : null;
  }

  async reload(): Promise<void> {
    const id = ++this.request;
    this.searching.set(true);
    this.moreFailed.set(false);
    const query = { status: this.status(), q: this.search() };
    try {
      const work = this.api.list(query);
      const page = await (this.firstLoad ? this.loading.track(work) : work);
      if (id !== this.request) return;
      this.firstLoad = false;
      this.items.set(page.items);
      this.nextCursor.set(page.nextCursor);
      this.now.set(new Date());
      this.failed.set(false);
      this.view().nativeElement.scrollTop = 0;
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
      const page = await this.api.list({ status: this.status(), q: this.search(), cursor });
      if (id !== this.request) return;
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
        this.api.list({ status: this.status(), q: this.search(), limit }),
        this.loadSummary(),
      ]);
      if (id !== this.request) return;
      this.items.set(page.items);
      this.nextCursor.set(page.nextCursor);
      this.now.set(new Date());
      this.failed.set(false);
      this.loaded.set(true);
    } catch {
      // Con renglones en pantalla, se quedan; sin ellos, se avisa.
      if (id === this.request && this.items().length === 0) this.failed.set(true);
    } finally {
      this.refreshing.set(false);
      if (id === this.request) this.searching.set(false);
    }
  }

  private async loadSummary(): Promise<void> {
    try {
      this.summary.set(await this.api.summary());
    } catch {
      // Los filtros funcionan igual sin conteos.
    }
  }
}
