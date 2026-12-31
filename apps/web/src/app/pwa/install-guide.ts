import { ChangeDetectionStrategy, Component, output } from '@angular/core';

/**
 * Guía corta para instalar desde Safari (docs/diseno.md, App instalada). Va dentro de la hoja
 * de la cuenta y solo se ofrece con la app abierta en el navegador.
 */
@Component({
  selector: 'oht-install-guide',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 id="cuenta-titulo">Instalar en el iPhone</h2>
    <ol>
      <li>En Safari, toca <strong>Compartir</strong>: el cuadro con la flecha hacia arriba.</li>
      <li>
        Elige <strong>Agregar a pantalla de inicio</strong> y después <strong>Agregar</strong>.
      </li>
      <li>Abre Oh Happy Trip desde su ícono y entra con la misma llave.</li>
    </ol>
    <p class="nota">
      La app instalada guarda su sesión aparte de Safari, así que te pedirá entrar una vez más.
    </p>
    <button type="button" class="boton secundario" (click)="done.emit()">Listo</button>
  `,
  styles: `
    :host {
      display: grid;
      gap: 0.75rem;
    }
    h2 {
      margin: 0;
      font-size: var(--tipo-titulo-hoja);
    }
    ol {
      margin: 0;
      padding-left: 1.5rem;
      display: grid;
      gap: 0.625rem;
      line-height: 1.45;
    }
    strong {
      font-weight: 700;
    }
    .nota {
      margin: 0;
      padding: 0.875rem 1rem;
      border-radius: 0.875rem;
      background: var(--cielo);
      line-height: 1.45;
    }
  `,
})
export class InstallGuide {
  readonly done = output();
}
