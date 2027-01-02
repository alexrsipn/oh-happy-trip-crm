import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { addDays, businessDate, type LeadDetail } from '@oht/shared';
import { dueLabel, shortDate } from '../leads/format';
import { LeadChanges, SHEET_MODE_MESSAGE } from '../leads/lead-changes';

const QUICK = [
  { label: 'Mañana', days: 1 },
  { label: 'En 3 días', days: 3 },
  { label: 'En una semana', days: 7 },
] as const;

/** Próximo contacto (docs/diseno.md, Volver a escribir). Solo en modo app. */
@Component({
  selector: 'oht-next-contact',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 id="titulo-contacto">Próximo contacto</h2>
    <p class="fecha">{{ current() }}</p>
    <div class="opciones" role="group" aria-labelledby="titulo-contacto">
      @for (q of quick; track q.days) {
        <button type="button" [disabled]="changes.busy()" (click)="inDays(q.days)">
          {{ q.label }}
        </button>
      }
      <button type="button" [attr.aria-expanded]="picking()" (click)="togglePicker()">
        Otra fecha
      </button>
      @if (lead().nextContactOn) {
        <button type="button" [disabled]="changes.busy()" (click)="set(null)">Quitar</button>
      }
    </div>
    @if (picking()) {
      <form (submit)="savePicked($event)" novalidate>
        <div>
          <label for="otra-fecha">Volver a escribirle el</label>
          <input
            id="otra-fecha"
            type="date"
            [min]="today()"
            [value]="picked()"
            [attr.aria-invalid]="invalid()"
            [attr.aria-describedby]="invalid() ? 'otra-fecha-error' : null"
            (input)="typed($event)"
          />
          @if (invalid()) {
            <p class="error-campo" role="alert" id="otra-fecha-error">
              Elige una fecha de hoy en adelante.
            </p>
          }
        </div>
        <button type="submit" class="boton" [disabled]="changes.busy()">Guardar fecha</button>
      </form>
    }
    @if (problem(); as p) {
      <div class="aviso en-linea" role="alert">
        <p>{{ p.text }}</p>
        @if (p.retry) {
          <button type="button" class="boton secundario" (click)="set(p.day)">Reintentar</button>
        }
      </div>
    }
  `,
  styles: `
    h2 {
      margin: 1.5rem 0 0.25rem;
    }
    .fecha {
      margin: 0 0 0.625rem;
      font-weight: 600;
    }
    .opciones {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    /* Las mismas píldoras de los datos en el editor de plantillas (DESIGN.md, Inputs). */
    .opciones button {
      min-height: 2.75rem;
      padding: 0 0.875rem;
      border: 0;
      border-radius: var(--radio-pildora);
      background: var(--relleno-neutro);
      font-size: var(--tipo-secundario);
      font-weight: 600;
      cursor: pointer;
    }
    .opciones button:disabled {
      opacity: 0.6;
      cursor: default;
    }
    form {
      display: grid;
      gap: 0.75rem;
      margin-top: 0.75rem;
    }
    .error-campo {
      margin: 0.3125rem 0 0;
      color: var(--urgente);
      font-weight: 600;
    }
    .aviso {
      margin: 0.75rem 0 0;
    }
  `,
})
export class NextContact {
  protected readonly changes = inject(LeadChanges);

  readonly lead = input.required<LeadDetail>();
  protected readonly quick = QUICK;

  private readonly id = computed(() => this.lead().id);
  /** Junto a la lista se pasa de un cliente a otro sin destruir la pantalla. */
  protected readonly picking = linkedSignal({ source: this.id, computation: () => false });
  protected readonly problem = linkedSignal<
    string,
    { text: string; day: string | null; retry: boolean } | null
  >({ source: this.id, computation: () => null });
  protected readonly today = signal('');
  protected readonly picked = signal('');
  protected readonly invalid = signal(false);

  protected readonly current = computed(() => {
    const day = this.lead().nextContactOn;
    if (!day) return 'Sin fecha';
    const now = new Date();
    return `${shortDate(day, Number(businessDate(now).slice(0, 4)))} (${dueLabel(day, now)})`;
  });

  /** El día se cuenta al tocar: la pantalla pudo quedarse abierta desde ayer. */
  protected inDays(days: number): void {
    void this.set(addDays(businessDate(new Date()), days));
  }

  protected togglePicker(): void {
    const today = businessDate(new Date());
    const next = this.lead().nextContactOn;
    this.today.set(today);
    this.picked.set(next && next >= today ? next : today);
    this.invalid.set(false);
    this.picking.update((open) => !open);
  }

  protected typed(event: Event): void {
    if (event.target instanceof HTMLInputElement) this.picked.set(event.target.value);
    this.invalid.set(false);
  }

  protected savePicked(event: Event): void {
    event.preventDefault();
    // Como texto: YYYY-MM-DD se ordena igual que la fecha. Vacía queda antes que hoy.
    if (this.picked() < businessDate(new Date())) {
      this.invalid.set(true);
      return;
    }
    void this.set(this.picked());
  }

  protected async set(day: string | null): Promise<void> {
    const lead = this.lead();
    this.problem.set(null);
    const year = Number(businessDate(new Date()).slice(0, 4));
    const outcome = await this.changes.edit(
      lead,
      { next_contact: lead.nextContactOn },
      { next_contact: day },
      day ? `Próximo contacto: ${shortDate(day, year)}` : 'Sin próximo contacto',
    );
    if (lead.id !== this.id()) return;
    const say = (text: string, retry = false) => {
      this.problem.set({ text, day, retry });
    };
    switch (outcome.kind) {
      case 'applied':
        this.picking.set(false);
        return;
      case 'conflict':
        say('Alguien más cambió el próximo contacto. Así quedó.');
        return;
      case 'sheet_mode':
        say(SHEET_MODE_MESSAGE);
        return;
      case 'rejected':
        say('No se pudo guardar esa fecha.');
        return;
      case 'failed':
        say('No se guardó la fecha. Revisa tu conexión.', true);
        return;
      case 'ignored':
    }
  }
}
