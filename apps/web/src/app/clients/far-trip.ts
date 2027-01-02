import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
} from '@angular/core';
import type { LeadDetail } from '@oht/shared';
import { LeadChanges, SHEET_MODE_MESSAGE } from '../leads/lead-changes';
import { ToastService } from '../ui/toast.service';

/** Sugerencia de pasar a En espera (docs/diseno.md, En espera). La app nunca lo cambia sola. */
@Component({
  selector: 'oht-far-trip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="sugerencia">
      <p>Viaja en más de un año. ¿Pasar a En espera?</p>
      <button
        type="button"
        class="boton secundario"
        [attr.aria-disabled]="changes.busy()"
        (click)="wait()"
      >
        {{ failed() ? 'Reintentar' : 'Pasar a En espera' }}
      </button>
      @if (failed()) {
        <p role="alert">No se guardó el cambio. Revisa tu conexión.</p>
      }
    </div>
  `,
  styles: `
    /* DESIGN.md, Cards: caja informativa. */
    .sugerencia {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem 0.75rem;
      padding: 0.875rem 1rem;
      border-radius: 0.875rem;
      background: var(--cielo);
    }
    p {
      flex: 1 1 10rem;
      margin: 0;
    }
    .boton {
      width: auto;
      min-height: 2.75rem;
    }
  `,
})
export class FarTrip {
  protected readonly changes = inject(LeadChanges);
  private readonly toast = inject(ToastService);

  readonly lead = input.required<LeadDetail>();
  private readonly id = computed(() => this.lead().id);
  protected readonly failed = linkedSignal({ source: this.id, computation: () => false });

  protected async wait(): Promise<void> {
    const lead = this.lead();
    if (!this.changes.ready()) return;
    this.failed.set(false);
    const outcome = await this.changes.apply(lead, 'wait');
    switch (outcome.kind) {
      case 'failed':
        if (lead.id === this.id()) this.failed.set(true);
        return;
      case 'conflict':
        this.toast.show({ message: outcome.message });
        return;
      case 'sheet_mode':
        this.toast.show({ message: SHEET_MODE_MESSAGE });
        return;
      case 'rejected':
        this.toast.show({ message: 'No se pudo hacer ese cambio.' });
        return;
      case 'applied':
      case 'ignored':
    }
  }
}
