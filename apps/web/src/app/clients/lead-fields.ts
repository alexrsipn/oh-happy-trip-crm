import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  output,
} from '@angular/core';
import {
  destinationId,
  DESTINATIONS,
  LEAD_FIELD_NAMES,
  LEAD_MAX_PARTY,
  LEAD_MAX_PHONE,
  LEAD_MAX_TEXT,
  type LeadField,
} from '@oht/shared';

/** Lo escrito en cada campo, tal cual. */
export type FieldTexts = Record<LeadField, string>;
export type FieldErrors = Partial<Record<LeadField, string>>;

export const PHONE_ERROR = 'Revisa el teléfono: 10 dígitos, o con + y la lada del país.';

/** Como lo guarda la API: sin espacios a los lados, y vacío es «sin dato». */
export function fieldValue(field: LeadField, written: string): string | number | null {
  const text = written.trim();
  if (text === '') return null;
  if (field === 'party_size') return Number(text);
  return field === 'email' ? text.toLowerCase() : text;
}

/** Lo que se puede revisar sin la API, solo en los campos que se van a mandar. */
export function checkFields(form: FieldTexts, sent: (field: LeadField) => boolean): FieldErrors {
  const errors: FieldErrors = {};
  const has = (f: LeadField) => sent(f) && form[f].trim() !== '';
  if (has('email') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
    errors.email = 'Revisa el correo: le falta algo.';
  }
  if (has('party_size') && !/^0*[1-9]\d*$/.test(form.party_size.trim())) {
    errors.party_size = 'Escribe cuántas personas con un número.';
  }
  const dates = sent('start_date') || sent('end_date');
  if (dates && form.start_date && form.end_date && form.end_date < form.start_date) {
    errors.end_date = 'El viaje termina antes de empezar.';
  }
  return errors;
}

/** Lo que escribe quien elige «Otro» en Destino. */
const OTHER = 'otro';

/** Campos de texto, en el orden de la hoja. Destino y fechas van antes de Presupuesto. */
const TEXTS = [
  { field: 'name', mode: null, caps: 'words', max: LEAD_MAX_TEXT },
  { field: 'phone', mode: null, caps: null, max: LEAD_MAX_PHONE },
  { field: 'budget', mode: null, caps: null, max: LEAD_MAX_TEXT },
  { field: 'party_size', mode: 'numeric', caps: null, max: String(LEAD_MAX_PARTY).length },
  { field: 'email', mode: 'email', caps: 'none', max: LEAD_MAX_TEXT },
  { field: 'channel', mode: null, caps: null, max: LEAD_MAX_TEXT },
] as const;

/** Los nueve campos del cliente, para Editar datos y Agregar cliente (docs/diseno.md). */
@Component({
  selector: 'oht-lead-fields',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (f of texts(); track f.field) {
      @if (f.field === 'budget') {
        <div>
          <label [attr.for]="prefix() + '-destination'">{{ names.destination }}</label>
          <select
            [id]="prefix() + '-destination'"
            [disabled]="readOnly()"
            (change)="pickedDestination($event)"
          >
            <option value="" [selected]="!other() && !form().destination">Por definir</option>
            @for (d of destinations; track d.id) {
              <option [value]="d.name" [selected]="!other() && form().destination === d.name">
                {{ d.name }}
              </option>
            }
            <option [value]="otherValue" [selected]="other()">Otro</option>
          </select>
          @if (other()) {
            <input
              type="text"
              class="otro"
              autocomplete="off"
              aria-label="Otro destino"
              [maxLength]="maxText"
              [readOnly]="readOnly()"
              [value]="form().destination"
              (input)="typedOther($event)"
            />
          }
        </div>
        <div class="fechas">
          @for (d of dates; track d) {
            <div>
              <label [attr.for]="prefix() + '-' + d">{{ names[d] }}</label>
              <input
                type="date"
                [id]="prefix() + '-' + d"
                [readOnly]="readOnly()"
                [value]="form()[d]"
                [attr.aria-invalid]="!!errors()[d]"
                [attr.aria-describedby]="errors()[d] ? prefix() + '-' + d + '-error' : null"
                (input)="typed(d, $event)"
              />
              @if (errors()[d]; as message) {
                <p class="error-campo" role="alert" [id]="prefix() + '-' + d + '-error'">
                  {{ message }}
                </p>
              }
            </div>
          }
        </div>
      }
      <div>
        <label [attr.for]="prefix() + '-' + f.field">{{ names[f.field] }}</label>
        <input
          autocomplete="off"
          [type]="f.field === 'phone' ? 'tel' : 'text'"
          [id]="prefix() + '-' + f.field"
          [attr.inputmode]="f.mode"
          [attr.autocapitalize]="f.caps"
          [maxLength]="f.max"
          [readOnly]="readOnly()"
          [value]="form()[f.field]"
          [attr.aria-invalid]="!!errors()[f.field]"
          [attr.aria-describedby]="errors()[f.field] ? prefix() + '-' + f.field + '-error' : null"
          (input)="typed(f.field, $event)"
        />
        @if (errors()[f.field]; as message) {
          <p class="error-campo" role="alert" [id]="prefix() + '-' + f.field + '-error'">
            {{ message }}
          </p>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 0.75rem;
    }
    /* El estilo global de los campos de texto es el de los códigos de acceso, en mayúsculas. */
    input {
      letter-spacing: normal;
      text-transform: none;
    }
    .otro {
      margin-top: 0.5rem;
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
      margin: 0.3125rem 0 0;
      color: var(--urgente);
      font-weight: 600;
    }
  `,
})
export class LeadFields {
  /** Para los ids: las dos hojas pueden estar a la vez en la página. */
  readonly prefix = input.required<string>();
  /** `main`: nombre y teléfono. `more`: los otros siete. */
  readonly part = input<'all' | 'main' | 'more'>('all');
  readonly form = input.required<FieldTexts>();
  readonly errors = input<FieldErrors>({});
  readonly readOnly = input(false);
  /** Cambia cada vez que se abre la hoja: «Otro» se decide de nuevo. */
  readonly opening = input(0);
  readonly wrote = output<{ field: LeadField; value: string }>();

  protected readonly texts = computed(() => {
    const part = this.part();
    return TEXTS.filter(
      ({ field }) =>
        part === 'all' || (part === 'main') === (field === 'name' || field === 'phone'),
    );
  });
  protected readonly dates = ['start_date', 'end_date'] as const;
  protected readonly names = LEAD_FIELD_NAMES;
  protected readonly destinations = DESTINATIONS;
  protected readonly otherValue = OTHER;
  protected readonly maxText = LEAD_MAX_TEXT;

  private readonly pickedOther = linkedSignal<number, boolean>({
    source: this.opening,
    computation: () => false,
  });
  protected readonly other = computed(() => {
    const destination = this.form().destination;
    return this.pickedOther() || (destination !== '' && destinationId(destination) === null);
  });

  protected typed(field: LeadField, event: Event): void {
    if (event.target instanceof HTMLInputElement) {
      this.wrote.emit({ field, value: event.target.value });
    }
  }

  /** Borrar lo escrito no regresa a «Por definir» con el dedo todavía en el campo. */
  protected typedOther(event: Event): void {
    this.pickedOther.set(true);
    this.typed('destination', event);
  }

  protected pickedDestination(event: Event): void {
    if (!(event.target instanceof HTMLSelectElement)) return;
    const other = event.target.value === OTHER;
    this.pickedOther.set(other);
    this.wrote.emit({ field: 'destination', value: other ? '' : event.target.value });
  }
}
