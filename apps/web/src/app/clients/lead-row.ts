import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { isFarTrip, leadStatusName, type LeadListItem, type LeadStatusId } from '@oht/shared';
import {
  ageLabel,
  businessDate,
  displayName,
  dueLabel,
  initials,
  partyLabel,
  tripDates,
} from '../leads/format';
import { LeadsApi } from '../leads/leads.api';

/**
 * Un renglón de Clientes: iniciales, nombre, antigüedad, destino y resumen. El color del
 * estado pinta el renglón completo y el nombre del estado siempre va escrito.
 * Todo en peso normal, como en el prototipo: el nombre destaca por tamaño. Las negritas y el
 * punto azul son para el lead que llegó de Tally y quien entró no ha abierto (DESIGN.md, Lead
 * Row). No dependen del estado.
 */
@Component({
  selector: 'oht-lead-row',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a
      class="renglon st-{{ lead().status }}"
      [class.abierto]="current()"
      [class.sin-abrir]="unread()"
      [attr.aria-current]="current() ? 'true' : null"
      [routerLink]="['/clientes', lead().id]"
      [queryParams]="from() ? { estado: from() } : null"
      [queryParamsHandling]="from() ? 'replace' : 'preserve'"
    >
      <!-- Las iniciales repiten el nombre: VoiceOver no las lee antes de cada renglón. -->
      <span class="avatar" aria-hidden="true">{{ letters() }}</span>
      <span class="texto">
        <span class="linea">
          <span class="nombre"
            >{{ name() }}
            @if (unread()) {
              <span class="solo-lector">, sin abrir</span>
            }
          </span>
          <span class="edad"
            ><span class="solo-lector">{{
              due() ? 'Próximo contacto: ' : inStatus() ? 'En este estado desde ' : 'Llegó '
            }}</span
            >{{ due() ?? age() }}
            @if (unread()) {
              <span class="punto" aria-hidden="true"></span>
            }
          </span>
        </span>
        <span class="destino">{{ lead().destination ?? 'Destino por definir' }}</span>
        <!-- Con un filtro de estado, el filtro elegido ya nombra el color de todos los renglones. -->
        <span class="resumen">
          @if (showStatus()) {
            {{ statusName() }}.
          }
          {{ summary() }}</span
        >
        @if (far()) {
          <span class="marca">Más de un año</span>
        }
      </span>
    </a>
  `,
  styles: `
    :host {
      display: block;
      container-type: inline-size;
    }
    .renglon {
      display: flex;
      gap: 0.75rem;
      align-items: center;
      min-height: 4.5rem;
      padding: 0.75rem 0.875rem;
      background: var(--st-fondo);
      color: var(--tinta);
      text-decoration: none;
      transition: transform 0.12s;
    }
    .renglon:active {
      transform: scale(0.985);
    }
    /*
     * El cliente abierto junto a la lista (desde 900 px): un anillo completo por dentro, en el
     * tono del avatar. No una franja de un solo lado.
     */
    .renglon.abierto {
      box-shadow: inset 0 0 0 3px var(--st-avatar);
    }
    /* Con ratón: el renglón bajo el cursor se oscurece un poco, sin transición. */
    @media (hover: hover) {
      .renglon:hover {
        filter: brightness(0.96);
      }
    }
    /*
     * El grupo redondeado recorta lo que sale del renglón, así que el foco se dibuja por dentro:
     * tinta, sol y tinta, para que se vea también sobre el amarillo de Nuevo.
     */
    .renglon:focus-visible {
      outline: 3px solid var(--tinta);
      outline-offset: -3px;
      box-shadow:
        inset 0 0 0 6px var(--amarillo),
        inset 0 0 0 8px var(--tinta);
    }
    .texto {
      flex: 1;
      min-width: 0;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
    }
    .linea {
      display: flex;
      justify-content: space-between;
      gap: 0.5rem;
      align-items: baseline;
    }
    .nombre {
      font-size: var(--tipo-nombre-renglon);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .edad {
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: 0.375rem;
      font-size: var(--tipo-fecha);
    }
    /* Sin abrir: nombre, fecha y destino en 700 y un punto azul de 9 px junto a la fecha. */
    .sin-abrir :is(.nombre, .edad, .destino) {
      font-weight: 700;
    }
    .punto {
      display: inline-block;
      flex: none;
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--azul);
    }
    .destino,
    .resumen {
      font-size: var(--tipo-secundario);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    /* Con un estado largo, fechas y personas pasan a una segunda línea en vez de perderse. */
    .resumen {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      line-clamp: 2;
      white-space: normal;
    }
    /*
     * Muy angosto (zoom de página al 200 %): sin iniciales, todo el texto se parte en líneas y la
     * fecha baja debajo del nombre. El renglón crece, pero el cliente se reconoce.
     */
    @container (width < 15rem) {
      .avatar {
        display: none;
      }
      .linea {
        display: block;
      }
      .nombre,
      .edad,
      .destino,
      .resumen {
        display: block;
        white-space: normal;
        overflow-wrap: break-word;
      }
    }
  `,
})
export class LeadRow {
  readonly lead = input.required<LeadListItem>();
  /** Para calcular la antigüedad; lo pasa la lista para que todos los renglones coincidan. */
  readonly now = input.required<Date>();
  /** Falso cuando la lista está filtrada por estado: el filtro elegido ya lo dice. */
  readonly showStatus = input(true);
  /** En Volver a escribir, la fecha es la del próximo contacto y no la de llegada. */
  readonly followUp = input(false);
  /** En las listas que empiezan por quien más espera, la fecha es cuánto lleva en el estado. */
  readonly inStatus = input(false);
  /** Es el cliente abierto en el detalle. */
  readonly current = input(false);
  /**
   * Fuera de Clientes (las listas de Hoy): abre el cliente dentro de Clientes filtrada por este
   * estado, para que volver deje la lista de donde vino.
   */
  readonly from = input<LeadStatusId | null>(null);

  private readonly leads = inject(LeadsApi);

  protected readonly unread = computed(() => this.leads.isUnread(this.lead()));
  protected readonly name = computed(() => displayName(this.lead().name));
  protected readonly letters = computed(() => initials(this.lead().name));
  protected readonly statusName = computed(() => leadStatusName(this.lead().status));
  protected readonly age = computed(() =>
    ageLabel(this.inStatus() ? this.lead().statusChangedAt : this.lead().createdAt, this.now()),
  );
  protected readonly far = computed(() => isFarTrip(this.lead(), businessDate(this.now())));
  protected readonly due = computed(() => {
    const day = this.followUp() ? this.lead().nextContactOn : null;
    return day ? dueLabel(day, this.now()) : null;
  });
  protected readonly summary = computed(() => {
    const l = this.lead();
    const year = Number(businessDate(this.now()).slice(0, 4));
    return `${tripDates(l.startDate, l.endDate, year)}, ${partyLabel(l.partySize)}`;
  });
}
