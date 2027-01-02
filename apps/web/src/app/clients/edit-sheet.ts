import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import {
  businessDate,
  destinationId,
  DESTINATIONS,
  editableValues,
  LEAD_MAX_PARTY,
  LEAD_MAX_PHONE,
  LEAD_MAX_TEXT,
  LEAD_PRIORITIES,
  type LeadDetail,
  type LeadEdits,
  MIN_RESERVED_ON,
} from '@oht/shared';
import { EDIT_FIELD_NAMES, PRIORITY_NAMES, shortDate } from '../leads/format';
import { LeadChanges, SHEET_MODE_MESSAGE } from '../leads/lead-changes';
import { WorkModeService } from '../mode/work-mode.service';
import { Sheet } from '../ui/sheet';

/** Lo que va en la hoja: todo menos las notas y el próximo contacto, que van en la pestaña. */
type Field = Exclude<keyof LeadEdits, 'notes' | 'next_contact'>;
type Form = Record<Field, string>;

const FIELDS = [
  'name',
  'phone',
  'email',
  'destination',
  'start_date',
  'end_date',
  'party_size',
  'budget',
  'channel',
  'priority',
  'reserved_on',
] as const satisfies readonly Field[];

/** Lo que escribe quien elige «Otro» en Destino. */
const OTHER = 'otro';

/** Como lo guarda la API: sin espacios a los lados, y vacío es «sin dato». */
function valueOf(field: Field, form: Form): string | number | null {
  const text = form[field].trim();
  if (text === '') return null;
  if (field === 'party_size') return Number(text);
  return field === 'email' ? text.toLowerCase() : text;
}

const EMPTY = Object.fromEntries(FIELDS.map((f) => [f, ''])) as Form;

/** Hoja «Editar datos» (docs/diseno.md, Edición). Solo manda lo que cambió. */
@Component({
  selector: 'oht-edit-sheet',
  imports: [Sheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <oht-sheet #sheet heading="Editar datos" [canClose]="canClose">
      <form #formElement tabindex="-1" (submit)="save($event)" novalidate>
        @for (f of texts; track f.field) {
          @if (f.field === 'budget') {
            <div>
              <label for="editar-destination">{{ names.destination }}</label>
              <select
                id="editar-destination"
                [disabled]="!workMode.canEdit()"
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
                  [readOnly]="!workMode.canEdit()"
                  [value]="form().destination"
                  (input)="typed('destination', $event)"
                />
              }
            </div>
            <div class="fechas">
              @for (d of dates; track d) {
                <div>
                  <label [attr.for]="'editar-' + d">{{ names[d] }}</label>
                  <input
                    type="date"
                    [id]="'editar-' + d"
                    [readOnly]="!workMode.canEdit()"
                    [value]="form()[d]"
                    [attr.aria-invalid]="!!errors()[d]"
                    [attr.aria-describedby]="errors()[d] ? 'editar-' + d + '-error' : null"
                    (input)="typed(d, $event)"
                  />
                  @if (errors()[d]; as message) {
                    <p class="error-campo" role="alert" [id]="'editar-' + d + '-error'">
                      {{ message }}
                    </p>
                  }
                </div>
              }
            </div>
          }
          <div>
            <label [attr.for]="'editar-' + f.field">{{ names[f.field] }}</label>
            <input
              autocomplete="off"
              [type]="f.field === 'phone' ? 'tel' : 'text'"
              [id]="'editar-' + f.field"
              [attr.inputmode]="f.mode"
              [attr.autocapitalize]="f.field === 'email' ? 'none' : null"
              [maxLength]="f.max"
              [readOnly]="!workMode.canEdit()"
              [value]="form()[f.field]"
              [attr.aria-invalid]="!!errors()[f.field]"
              [attr.aria-describedby]="errors()[f.field] ? 'editar-' + f.field + '-error' : null"
              (input)="typed(f.field, $event)"
            />
            @if (errors()[f.field]; as message) {
              <p class="error-campo" role="alert" [id]="'editar-' + f.field + '-error'">
                {{ message }}
              </p>
            }
          </div>
        }
        <div>
          <label for="editar-priority">{{ names.priority }}</label>
          <select
            id="editar-priority"
            [disabled]="!workMode.canEdit()"
            (change)="typed('priority', $event)"
          >
            <option value="" [selected]="!form().priority">Sin prioridad</option>
            @for (p of priorities; track p) {
              <option [value]="p" [selected]="form().priority === p">
                {{ priorityNames[p] }}
              </option>
            }
          </select>
        </div>
        @if (reserved()) {
          <div>
            <label for="editar-reserved_on">{{ names.reserved_on }}</label>
            <input
              type="date"
              id="editar-reserved_on"
              [min]="minReserved"
              [max]="today()"
              [readOnly]="!workMode.canEdit()"
              [value]="form().reserved_on"
              [attr.aria-invalid]="!!errors().reserved_on"
              [attr.aria-describedby]="errors().reserved_on ? 'editar-reserved_on-error' : null"
              (input)="typed('reserved_on', $event)"
            />
            @if (errors().reserved_on; as message) {
              <p class="error-campo" role="alert" id="editar-reserved_on-error">{{ message }}</p>
            }
          </div>
        }
        <p class="nota">Las respuestas del formulario no cambian.</p>
        @if (clashes().length) {
          <div class="aviso" role="alert">
            <p>Alguien más cambió esto mientras editabas. Si guardas, reemplazas:</p>
            <ul>
              @for (c of clashes(); track c.name) {
                <li>{{ c.name }}: {{ c.value }}</li>
              }
            </ul>
          </div>
        }
        @if (problem(); as message) {
          <p class="aviso" role="alert">{{ message }}</p>
        }
        @if (workMode.canEdit()) {
          <button type="submit" class="boton" [disabled]="changes.busy()">
            {{ changes.busy() ? 'Guardando…' : failed() ? 'Reintentar' : 'Guardar' }}
          </button>
        }
        <button type="button" class="boton secundario" (click)="sheet.dismiss()">
          {{ workMode.canEdit() ? 'Cancelar' : 'Cerrar' }}
        </button>
      </form>
    </oht-sheet>
  `,
  styles: `
    form {
      outline: none;
      box-shadow: none;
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
    .nota {
      margin: 0;
      color: var(--tinta-suave);
      font-size: var(--tipo-dato);
    }
    .error-campo {
      margin: 0.3125rem 0 0;
      color: var(--urgente);
      font-weight: 600;
    }
    .aviso {
      margin: 0;
    }
    .aviso p,
    .aviso ul {
      margin: 0;
    }
    .aviso ul {
      padding-left: 1.25rem;
      font-weight: 400;
      overflow-wrap: anywhere;
    }
  `,
})
export class EditSheet {
  protected readonly changes = inject(LeadChanges);
  protected readonly workMode = inject(WorkModeService);

  readonly lead = input.required<LeadDetail | null>();

  private readonly sheet = viewChild.required<Sheet>('sheet');
  private readonly formElement = viewChild.required<ElementRef<HTMLFormElement>>('formElement');

  /** Campos de texto, en el orden de la hoja. Destino y fechas van antes de Presupuesto. */
  protected readonly texts = [
    { field: 'name', mode: null, max: LEAD_MAX_TEXT },
    { field: 'phone', mode: null, max: LEAD_MAX_PHONE },
    { field: 'budget', mode: null, max: LEAD_MAX_TEXT },
    { field: 'party_size', mode: 'numeric', max: String(LEAD_MAX_PARTY).length },
    { field: 'email', mode: 'email', max: LEAD_MAX_TEXT },
    { field: 'channel', mode: null, max: LEAD_MAX_TEXT },
  ] as const;
  protected readonly dates = ['start_date', 'end_date'] as const;
  protected readonly names = EDIT_FIELD_NAMES;
  protected readonly priorityNames = PRIORITY_NAMES;
  protected readonly priorities = LEAD_PRIORITIES;
  protected readonly destinations = DESTINATIONS;
  protected readonly otherValue = OTHER;
  protected readonly maxText = LEAD_MAX_TEXT;
  protected readonly minReserved = MIN_RESERVED_ON;

  /** Lo que había al abrir: dice qué cambió aquí. */
  private start: Form = EMPTY;
  /** Lo que se sabe guardado: si ya no es eso, alguien más lo cambió. */
  private base: LeadEdits | null = null;
  protected readonly form = signal<Form>(EMPTY);
  protected readonly other = signal(false);
  protected readonly today = signal('');
  protected readonly errors = signal<Partial<Record<Field, string>>>({});
  protected readonly clashes = signal<{ name: string; value: string }[]>([]);
  private readonly error = signal<string | null>(null);
  protected readonly failed = computed(() => this.error() !== null);
  protected readonly problem = computed(() =>
    this.workMode.canEdit() ? this.error() : SHEET_MODE_MESSAGE,
  );
  protected readonly reserved = computed(() => this.lead()?.status === 'reservado');

  open(): void {
    const lead = this.lead();
    if (!lead) return;
    const values = editableValues(lead);
    this.base = values;
    this.start = Object.fromEntries(FIELDS.map((f) => [f, String(values[f] ?? '')])) as Form;
    this.form.set(this.start);
    this.other.set(values.destination !== null && destinationId(values.destination) === null);
    this.today.set(businessDate(new Date()));
    this.errors.set({});
    this.clashes.set([]);
    this.error.set(null);
    this.sheet().open();
    // No al primer campo: en el iPhone abriría el teclado encima de lo demás.
    this.formElement().nativeElement.focus({ preventScroll: true });
  }

  /** Cerrar con algo escrito pide confirmar; en modo hoja ya no hay nada que guardar. */
  protected readonly canClose = (): boolean =>
    !this.workMode.canEdit() ||
    this.changedFields().length === 0 ||
    confirm('Hay cambios sin guardar. ¿Cerrar sin guardarlos?');

  protected typed(field: Field, event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
    this.write(field, target.value);
  }

  protected pickedDestination(event: Event): void {
    if (!(event.target instanceof HTMLSelectElement)) return;
    const other = event.target.value === OTHER;
    this.other.set(other);
    this.write('destination', other ? '' : event.target.value);
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const lead = this.lead();
    if (!lead || !this.base || this.changes.busy()) return;
    const fields = this.changedFields();
    if (fields.length === 0) {
      this.sheet().close();
      return;
    }
    const errors = this.check(fields);
    this.errors.set(errors);
    if (Object.keys(errors).length) {
      this.focusError();
      return;
    }
    this.error.set(null);
    this.clashes.set([]);
    const form = this.form();
    const changes = Object.fromEntries(
      fields.map((f) => [f, valueOf(f, form)]),
    ) as Partial<LeadEdits>;
    const outcome = await this.changes.edit(lead, this.base, changes, 'Datos guardados');
    switch (outcome.kind) {
      case 'applied':
        this.sheet().close();
        return;
      case 'conflict': {
        // Ya se vio lo que hay: guardar otra vez es decidir reemplazarlo.
        const now = editableValues(outcome.lead);
        this.base = now;
        this.clashes.set(
          FIELDS.filter((f) => outcome.fields.includes(f)).map((f) => ({
            name: EDIT_FIELD_NAMES[f],
            value: this.show(f, now[f]),
          })),
        );
        return;
      }
      case 'rejected':
        if (changes.phone) {
          this.errors.set({ phone: 'Revisa el teléfono: 10 dígitos, o con + y la lada del país.' });
          this.focusError();
        } else this.error.set('No se pudieron guardar estos datos. Revísalos.');
        return;
      case 'failed':
        this.error.set('No se guardaron los datos. Revisa tu conexión.');
        return;
      case 'sheet_mode':
      case 'ignored':
    }
  }

  private write(field: Field, value: string): void {
    this.form.update((form) => ({ ...form, [field]: value }));
    this.errors.update((errors) => ({ ...errors, [field]: undefined }));
  }

  private changedFields(): Field[] {
    const form = this.form();
    return FIELDS.filter((f) => form[f].trim() !== this.start[f].trim());
  }

  private check(fields: readonly Field[]): Partial<Record<Field, string>> {
    const form = this.form();
    const errors: Partial<Record<Field, string>> = {};
    const has = (f: Field) => fields.includes(f) && form[f].trim() !== '';
    if (has('email') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      errors.email = 'Revisa el correo: le falta algo.';
    }
    if (has('party_size') && !/^0*[1-9]\d*$/.test(form.party_size.trim())) {
      errors.party_size = 'Escribe cuántas personas con un número.';
    }
    const dates = fields.includes('start_date') || fields.includes('end_date');
    if (dates && form.start_date && form.end_date && form.end_date < form.start_date) {
      errors.end_date = 'El viaje termina antes de empezar.';
    }
    if (
      fields.includes('reserved_on') &&
      (form.reserved_on < MIN_RESERVED_ON || form.reserved_on > businessDate(new Date()))
    ) {
      errors.reserved_on = 'Elige una fecha de hoy o anterior.';
    }
    return errors;
  }

  private show(field: Field, value: string | number | null): string {
    if (value === null) return 'vacío';
    if (field === 'priority') return PRIORITY_NAMES[value] ?? String(value);
    if (field === 'start_date' || field === 'end_date' || field === 'reserved_on') {
      return shortDate(String(value), -1);
    }
    return String(value);
  }

  private focusError(): void {
    // Después de pintar: el campo ya está marcado.
    setTimeout(() => {
      this.formElement().nativeElement.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    });
  }
}
