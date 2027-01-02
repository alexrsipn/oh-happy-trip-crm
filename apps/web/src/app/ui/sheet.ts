import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  input,
  output,
  viewChild,
} from '@angular/core';

let nextId = 0;

/**
 * Hoja (DESIGN.md, Sheets, Menu y Toast): sube desde abajo; desde 700 px es una ventana centrada de
 * 480 px. Es un <dialog>: atrapa el foco, Escape la cierra y el foco regresa a donde estaba.
 */
@Component({
  selector: 'oht-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog [attr.aria-labelledby]="titleId" (close)="closed.emit()">
      <div class="hoja">
        <h2 [id]="titleId">{{ heading() }}</h2>
        <ng-content />
      </div>
    </dialog>
  `,
  styles: `
    dialog {
      width: 100%;
      max-width: 28rem;
      margin: auto auto 0;
      padding: 0;
      border: 0;
      border-radius: 1.25rem 1.25rem 0 0;
      color: var(--tinta);
    }
    dialog[open] {
      animation: subir 0.22s ease-out;
    }
    @media (min-width: 700px) {
      dialog {
        max-width: 480px;
        margin: auto;
        border-radius: 1.25rem;
      }
    }
    dialog::backdrop {
      background: var(--velo);
    }
    .hoja {
      display: grid;
      gap: 0.75rem;
      padding: 1.125rem 1.125rem calc(1.375rem + env(safe-area-inset-bottom));
    }
    h2 {
      margin: 0;
      font-size: var(--tipo-titulo-hoja);
      overflow-wrap: anywhere;
    }
    @keyframes subir {
      from {
        transform: translateY(70px);
        opacity: 0.1;
      }
    }
  `,
})
export class Sheet {
  readonly heading = input.required<string>();
  /** Se pregunta antes de cerrar con Cancelar, Escape o el velo; `close()` cierra sin preguntar. */
  readonly canClose = input<() => boolean>(() => true);
  readonly closed = output();
  protected readonly titleId = `hoja-${String(nextId++)}`;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    afterNextRender(() => {
      const dialog = this.dialog().nativeElement;
      // Tocar el velo la cierra.
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) this.dismiss();
      });
      // Escape solo cierra la hoja: el detalle y la lista también lo escuchan.
      dialog.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        event.preventDefault();
        this.dismiss();
      });
      // El gesto de volver de Android y otras formas de cancelar no pasan por el teclado.
      dialog.addEventListener('cancel', (event) => {
        if (event.target !== dialog) return;
        event.preventDefault();
        this.dismiss();
      });
    });
  }

  open(): void {
    this.dialog().nativeElement.showModal();
  }

  dismiss(): void {
    if (this.canClose()()) this.close();
  }

  close(): void {
    const dialog = this.dialog().nativeElement;
    if (dialog.open) dialog.close();
  }
}
