import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { LEAD_MAX_NOTES, type LeadDetail } from '@oht/shared';
import { LeadChanges, SHEET_MODE_MESSAGE } from '../leads/lead-changes';
import { type NoteDraft, NoteDrafts } from '../leads/note-drafts';
import { WorkModeService } from '../mode/work-mode.service';

/**
 * Notas del cliente (docs/diseno.md, Edición). Lo escrito sin guardar se queda en el dispositivo:
 * sigue ahí al volver, sin red o si iOS cerró la app. En modo hoja es de solo lectura.
 */
@Component({
  selector: 'oht-notes-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 id="titulo-notas">Notas</h2>
    @if (workMode.canEdit() || draft()) {
      <form (submit)="save($event)">
        <textarea
          aria-labelledby="titulo-notas"
          placeholder="Solo las ven Andy y Alex"
          [maxLength]="maxLength"
          [readOnly]="!workMode.canEdit()"
          [value]="text()"
          (input)="typed($event)"
        ></textarea>
        @if (clash()) {
          <div class="aviso">
            <p>
              La nota cambió mientras escribías. Lo tuyo sigue arriba; si guardas, reemplaza esto:
            </p>
            <p class="otra">{{ lead().notes || 'Sin notas.' }}</p>
          </div>
        }
        @if (problem(); as message) {
          <p class="aviso" role="alert">{{ message }}</p>
        }
        @if (dirty()) {
          <div class="fila">
            <span class="tenue" role="status">Nota sin guardar</span>
            <button
              type="button"
              class="boton secundario"
              [disabled]="saving()"
              (click)="discard()"
            >
              Descartar
            </button>
            @if (workMode.canEdit()) {
              <button type="submit" class="boton" [disabled]="saving() || changes.busy()">
                {{ saving() ? 'Guardando…' : failed() ? 'Reintentar' : 'Guardar nota' }}
              </button>
            }
          </div>
        }
      </form>
    } @else if (lead().notes.trim()) {
      <p class="notas">{{ lead().notes }}</p>
    } @else {
      <p class="tenue">Sin notas.</p>
    }
  `,
  styles: `
    h2 {
      margin: 1.5rem 0 0.5rem;
    }
    form {
      display: grid;
      gap: 0.75rem;
    }
    /* Crece con el texto, hasta la mitad de la pantalla. */
    textarea {
      display: block;
      width: 100%;
      min-height: 6rem;
      max-height: 50vh;
      padding: 0.5625rem 0.75rem;
      border: 1.5px solid var(--borde-campo);
      border-radius: var(--radio-campo);
      background: var(--blanco);
      color: var(--tinta);
      font: inherit;
      resize: vertical;
      field-sizing: content;
    }
    textarea::placeholder {
      color: var(--tinta-suave);
      opacity: 1;
    }
    .fila {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
    }
    .fila .tenue {
      flex: 1 1 100%;
      font-size: var(--tipo-dato);
    }
    .fila .boton {
      flex: 1;
      width: auto;
      min-height: 2.75rem;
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
    }
    .notas,
    .otra {
      margin: 0;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    p.tenue {
      margin: 0.75rem 0 0;
    }
  `,
})
export class NotesEditor {
  protected readonly changes = inject(LeadChanges);
  protected readonly workMode = inject(WorkModeService);
  private readonly drafts = inject(NoteDrafts);

  readonly lead = input.required<LeadDetail>();

  protected readonly maxLength = LEAD_MAX_NOTES;
  /** Lo escrito sin guardar; null si no se ha tocado. */
  protected readonly draft = signal<NoteDraft | null>(null);
  protected readonly saving = signal(false);
  private readonly error = signal<string | null>(null);
  protected readonly failed = computed(() => this.error() !== null);
  protected readonly text = computed(() => this.draft()?.text ?? this.lead().notes);
  protected readonly dirty = computed(() => {
    const d = this.draft();
    return d !== null && d.text.trim() !== this.lead().notes.trim();
  });
  /** Alguien más la cambió desde que se empezó a escribir. */
  protected readonly clash = computed(
    () => !this.saving() && this.dirty() && this.draft()?.base !== this.lead().notes,
  );
  /** Si el modo cambió a media nota, se queda a la vista para copiarla (docs/diseno.md). */
  protected readonly problem = computed(() =>
    this.workMode.canEdit() || !this.dirty() ? this.error() : SHEET_MODE_MESSAGE,
  );

  private readonly id = computed(() => this.lead().id);
  private readonly saved = computed(() => this.lead().notes);

  constructor() {
    effect(() => {
      const id = this.id();
      const notes = this.saved();
      untracked(() => {
        const draft = this.drafts.get(id);
        // Ya quedó guardada: la respuesta se perdió, pero el cambio sí llegó.
        if (draft?.text.trim() === notes.trim()) {
          this.drafts.remove(id);
          this.draft.set(null);
        } else {
          this.draft.set(draft);
        }
        this.error.set(null);
      });
    });
  }

  protected typed(event: Event): void {
    if (!(event.target instanceof HTMLTextAreaElement)) return;
    this.error.set(null);
    const notes = this.lead().notes;
    this.keep({ text: event.target.value, base: this.draft()?.base ?? notes });
  }

  protected discard(): void {
    if (!confirm('¿Descartar lo que escribiste y no guardaste?')) return;
    this.keep(null);
    this.error.set(null);
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const draft = this.draft();
    const lead = this.lead();
    if (!draft || this.saving() || !this.dirty()) return;
    const text = draft.text.trim();
    // Con las dos notas a la vista, guardar es decidir reemplazar la que está.
    const base = this.clash() ? lead.notes : draft.base;
    this.saving.set(true);
    this.error.set(null);
    const outcome = await this.changes.edit(
      lead,
      { notes: base },
      { notes: text },
      'Nota guardada',
    );
    this.saving.set(false);
    // Junto a la lista se pudo pasar a otro cliente mientras se guardaba.
    const here = lead.id === this.id();
    switch (outcome.kind) {
      case 'applied': {
        const now = this.drafts.get(lead.id);
        // Lo que se escribió mientras se guardaba sigue sin guardar.
        const more = now && now.text.trim() !== text ? { text: now.text, base: text } : null;
        if (here) this.keep(more);
        else if (more) this.drafts.set(lead.id, more);
        else this.drafts.remove(lead.id);
        return;
      }
      case 'failed':
        if (here) this.error.set('No se guardó la nota. Sigue en este dispositivo.');
        return;
      case 'rejected':
        if (here) this.error.set('No se pudo guardar la nota. Cópiala antes de salir.');
        return;
      default:
      // Un conflicto se ve con las dos notas; el modo hoja, con su aviso.
    }
  }

  private keep(draft: NoteDraft | null): void {
    this.draft.set(draft);
    const notes = this.lead().notes;
    if (draft && draft.text !== notes) this.drafts.set(this.id(), draft);
    else this.drafts.remove(this.id());
  }
}
