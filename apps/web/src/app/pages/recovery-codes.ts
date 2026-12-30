import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';

/** Cuánto se queda a la vista «Copiados». */
const COPIED_MS = 2500;

/**
 * Se muestran una sola vez, justo después de registrar la llave. En el iPhone, seleccionar
 * cuatro códigos a mano es fácil de hacer mal: se copian o se comparten todos juntos (a Notas o
 * a un gestor de contraseñas), uno por renglón.
 */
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
      <div class="guardar">
        <button type="button" class="boton" (click)="copy()">
          {{ copied() ? 'Copiados' : 'Copiar todos' }}
        </button>
        @if (canShare) {
          <button type="button" class="boton secundario" (click)="share()">Compartir</button>
        }
      </div>
      <p class="estado" role="status">{{ message() }}</p>
      <button type="button" class="boton secundario" (click)="finish()">
        {{ confirming() ? 'Sí, ya los guardé' : 'Ya los guardé' }}
      </button>
    </section>
  `,
  styles: `
    :host {
      display: block;
    }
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
    .guardar {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr));
      gap: 0.625rem;
    }
    .estado {
      color: var(--tinta-suave);
    }
    .estado:empty {
      display: none;
    }
  `,
})
export class RecoveryCodes {
  readonly codes = input.required<string[]>();
  readonly done = output();

  protected readonly canShare = typeof navigator.share === 'function';
  protected readonly copied = signal(false);
  protected readonly message = signal('');
  /** Ya se copiaron o se compartieron: «Ya los guardé» cierra sin preguntar. */
  private readonly saved = signal(false);
  /** Sin copiar ni compartir, el primer toque pregunta; el segundo cierra. */
  protected readonly confirming = signal(false);
  private copiedTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      if (this.copiedTimer) clearTimeout(this.copiedTimer);
    });
  }

  /** Los códigos no se vuelven a mostrar: sin haberlos copiado ni compartido, se pregunta antes. */
  protected finish(): void {
    if (this.saved() || this.confirming()) {
      this.done.emit();
      return;
    }
    this.confirming.set(true);
    this.message.set('¿Ya los guardaste? Al continuar no se vuelven a mostrar.');
  }

  private text(): string {
    return this.codes().join('\n');
  }

  protected async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.text());
      this.saved.set(true);
      this.confirming.set(false);
      this.message.set('Copiados. Pégalos en un lugar seguro.');
      this.copied.set(true);
      if (this.copiedTimer) clearTimeout(this.copiedTimer);
      this.copiedTimer = setTimeout(() => {
        this.copied.set(false);
      }, COPIED_MS);
    } catch {
      this.message.set('No se pudieron copiar. Mantén presionado cada código para copiarlo.');
    }
  }

  protected async share(): Promise<void> {
    try {
      await navigator.share({
        title: 'Códigos de recuperación de Oh Happy Trip',
        text: this.text(),
      });
      this.saved.set(true);
      this.confirming.set(false);
      this.message.set('');
    } catch {
      // Cerrar la hoja de compartir también llega aquí: no es un error que avisar.
    }
  }
}
