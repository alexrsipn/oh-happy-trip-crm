import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/** Se muestran una sola vez, justo después de registrar la llave. */
@Component({
  selector: 'oht-recovery-codes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="tarjeta pila" aria-labelledby="codigos-titulo">
      <h2 id="codigos-titulo">Guarda tus códigos de recuperación</h2>
      <p>
        Si pierdes o cambias de teléfono, cada código te deja registrar la llave del nuevo una sola
        vez. Guárdalos en un lugar seguro: no se vuelven a mostrar.
      </p>
      <ol class="codigos">
        @for (code of codes(); track code) {
          <li>
            <code>{{ code }}</code>
          </li>
        }
      </ol>
      <button type="button" class="boton" (click)="done.emit()">Ya los guardé</button>
    </section>
  `,
  styles: `
    .codigos {
      margin: 0;
      padding-left: 1.75rem;
      font-size: 1.125rem;
      line-height: 2;
    }
    code {
      font-family: ui-monospace, 'SF Mono', Menlo, monospace;
      letter-spacing: 0.04em;
      user-select: all;
    }
  `,
})
export class RecoveryCodes {
  readonly codes = input.required<string[]>();
  readonly done = output();
}
