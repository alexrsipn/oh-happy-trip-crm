import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { LEAD_FIELDS, type LeadEdits, type LeadField, type LeadListItem } from '@oht/shared';
import { LeadChanges, SETTLE_MS, SHEET_MODE_MESSAGE } from '../leads/lead-changes';
import { WorkModeService } from '../mode/work-mode.service';
import { Icon } from '../ui/icon';
import { Sheet } from '../ui/sheet';
import {
  checkFields,
  type FieldErrors,
  type FieldTexts,
  fieldValue,
  LeadFields,
  PHONE_ERROR,
} from './lead-fields';
import { LeadRow } from './lead-row';

const EMPTY = Object.fromEntries(LEAD_FIELDS.map((f) => [f, ''])) as FieldTexts;

/**
 * «+» de la navegación y su hoja (docs/diseno.md, Agregar cliente). En la fase 2 solo agrega
 * clientes, así que abre la hoja sin pasar por el menú. Lo escrito no se guarda en el dispositivo.
 */
@Component({
  selector: 'oht-add-client',
  imports: [Icon, LeadFields, LeadRow, Sheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (workMode.canEdit()) {
      <button
        type="button"
        class="mas"
        aria-label="Agregar cliente"
        aria-haspopup="dialog"
        (click)="open()"
      >
        <oht-icon name="plus" />
      </button>
    }
    <!-- Fuera del botón: si el modo cambia con la hoja abierta, lo escrito se queda a la vista. -->
    <oht-sheet #sheet heading="Agregar cliente" [canClose]="canClose" (closed)="clear()">
      <form #formElement (submit)="save($event)" novalidate>
        <oht-lead-fields
          prefix="alta"
          part="main"
          [form]="form()"
          [errors]="errors()"
          [readOnly]="locked()"
          (wrote)="write($event.field, $event.value)"
        />
        <details #more>
          <summary>Agregar más detalles</summary>
          <oht-lead-fields
            prefix="alta"
            part="more"
            [form]="form()"
            [errors]="errors()"
            [readOnly]="locked()"
            [opening]="opening()"
            (wrote)="write($event.field, $event.value)"
          />
        </details>
        @if (matches().length) {
          <div class="repetidos" role="alert">
            <p>Este teléfono ya está registrado. Ábrelo, o agrégalo si es otro viaje.</p>
            <ul class="grupo-clientes">
              @for (match of matches(); track match.id) {
                <li><oht-lead-row [lead]="match" [now]="now()" (click)="sheet.close()" /></li>
              }
            </ul>
          </div>
        }
        @if (problem(); as message) {
          <p class="aviso" role="alert">{{ message }}</p>
        }
        @if (workMode.canEdit()) {
          <button type="submit" class="boton" [disabled]="changes.busy()">
            {{
              changes.busy()
                ? 'Agregando…'
                : error()
                  ? 'Reintentar'
                  : matches().length
                    ? 'Agregar de todos modos'
                    : 'Agregar'
            }}
          </button>
        }
        <button type="button" class="boton secundario" (click)="sheet.dismiss()">
          {{ workMode.canEdit() ? 'Cancelar' : 'Cerrar' }}
        </button>
      </form>
    </oht-sheet>
  `,
  styles: `
    /* El botón es el elemento de la barra; la hoja no ocupa una columna. */
    :host {
      display: contents;
    }
    oht-sheet {
      position: absolute;
    }
    /* DESIGN.md, Navigation: ícono de 36 px en azul. */
    .mas {
      display: grid;
      place-items: center;
      height: 3.25rem;
      min-width: 3.5rem;
      padding: 0;
      border: 0;
      border-radius: 0.75rem;
      background: none;
      color: var(--azul);
      cursor: pointer;
    }
    .mas ::ng-deep svg {
      width: 2.25rem;
      height: 2.25rem;
    }
    form {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 0.75rem;
    }
    summary {
      display: flex;
      align-items: center;
      min-height: 2.75rem;
      color: var(--azul-profundo);
      font-weight: 600;
      cursor: pointer;
    }
    summary::before {
      content: '+';
      width: 1.25rem;
      font-size: 1.25rem;
    }
    details[open] > summary::before {
      content: '−';
    }
    summary::-webkit-details-marker {
      display: none;
    }
    details[open] > summary {
      margin-bottom: 0.25rem;
    }
    .repetidos p {
      margin: 0 0 0.5rem;
      font-weight: 600;
    }
    .aviso {
      margin: 0;
    }
  `,
})
export class AddClient {
  protected readonly changes = inject(LeadChanges);
  protected readonly workMode = inject(WorkModeService);
  private readonly router = inject(Router);

  private readonly sheet = viewChild.required<Sheet>('sheet');
  private readonly more = viewChild.required<ElementRef<HTMLDetailsElement>>('more');
  private readonly formElement = viewChild.required<ElementRef<HTMLFormElement>>('formElement');

  /** De él sale el id del cliente: el mismo mientras la hoja siga abierta. */
  private requestId = '';
  private warnedAt = 0;
  protected readonly opening = signal(0);
  protected readonly now = signal(new Date());
  protected readonly form = signal<FieldTexts>(EMPTY);
  protected readonly errors = signal<FieldErrors>({});
  /** Quienes ya tienen el teléfono escrito. */
  protected readonly matches = signal<LeadListItem[]>([]);
  protected readonly error = signal<string | null>(null);
  private readonly blank = computed(() => LEAD_FIELDS.every((f) => this.form()[f].trim() === ''));
  protected readonly problem = computed(() =>
    this.workMode.canEdit() || this.blank() ? this.error() : SHEET_MODE_MESSAGE,
  );
  /** Mientras se guarda no se escribe: lo que se ve es lo que se mandó. */
  protected readonly locked = computed(() => !this.workMode.canEdit() || this.changes.busy());

  protected open(): void {
    this.requestId = crypto.randomUUID();
    this.opening.update((n) => n + 1);
    this.now.set(new Date());
    this.more().nativeElement.open = false;
    // El foco cae en Nombre: abre el teclado, que es lo primero que se usa.
    this.sheet().open();
  }

  /** Cerrada no conserva datos de nadie, y la próxima vez empieza vacía. */
  protected clear(): void {
    this.form.set(EMPTY);
    this.errors.set({});
    this.matches.set([]);
    this.error.set(null);
  }

  protected readonly canClose = (): boolean =>
    !this.workMode.canEdit() || this.blank() || confirm('¿Cerrar sin agregar a este cliente?');

  protected write(field: LeadField, value: string): void {
    this.form.update((form) => ({ ...form, [field]: value }));
    this.errors.update((errors) => ({ ...errors, [field]: undefined }));
    // Otro teléfono: el aviso ya no aplica y se compara de nuevo.
    if (field === 'phone') this.matches.set([]);
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.workMode.canEdit() || this.changes.busy()) return;
    const known = this.matches();
    // El segundo de dos toques seguidos no confirma un aviso que nadie alcanzó a leer.
    if (known.length && performance.now() < this.warnedAt + SETTLE_MS) return;

    const form = this.form();
    const errors = checkFields(form, () => true);
    if (!form.name.trim()) errors.name = 'Escribe su nombre.';
    if (!form.phone.trim()) errors.phone = 'Escribe su teléfono.';
    this.errors.set(errors);
    if (Object.keys(errors).length) {
      this.focusError();
      return;
    }
    this.error.set(null);
    const lead = Object.fromEntries(
      LEAD_FIELDS.map((f) => [f, fieldValue(f, form[f])]).filter(([, value]) => value !== null),
    ) as Partial<Pick<LeadEdits, LeadField>>;
    const outcome = await this.changes.create({
      requestId: this.requestId,
      lead,
      allowDuplicate: known.length > 0,
    });
    switch (outcome.kind) {
      case 'applied':
        this.sheet().close();
        void this.router.navigate(['/clientes', outcome.lead.id], {
          queryParamsHandling: 'preserve',
        });
        return;
      case 'duplicate':
        this.now.set(new Date());
        this.warnedAt = performance.now();
        this.matches.set(outcome.matches);
        return;
      case 'invalid_phone':
        this.errors.set({ phone: PHONE_ERROR });
        this.focusError();
        return;
      case 'rejected':
        this.error.set('No se pudo agregar con estos datos. Revísalos.');
        return;
      case 'failed':
        this.error.set('No sabemos si se guardó. Reintenta: no se agrega dos veces.');
        return;
      case 'sheet_mode':
      case 'ignored':
    }
  }

  private focusError(): void {
    // Después de pintar: el campo ya está marcado. Si está en los detalles, se abren.
    setTimeout(() => {
      const field =
        this.formElement().nativeElement.querySelector<HTMLElement>('[aria-invalid="true"]');
      if (field && this.more().nativeElement.contains(field)) {
        this.more().nativeElement.open = true;
      }
      field?.focus();
    });
  }
}
