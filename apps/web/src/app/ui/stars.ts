// Las estrellas de la carga y de los festejos (DESIGN.md, Estrellas): se dibujan en un lienzo.

export const STAR_COLORS = ['#1b6594', '#ffd43b', '#7b63d6', '#4fb3e8', '#ff9f5a'];

export interface Star {
  x: number;
  y: number;
  dx: number;
  dy: number;
  t: number;
  speed: number;
  size: number;
  color: string;
}

export function newStar(x: number, y: number, power: number): Star {
  return {
    x,
    y,
    t: 0,
    speed: 1 + Math.random(),
    size: 3 + Math.random() * 6,
    color: STAR_COLORS[Math.floor(Math.random() * STAR_COLORS.length)] ?? '#1b6594',
    dx: (Math.random() - 0.5) * power,
    dy: (Math.random() - 0.6) * power,
  };
}

/** Ajusta el lienzo a su tamaño en pantalla y lo deja en blanco. */
export function clearCanvas(
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
): { w: number; h: number } {
  const ratio = devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, w, h);
  return { w, h };
}

/** Avanza un cuadro cada estrella, quita las que terminaron y dibuja las demás. */
export function drawStars(context: CanvasRenderingContext2D, stars: Star[]): void {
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
}
