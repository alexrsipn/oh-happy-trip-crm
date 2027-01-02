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
  editableValues,
  isLeadField,
  LEAD_PRIORITIES,
  type LeadDetail,
  type LeadEdits,
  MIN_RESERVED_ON,
} from '@oht/shared';
import { EDIT_FIELD_NAMES, PRIORITY_NAMES, shortDate } from '../leads/format';
import { LeadChanges, SHEET_MODE_MESSAGE } from '../leads/lead-changes';
import { WorkModeService } from '../mode/work-mode.service';
import { Sheet } from '../ui/sheet';
import { checkFields, fieldValue, LeadFields, PHONE_ERROR } from './lead-fields';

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

function valueOf(field: Field, form: Form): string | number | null {
  return isLeadField(field) ? fieldValue(field, form[field]) : form[field] || null;
}

const EMPTY = Object.fromEntries(FIELDS.map((f) => [f, ''])) as Form;

/** Hoja «Editar datos» (docs/diseno.md, Edición). Solo manda lo que cambió. */
@Component({
  selector: 'oht-edit-sheet',
  imports: [LeadFields, Sheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <oht-sheet #sheet heading="Editar datos" [canClose]="canClose">
      <form #formElement tabindex="-1" (submit)="save($event)" novalidate>
        <oht-lead-fields
          prefix="editar"
          [form]="form()"
          [errors]="errors()"
          [readOnly]="!workMode.canEdit()"
          [opening]="opening()"
          (wrote)="write($event.field, $event.value)"
        />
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

  protected readonly names = EDIT_FIELD_NAMES;
  protected readonly priorityNames = PRIORITY_NAMES;
  protected readonly priorities = LEAD_PRIORITIES;
  protected readonly minReserved = MIN_RESERVED_ON;

  /** Lo que había al abrir: dice qué cambió aquí. */
  private start: Form = EMPTY;
  /** Lo que se sabe guardado: si ya no es eso, alguien más lo cambió. */
  private base: LeadEdits | null = null;
  protected readonly form = signal<Form>(EMPTY);
  protected readonly opening = signal(0);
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
    this.opening.update((n) => n + 1);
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
          this.errors.set({ phone: PHONE_ERROR });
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

  protected write(field: Field, value: string): void {
    this.form.update((form) => ({ ...form, [field]: value }));
    this.errors.update((errors) => ({ ...errors, [field]: undefined }));
  }

  private changedFields(): Field[] {
    const form = this.form();
    return FIELDS.filter((f) => form[f].trim() !== this.start[f].trim());
  }

  private check(fields: readonly Field[]): Partial<Record<Field, string>> {
    const form = this.form();
    const errors: Partial<Record<Field, string>> = checkFields(form, (f) => fields.includes(f));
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
