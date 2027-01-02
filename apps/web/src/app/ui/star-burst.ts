import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  output,
  viewChild,
} from '@angular/core';
import { clearCanvas, drawStars, newStar, type Star } from './stars';

const STARS = 70;

/** Festejo de una sola vez, sin interacción y encima de todo (DESIGN.md, Movimiento). */
@Component({
  selector: 'oht-star-burst',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<canvas #canvas aria-hidden="true"></canvas>`,
  styles: `
    canvas {
      position: fixed;
      inset: 0;
      z-index: 45;
      width: 100%;
      height: 100%;
      pointer-events: none;
    }
  `,
})
export class StarBurst {
  readonly done = output();
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const canvas = this.canvas().nativeElement;
      const context = canvas.getContext('2d');
      if (!context) {
        this.done.emit();
        return;
      }
      // Salen del encabezado del cliente, que junto a la lista no está al centro de la ventana.
      const host = canvas.closest('oht-lead-detail-page')?.getBoundingClientRect();
      const x = host ? host.left + host.width / 2 : canvas.clientWidth / 2;
      const stars: Star[] = Array.from({ length: STARS }, () => newStar(x, 150, 9));
      let frame = 0;
      const draw = () => {
        clearCanvas(canvas, context);
        drawStars(context, stars);
        if (stars.length) frame = requestAnimationFrame(draw);
        else this.done.emit();
      };
      frame = requestAnimationFrame(draw);
      destroyRef.onDestroy(() => {
        cancelAnimationFrame(frame);
      });
    });
  }
}
