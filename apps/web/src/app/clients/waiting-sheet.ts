import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { NO_DATE_GROUP, type WaitingGroup } from '@oht/shared';
import { clientsLabel, groupLabel } from '../leads/format';
import { LeadChanges, SETTLE_MS, SHEET_MODE_MESSAGE } from '../leads/lead-changes';
import { WorkModeService } from '../mode/work-mode.service';
import { Sheet } from '../ui/sheet';

/** «Ya abrió» para grupos de En espera (docs/diseno.md, En espera): elegir y después confirmar. */
@Component({
  selector: 'oht-waiting-sheet',
  imports: [Sheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <oht-sheet #sheet heading="Ya abrió" (closed)="closed()">
      <form (submit)="next($event)">
        @if (confirming()) {
          <p class="pregunta">¿Pasar {{ clients() }} a Por cotizar?</p>
          <ul class="elegidos">
            @for (g of chosen(); track g.key) {
              <li>{{ label(g) }} ({{ g.count }})</li>
            }
          </ul>
          <p class="nota">Después escríbeles uno por uno, desde su detalle.</p>
        } @else {
          <p class="nota">Elige los grupos que ya tienen fechas a la venta.</p>
          <div class="grupos" role="group" aria-label="Grupos">
            @for (g of shown(); track g.key) {
              <label>
                <input type="checkbox" [checked]="picked().has(g.key)" (change)="toggle(g.key)" />
                <span>
                  {{ label(g) }}
                  @if (g.review) {
                    <small>Revisar: falta menos de un año</small>
                  }
                </span>
                <span class="cuantos">{{ g.count }}</span>
              </label>
            }
          </div>
        }
        @if (problem(); as message) {
          <p class="aviso" role="alert">{{ message }}</p>
        }
        @if (workMode.canEdit()) {
          <button type="submit" class="boton" [disabled]="!total() || changes.busy()">
            @if (changes.busy()) {
              Pasando…
            } @else if (!confirming()) {
              {{ total() ? 'Pasar ' + clients() + ' a Por cotizar' : 'Elige un grupo' }}
            } @else {
              {{ failed() ? 'Reintentar' : 'Sí, pasarlos' }}
            }
          </button>
        }
        <button type="button" class="boton secundario" [disabled]="changes.busy()" (click)="back()">
          {{ confirming() ? 'Volver' : 'Cancelar' }}
        </button>
      </form>
    </oht-sheet>
  `,
  styles: `
    form {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 0.75rem;
    }
    p {
      margin: 0;
    }
    .pregunta {
      font-weight: 700;
    }
    .nota {
      color: var(--tinta-suave);
    }
    .elegidos {
      margin: 0;
      padding-left: 1.25rem;
      overflow-wrap: anywhere;
    }
    label {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      min-height: 3.25rem;
      margin: 0;
      padding: 0.375rem 0;
      border-bottom: 1px solid var(--linea);
      font-size: var(--tipo-cuerpo);
      cursor: pointer;
    }
    label > span:not(.cuantos) {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    small {
      display: block;
      font-size: var(--tipo-dato);
      font-weight: 400;
    }
    input {
      flex: none;
      width: 1.5rem;
      height: 1.5rem;
      margin: 0;
      accent-color: var(--azul);
    }
  `,
})
export class WaitingSheet {
  protected readonly changes = inject(LeadChanges);
  protected readonly workMode = inject(WorkModeService);

  readonly groups = input.required<readonly WaitingGroup[]>();

  private readonly sheet = viewChild.required<Sheet>('sheet');
  /**
   * Como estaban al abrir: si la lista se actualiza mientras Andy confirma, el número que ve no
   * cambia solo; el servidor avisa si ya no es ese.
   */
  protected readonly shown = signal<readonly WaitingGroup[]>([]);
  protected readonly picked = signal<ReadonlySet<string>>(new Set());
  protected readonly chosen = computed(() => this.shown().filter((g) => this.picked().has(g.key)));
  protected readonly total = computed(() => this.chosen().reduce((sum, g) => sum + g.count, 0));
  protected readonly clients = computed(() => clientsLabel(this.total()));
  protected readonly confirming = signal(false);
  private confirmingSince = 0;
  protected readonly failed = signal(false);
  private readonly message = signal<string | null>(null);
  protected readonly problem = computed(() =>
    this.workMode.canEdit() ? this.message() : SHEET_MODE_MESSAGE,
  );
  protected readonly label = groupLabel;

  open(): void {
    this.show(this.groups());
    this.picked.set(new Set());
    this.confirming.set(false);
    this.say(null);
    this.sheet().open();
  }

  protected toggle(key: string): void {
    this.picked.update((keys) => {
      const next = new Set(keys);
      if (!next.delete(key)) next.add(key);
      return next;
    });
    this.say(null);
  }

  protected back(): void {
    if (!this.confirming()) {
      this.sheet().close();
      return;
    }
    this.confirming.set(false);
    this.say(null);
  }

  protected async next(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.total() || this.changes.busy()) return;
    if (!this.confirming()) {
      this.confirming.set(true);
      this.confirmingSince = performance.now();
      this.say(null);
      return;
    }
    // El segundo de dos toques seguidos no confirma lo que nadie alcanzó a leer.
    if (performance.now() < this.confirmingSince + SETTLE_MS) return;
    this.say(null);
    const outcome = await this.changes.openGroups(
      this.chosen().map((g) => g.key),
      this.total(),
    );
    switch (outcome.kind) {
      case 'applied':
        this.sheet().close();
        return;
      case 'changed':
        this.show(outcome.groups);
        this.confirming.set(false);
        this.say('Los grupos cambiaron y no se pasó a nadie. Revisa cuántos son ahora.');
        return;
      case 'failed':
        this.say('No sabemos si se guardó. Reintenta: nadie cambia dos veces.', true);
        return;
      case 'rejected':
        this.say('No se pudo hacer ese cambio. Cierra y vuelve a intentar.');
        return;
      case 'sheet_mode':
      case 'ignored':
    }
  }

  /** Quedó la duda de si se guardó: la lista dice cómo está. */
  protected closed(): void {
    if (this.failed()) this.changes.groupsChanged.next();
  }

  /** Sin fecha mezcla destinos: esos clientes se cambian uno por uno. */
  private show(groups: readonly WaitingGroup[]): void {
    this.shown.set(groups.filter((g) => g.key !== NO_DATE_GROUP));
  }

  private say(message: string | null, failed = false): void {
    this.message.set(message);
    this.failed.set(failed);
  }
}
