import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { leadStatusName, type LeadListItem } from '@oht/shared';
import {
  ageLabel,
  businessDate,
  displayName,
  initials,
  partyLabel,
  tripDates,
} from '../leads/format';

/**
 * Un renglón de Clientes: iniciales, nombre, antigüedad, destino y resumen. El color del
 * estado pinta el renglón completo y el nombre del estado siempre va escrito.
 */
@Component({
  selector: 'oht-lead-row',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a
      class="renglon st-{{ lead().status }}"
      [routerLink]="lead().id"
      queryParamsHandling="preserve"
    >
      <span class="avatar">{{ letters() }}</span>
      <span class="texto">
        <span class="linea">
          <span class="nombre">{{ name() }}</span>
          <span class="edad">{{ age() }}</span>
        </span>
        <span class="destino">{{ lead().destination ?? 'Destino por definir' }}</span>
        <span class="resumen"
          ><strong>{{ statusName() }}.</strong> {{ summary() }}</span
        >
      </span>
    </a>
  `,
  styles: `
    .renglon {
      display: flex;
      gap: 0.75rem;
      align-items: center;
      min-height: 4.5rem;
      padding: 0.75rem 0.875rem;
      background: var(--st-fondo);
      color: var(--tinta);
      text-decoration: none;
      transition: transform 0.12s;
    }
    .renglon:active {
      transform: scale(0.985);
    }
    .texto {
      flex: 1;
      min-width: 0;
      display: grid;
    }
    .linea {
      display: flex;
      justify-content: space-between;
      gap: 0.5rem;
      align-items: baseline;
    }
    .nombre {
      font-weight: 700;
      font-size: 1.03rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .edad {
      flex: none;
      font-size: 0.85rem;
      font-weight: 600;
    }
    .destino,
    .resumen {
      font-size: 0.9rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .resumen strong {
      font-weight: 700;
    }
  `,
})
export class LeadRow {
  readonly lead = input.required<LeadListItem>();
  /** Para calcular la antigüedad; lo pasa la lista para que todos los renglones coincidan. */
  readonly now = input.required<Date>();

  protected readonly name = computed(() => displayName(this.lead().name));
  protected readonly letters = computed(() => initials(this.lead().name));
  protected readonly statusName = computed(() => leadStatusName(this.lead().status));
  protected readonly age = computed(() => ageLabel(this.lead().createdAt, this.now()));
  protected readonly summary = computed(() => {
    const l = this.lead();
    const year = Number(businessDate(this.now()).slice(0, 4));
    return `${tripDates(l.startDate, l.endDate, year)}, ${partyLabel(l.partySize)}`;
  });
}
