import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import { TRACE, TRACE_HEIGHT, TRACE_WIDTH } from './loading-trace';

/** docs/diseno.md, Carga: una estela de estrellas escribe «Oh Happy Trip» en 1.9 s. */
const WRITE_MS = 1900;
const STAR_COLORS = ['#1b6594', '#ffd43b', '#7b63d6', '#4fb3e8', '#ff9f5a'];
/** Puntos intermedios por segmento al suavizar el trazo. */
const SMOOTH_STEPS = 6;
/** Separación entre trazos, en unidades del trazo: la pluma «se levanta». */
const PEN_LIFT = 14;

type Point = [x: number, y: number, distance: number];

/** Trazos suavizados (Catmull-Rom) con la distancia acumulada en cada punto. */
function buildPath(): { strokes: Point[][]; length: number } {
  let length = 0;
  const strokes: Point[][] = [];
  for (const flat of TRACE) {
    const p: [number, number][] = [];
    for (let i = 0; i + 1 < flat.length; i += 2) p.push([flat[i] ?? 0, flat[i + 1] ?? 0]);
    const smooth: [number, number][] = [];
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i - 1] ?? p[i];
      const b = p[i];
      const c = p[i + 1];
      const d = p[i + 2] ?? c;
      if (!a || !b || !c || !d) continue;
      for (let k = 0; k < SMOOTH_STEPS; k++) {
        const t = k / SMOOTH_STEPS;
        const g = (n: 0 | 1) =>
          0.5 *
          (2 * b[n] +
            (c[n] - a[n]) * t +
            (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t +
            (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t);
        smooth.push([g(0), g(1)]);
      }
    }
    const last = p.at(-1);
    if (last) smooth.push(last);
    const stroke: Point[] = [];
    smooth.forEach((v, i) => {
      const prev = smooth[i - 1];
      if (prev) length += Math.hypot(v[0] - prev[0], v[1] - prev[1]);
      stroke.push([v[0], v[1], length]);
    });
    length += PEN_LIFT;
    strokes.push(stroke);
  }
  return { strokes, length };
}

const PATH = buildPath();

interface Star {
  x: number;
  y: number;
  dx: number;
  dy: number;
  t: number;
  speed: number;
  size: number;
  color: string;
}

@Component({
  selector: 'oht-loading-stars',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'status', class: 'carga' },
  template: `
    <canvas #canvas aria-hidden="true"></canvas>
    <p>Preparando tus viajes</p>
  `,
  styles: `
    :host {
      position: fixed;
      inset: 0;
      z-index: 50;
      display: grid;
      place-items: center;
      background: #fff;
    }
    canvas {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
    }
    p {
      position: relative;
      margin-top: 9rem;
      font-weight: 600;
      font-size: var(--tipo-destacado);
    }
  `,
})
export class LoadingStars {
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const stop = this.run(this.canvas().nativeElement);
      destroyRef.onDestroy(stop);
    });
  }

  /** Dibuja hasta que el componente se quita. Devuelve cómo detenerlo. */
  private run(canvas: HTMLCanvasElement): () => void {
    const context = canvas.getContext('2d');
    if (!context) return () => undefined;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const stars: Star[] = [];
    const start = performance.now();
    let frame = 0;

    const star = (x: number, y: number, power: number) => {
      stars.push({
        x,
        y,
        t: 0,
        speed: 1 + Math.random(),
        size: 3 + Math.random() * 6,
        color: STAR_COLORS[Math.floor(Math.random() * STAR_COLORS.length)] ?? '#1b6594',
        dx: (Math.random() - 0.5) * power,
        dy: (Math.random() - 0.6) * power,
      });
    };

    const draw = (now: number) => {
      const ratio = devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * ratio)) {
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, w, h);

      const u = Math.min(1, (now - start) / WRITE_MS);
      const k = still ? 1 : u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u);
      const scale = Math.min((w - 44) / TRACE_WIDTH, 0.62);
      const ox = (w - TRACE_WIDTH * scale) / 2;
      const oy = h / 2 - (TRACE_HEIGHT * scale) / 2 - 24;
      const limit = PATH.length * k;

      const gradient = context.createLinearGradient(ox, 0, ox + TRACE_WIDTH * scale, 0);
      gradient.addColorStop(0, '#1b6594');
      gradient.addColorStop(0.55, '#7b63d6');
      gradient.addColorStop(1, '#e07b2a');
      context.strokeStyle = gradient;
      context.lineWidth = 3.6;
      context.lineCap = 'round';
      context.lineJoin = 'round';
      context.beginPath();
      let tip: [number, number] | null = null;
      for (const stroke of PATH.strokes) {
        if ((stroke[0]?.[2] ?? Infinity) > limit) break;
        stroke.forEach(([x, y, d], i) => {
          if (d > limit) return;
          const X = ox + x * scale;
          const Y = oy + y * scale;
          if (i === 0) context.moveTo(X, Y);
          else context.lineTo(X, Y);
          tip = [X, Y];
        });
      }
      context.stroke();
      if (still) return;

      // Estela en la punta mientras escribe; después, destellos sueltos alrededor del nombre.
      const t = tip as [number, number] | null;
      if (k < 1 && t) for (let i = 0; i < 3; i++) star(t[0], t[1], 1.6);
      else if (Math.random() < 0.35) {
        star(30 + Math.random() * (w - 60), h / 2 - 24 + (Math.random() - 0.5) * 70, 0.8);
      }

      for (let i = stars.length - 1; i >= 0; i--) {
        const s = stars[i];
        if (!s) continue;
        s.t += 0.018 * s.speed;
        if (s.t >= 1) {
          stars.splice(i, 1);
          continue;
        }
        s.x += s.dx;
        s.y += s.dy;
        s.dy += 0.035;
        const size = s.size * (1 - s.t) * (0.75 + 0.25 * Math.sin(s.t * 30));
        context.globalAlpha = 1 - s.t;
        context.fillStyle = s.color;
        context.beginPath();
        for (let p = 0; p < 8; p++) {
          const angle = (p * Math.PI) / 4;
          const r = p % 2 ? size * 0.32 : size;
          context.lineTo(s.x + Math.cos(angle) * r, s.y + Math.sin(angle) * r);
        }
        context.fill();
      }
      context.globalAlpha = 1;
      frame = requestAnimationFrame(draw);
    };

    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
    };
  }
}
