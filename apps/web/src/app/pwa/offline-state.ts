import { ChangeDetectionStrategy, Component, output } from '@angular/core';

/**
 * «Sin conexión» en lugar de una lista vacía (docs/diseno.md, App instalada). Las respuestas de
 * /api/ no se guardan en el teléfono, así que sin red no hay clientes que mostrar.
 */
@Component({
  selector: 'oht-offline-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="sin-red" role="alert">
      <h2>Sin conexión</h2>
      <p>
        Revisa tu señal o el wifi. Los clientes no se guardan en el teléfono, así que hace falta red
        para verlos.
      </p>
      <button type="button" class="boton secundario" (click)="retry.emit()">Reintentar</button>
    </div>
  `,
  styles: `
    .sin-red {
      display: grid;
      gap: 0.75rem;
      justify-items: center;
      max-width: 22rem;
      margin: 0 auto;
      padding: 2rem 0.5rem;
      text-align: center;
    }
    h2 {
      margin: 0;
      font-size: var(--tipo-titulo);
    }
    p {
      margin: 0;
      color: var(--tinta-suave);
    }
    .boton {
      width: auto;
      padding-inline: 1.5rem;
    }
  `,
})
export class OfflineState {
  readonly retry = output();
}
