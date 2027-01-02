import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  type MessageTemplate,
  TEMPLATE_MAX_BODY,
  TEMPLATE_MAX_NAME,
  TEMPLATE_VARIABLES,
  type TemplateVariable,
  unknownVariables,
} from '@oht/shared';
import { SHEET_MODE_MESSAGE } from '../leads/lead-changes';
import { VARIABLE_NAMES } from '../leads/message';
import { isSheetModeError, WorkModeService } from '../mode/work-mode.service';
import { templateConflict, TemplatesService } from './templates.service';

/** Una plantilla: nombre, texto y botones para insertar los datos del cliente. */
@Component({
  selector: 'oht-template-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form (submit)="save($event)" novalidate>
      <div>
        <label [attr.for]="id('nombre')">Nombre de la plantilla</label>
        <input
          type="text"
          autocomplete="off"
          [id]="id('nombre')"
          [maxLength]="maxName"
          [readOnly]="!workMode.canEdit()"
          [value]="name()"
          (input)="typedName($event)"
        />
      </div>
      <div>
        <label [attr.for]="id('texto')">Mensaje</label>
        <textarea
          #textarea
          [id]="id('texto')"
          [maxLength]="maxBody"
          [readOnly]="!workMode.canEdit()"
          [value]="body()"
          [attr.aria-invalid]="problem() !== null"
          [attr.aria-describedby]="problem() ? id('error') : null"
          (input)="typedBody($event)"
        ></textarea>
        @if (problem(); as text) {
          <p class="error-campo" role="alert" [id]="id('error')">{{ text }}</p>
        }
      </div>
      @if (workMode.canEdit()) {
        <div class="datos" role="group" [attr.aria-label]="'Insertar un dato en ' + name()">
          <span>Insertar:</span>
          @for (v of variables; track v) {
            <button type="button" (click)="insert(v)">{{ names[v] }}</button>
          }
        </div>
      }
      @if (newer(); as n) {
        <div class="aviso">
          <p>
            Esta plantilla cambió en otro dispositivo. Lo que escribiste sigue arriba; si guardas,
            reemplaza esto:
          </p>
          <p class="otra">{{ n.body }}</p>
        </div>
      }
      @if (error(); as text) {
        <p class="aviso" role="alert">{{ text }}</p>
      }
      @if (workMode.canEdit()) {
        <button type="submit" class="boton" [disabled]="busy() || !dirty()">
          {{ busy() ? 'Guardando…' : error() ? 'Reintentar' : 'Guardar' }}
        </button>
      }
      <p class="solo-lector" role="status">{{ saved() ? 'Plantilla guardada' : '' }}</p>
      @if (saved()) {
        <p class="guardada" aria-hidden="true">Guardada</p>
      }
    </form>
  `,
  styles: `
    form {
      display: grid;
      gap: 0.75rem;
      padding: 1rem;
      border: 1.5px solid var(--linea);
      border-radius: 1.125rem;
    }
    /* El estilo global de los campos de texto es el de los códigos de acceso, en mayúsculas. */
    input {
      letter-spacing: normal;
      text-transform: none;
    }
    textarea {
      display: block;
      width: 100%;
      min-height: 11rem;
      padding: 0.5625rem 0.75rem;
      border: 1.5px solid var(--borde-campo);
      border-radius: var(--radio-campo);
      background: var(--blanco);
      color: var(--tinta);
      font: inherit;
      resize: vertical;
    }
    .datos {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
    }
    .datos span {
      font-size: var(--tipo-dato);
      color: var(--tinta-suave);
    }
    .datos button {
      min-height: 2.75rem;
      padding: 0 0.875rem;
      border: 0;
      border-radius: var(--radio-pildora);
      background: var(--relleno-neutro);
      font-size: var(--tipo-secundario);
      font-weight: 600;
      cursor: pointer;
    }
    .error-campo {
      margin: 0.3125rem 0 0;
      color: var(--urgente);
      font-weight: 600;
    }
    .aviso {
      margin: 0;
    }
    .aviso p {
      margin: 0;
    }
    .aviso .otra {
      margin-top: 0.5rem;
      font-weight: 400;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .guardada {
      margin: 0;
      text-align: center;
      font-weight: 600;
    }
  `,
})
export class TemplateEditor {
  private readonly service = inject(TemplatesService);
  protected readonly workMode = inject(WorkModeService);

  readonly template = input.required<MessageTemplate>();
  private readonly textarea = viewChild.required<ElementRef<HTMLTextAreaElement>>('textarea');

  protected readonly variables = TEMPLATE_VARIABLES;
  protected readonly names = VARIABLE_NAMES;
  protected readonly maxName = TEMPLATE_MAX_NAME;
  protected readonly maxBody = TEMPLATE_MAX_BODY;

  /** Lo escrito sin guardar; null si no se ha tocado. */
  private readonly draft = signal<{ name: string; body: string } | null>(null);
  /** La versión sobre la que se escribe. Si cambia en otro lado, lo escrito aquí no se pierde. */
  private readonly base = linkedSignal<MessageTemplate, MessageTemplate>({
    source: this.template,
    computation: (now, before) => (before && untracked(this.draft) ? before.value : now),
  });
  protected readonly name = computed(() => this.draft()?.name ?? this.base().name);
  protected readonly body = computed(() => this.draft()?.body ?? this.base().body);
  protected readonly newer = signal<MessageTemplate | null>(null);
  protected readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly problem = signal<string | null>(null);

  readonly dirty = computed(
    () => this.name().trim() !== this.base().name || this.body().trim() !== this.base().body,
  );

  protected id(part: string): string {
    return `plantilla-${this.template().id}-${part}`;
  }

  protected typedName(event: Event): void {
    if (event.target instanceof HTMLInputElement) this.write({ name: event.target.value });
  }

  protected typedBody(event: Event): void {
    if (event.target instanceof HTMLTextAreaElement) this.write({ body: event.target.value });
  }

  /** Pone el dato donde está el cursor, o en lugar de lo seleccionado. */
  protected insert(variable: TemplateVariable): void {
    const field = this.textarea().nativeElement;
    field.setRangeText(`{${variable}}`, field.selectionStart, field.selectionEnd, 'end');
    this.write({ body: field.value });
    field.focus();
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.dirty()) return;
    const name = this.name().trim();
    const body = this.body().trim();
    if (!name || !body) {
      this.problem.set('La plantilla necesita un nombre y un mensaje.');
      return;
    }
    const [unknown] = unknownVariables(body);
    if (unknown !== undefined) {
      this.problem.set(
        `«{${unknown}}» no es un dato del cliente y le llegaría así. Usa los botones de abajo.`,
      );
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const version = this.newer()?.version ?? this.base().version;
      const after = await this.service.save(this.template().id, { version, name, body });
      this.draft.set(null);
      this.base.set(after);
      this.newer.set(null);
      this.saved.set(true);
    } catch (error) {
      const now = templateConflict(error);
      if (now) this.newer.set(now);
      else if (isSheetModeError(error)) this.error.set(SHEET_MODE_MESSAGE);
      else this.error.set('No se guardó la plantilla. Revisa tu conexión.');
    } finally {
      this.busy.set(false);
    }
  }

  private write(change: { name?: string; body?: string }): void {
    this.draft.set({ name: this.name(), body: this.body(), ...change });
    this.saved.set(false);
    this.problem.set(null);
  }
}
