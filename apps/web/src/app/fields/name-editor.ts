import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  cleanCustomName,
  CUSTOM_NAME_MAX,
  fieldNamed,
  isCustomName,
  LEAD_FIELD_NAMES,
  normalizeSearch,
} from '@oht/shared';

const MAX_SUGGESTIONS = 5;

/**
 * Nombres ya usados que contienen lo escrito, sin distinguir acentos ni mayúsculas: primero los que
 * empiezan igual. Los que solo cambian en acentos o mayúsculas cuentan como uno.
 */
export function suggestNames(used: readonly string[], written: string): string[] {
  const text = normalizeSearch(written);
  const byKey = new Map<string, string>();
  for (const name of used) {
    const key = normalizeSearch(name);
    if (key !== text && key.includes(text) && !byKey.has(key)) byKey.set(key, name);
  }
  const rank = (key: string) => (key.startsWith(text) ? 0 : 1);
  return [...byKey]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b, 'es'))
    .slice(0, MAX_SUGGESTIONS)
    .map(([, name]) => name);
}

/** El texto de «Nombre propio…» en Campos (docs/diseno.md, Campos propios). */
@Component({
  selector: 'oht-name-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(keydown.escape)': 'cancelled.emit()' },
  template: `
    <form (submit)="submit($event)" novalidate>
      <div>
        <label [for]="inputId()">Nombre propio</label>
        <input
          #field
          type="text"
          autocomplete="off"
          enterkeyhint="done"
          [id]="inputId()"
          [maxLength]="max"
          [readOnly]="saving()"
          [value]="text()"
          [attr.aria-invalid]="!!error()"
          [attr.aria-describedby]="describedBy()"
          (input)="typed(field.value)"
        />
        @if (error(); as message) {
          <p class="error-campo" role="alert" [id]="inputId() + '-error'">{{ message }}</p>
        }
      </div>
      @if (suggestions().length) {
        <div class="sugerencias" role="group" aria-label="Nombres ya usados">
          @for (name of suggestions(); track name) {
            <button type="button" [disabled]="saving()" (click)="pick(name)">{{ name }}</button>
          }
        </div>
      }
      <div class="fila">
        <button
          type="button"
          class="boton secundario"
          [disabled]="saving()"
          (click)="cancelled.emit()"
        >
          Cancelar
        </button>
        <button type="submit" class="boton" [disabled]="saving()">Guardar</button>
      </div>
    </form>
  `,
  styles: `
    form {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 0.75rem;
    }
    /* El estilo global de los campos de texto es el de los códigos de acceso, en mayúsculas. */
    input {
      letter-spacing: normal;
      text-transform: none;
    }
    .error-campo {
      margin: 0.3125rem 0 0;
      color: var(--urgente);
      font-weight: 600;
    }
    .sugerencias {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    /* El renglón ya es relleno neutro: sobre él, las píldoras van en blanco. */
    .sugerencias button {
      max-width: 100%;
      min-height: 2.75rem;
      padding: 0.25rem 0.875rem;
      border: 0;
      border-radius: var(--radio-pildora);
      background: var(--blanco);
      font-size: var(--tipo-secundario);
      font-weight: 600;
      overflow-wrap: anywhere;
      cursor: pointer;
    }
    .sugerencias button:disabled {
      opacity: 0.6;
      cursor: default;
    }
    .fila {
      display: flex;
      gap: 0.5rem;
    }
    .fila .boton {
      flex: 1;
      width: auto;
      min-height: 2.75rem;
    }
  `,
})
export class NameEditor {
  readonly inputId = input.required<string>();
  /** El id del texto de la pregunta, para que el lector de pantalla diga de cuál es. */
  readonly questionId = input.required<string>();
  /** El nombre que tiene hoy. */
  readonly current = input.required<string | null>();
  /** Los nombres de todas las preguntas, de cualquier formulario. */
  readonly used = input.required<readonly string[]>();
  readonly saving = input(false);
  readonly saved = output<string>();
  readonly cancelled = output();

  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  protected readonly max = CUSTOM_NAME_MAX;
  protected readonly text = linkedSignal(() => this.current() ?? '');
  protected readonly error = signal<string | null>(null);
  /** Sin cambiar el nombre todavía, se ofrecen todos: lo escrito aún no dice qué se busca. */
  protected readonly suggestions = computed(() => {
    const current = this.current();
    const others = this.used().filter((n) => normalizeSearch(n) !== normalizeSearch(current ?? ''));
    return suggestNames(others, this.text() === current ? '' : this.text());
  });
  protected readonly describedBy = computed(() =>
    this.error() ? `${this.questionId()} ${this.inputId()}-error` : this.questionId(),
  );

  constructor() {
    afterNextRender(() => {
      const el = this.field().nativeElement;
      el.focus();
      el.select();
    });
  }

  protected typed(text: string): void {
    this.text.set(text);
    this.error.set(null);
  }

  protected pick(name: string): void {
    this.typed(name);
    // La píldora tocada desaparece: el foco regresa al texto, listo para guardar con Enter.
    this.field().nativeElement.focus();
  }

  protected submit(event: Event): void {
    event.preventDefault();
    if (this.saving()) return;
    const name = cleanCustomName(this.text());
    const field = fieldNamed(name);
    if (name === '') this.error.set('Escribe un nombre.');
    else if (field)
      this.error.set(
        `«${LEAD_FIELD_NAMES[field]}» es un campo de la app. Elígelo en la lista de arriba.`,
      );
    else if (!isCustomName(name)) this.error.set('Usa al menos una letra o un número.');
    else if (name === this.current()) this.cancelled.emit();
    else this.saved.emit(name);
  }
}
