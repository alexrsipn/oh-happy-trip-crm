import {
  ChangeDetectionStrategy,
  Component,
  computed,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  DESTINATIONS,
  LEAD_PRIORITIES,
  type LeadFilters,
  OTHER_DESTINATION,
  parseLeadFilters,
  WITHOUT,
} from '@oht/shared';
import { PRIORITY_NAMES } from '../leads/format';
import { Sheet } from '../ui/sheet';
import { hasFilters } from './filters';

const DATES = 'fechas';

/** Hoja «Filtros» de Clientes (docs/diseno.md, Clientes). Se aplican al tocar «Ver clientes». */
@Component({
  selector: 'oht-filters-sheet',
  imports: [Sheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <oht-sheet #sheet heading="Filtros">
      <form (submit)="apply($event)" novalidate>
        <div>
          <label for="filtro-destino">Destino</label>
          <select id="filtro-destino" (change)="picked(destination, $event)">
            <option value="" [selected]="destination() === ''">Todos</option>
            @for (d of destinations; track d.id) {
              <option [value]="d.id" [selected]="destination() === d.id">{{ d.name }}</option>
            }
            <option [value]="otherDestination" [selected]="destination() === otherDestination">
              Otro destino
            </option>
            <option [value]="without" [selected]="destination() === without">Sin destino</option>
          </select>
        </div>
        <div>
          <label for="filtro-viaje">Fecha de salida</label>
          <select id="filtro-viaje" (change)="picked(trip, $event)">
            <option value="" [selected]="trip() === ''">Cualquiera</option>
            <option [value]="datesValue" [selected]="trip() === datesValue">Entre fechas</option>
            <option value="lejos" [selected]="trip() === 'lejos'">Más de un año</option>
            <option value="sin_fecha" [selected]="trip() === 'sin_fecha'">Sin fecha</option>
          </select>
        </div>
        @if (trip() === datesValue) {
          <div class="fechas">
            <div>
              <label for="filtro-desde">Desde</label>
              <input
                type="date"
                id="filtro-desde"
                [value]="from()"
                [attr.aria-invalid]="!!error()"
                [attr.aria-describedby]="error() ? 'filtro-fechas-error' : null"
                (input)="picked(from, $event)"
              />
            </div>
            <div>
              <label for="filtro-hasta">Hasta</label>
              <input
                type="date"
                id="filtro-hasta"
                [value]="to()"
                [attr.aria-invalid]="!!error()"
                [attr.aria-describedby]="error() ? 'filtro-fechas-error' : null"
                (input)="picked(to, $event)"
              />
            </div>
          </div>
          @if (error(); as message) {
            <p class="error-campo" role="alert" id="filtro-fechas-error">{{ message }}</p>
          }
        }
        <div>
          <label for="filtro-prioridad">Prioridad</label>
          <select id="filtro-prioridad" (change)="picked(priority, $event)">
            <option value="" [selected]="priority() === ''">Todas</option>
            @for (p of priorities; track p) {
              <option [value]="p" [selected]="priority() === p">{{ priorityNames[p] }}</option>
            }
            <option [value]="without" [selected]="priority() === without">Sin prioridad</option>
          </select>
        </div>
        <button type="submit" class="boton">Ver clientes</button>
        @if (active()) {
          <button type="button" class="boton secundario" (click)="done({})">Quitar filtros</button>
        }
        <button type="button" class="boton secundario" (click)="sheet.close()">Cancelar</button>
      </form>
    </oht-sheet>
  `,
  styles: `
    form {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 0.75rem;
    }
    .fechas {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
      gap: 0.75rem;
    }
    .fechas > div {
      min-width: 0;
    }
    .error-campo {
      margin: -0.4375rem 0 0;
      color: var(--urgente);
      font-weight: 600;
    }
  `,
})
export class FiltersSheet {
  readonly applied = output<LeadFilters>();

  private readonly sheet = viewChild.required<Sheet>('sheet');
  protected readonly destinations = DESTINATIONS;
  protected readonly otherDestination = OTHER_DESTINATION;
  protected readonly without = WITHOUT;
  protected readonly priorities = LEAD_PRIORITIES;
  protected readonly priorityNames = PRIORITY_NAMES;
  protected readonly datesValue = DATES;

  private readonly current = signal<LeadFilters>({});
  protected readonly active = computed(() => hasFilters(this.current()));
  protected readonly destination = signal('');
  protected readonly trip = signal('');
  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly priority = signal('');
  protected readonly error = signal<string | null>(null);

  open(filters: LeadFilters): void {
    this.current.set(filters);
    this.destination.set(filters.destination ?? '');
    this.from.set(filters.from ?? '');
    this.to.set(filters.to ?? '');
    this.trip.set(filters.trip ?? (filters.from || filters.to ? DATES : ''));
    this.priority.set(filters.priority ?? '');
    this.error.set(null);
    this.sheet().open();
  }

  protected picked(field: { set(value: string): void }, event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
    field.set(target.value);
    this.error.set(null);
  }

  protected apply(event: Event): void {
    event.preventDefault();
    const dates = this.trip() === DATES;
    if (dates && !this.from() && !this.to()) {
      this.error.set('Elige al menos una fecha.');
      return;
    }
    const values = {
      destination: this.destination(),
      from: dates ? this.from() : '',
      to: dates ? this.to() : '',
      trip: dates ? '' : this.trip(),
      priority: this.priority(),
    };
    const { filters, valid } = parseLeadFilters((key) => values[key] || null);
    if (!valid) {
      this.error.set('«Hasta» debe ser igual o posterior a «Desde».');
      return;
    }
    this.done(filters);
  }

  protected done(filters: LeadFilters): void {
    this.sheet().close();
    this.applied.emit(filters);
  }
}
