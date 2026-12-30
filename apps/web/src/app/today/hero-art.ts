import { ChangeDetectionStrategy, Component } from '@angular/core';

let planeHasFlown = false;

/**
 * Ilustración propia de Hoy (docs/diseno.md): sol, avión, isla, castillo de arena, palmera y
 * maleta. Sin nada de Disney. El avión entra una sola vez, al crearse el componente.
 */
@Component({
  selector: 'oht-hero-art',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `
    <!-- Sol y nube: anclados a la izquierda. -->
    <svg class="sol" viewBox="0 30 390 200" focusable="false">
      <circle cx="82" cy="112" r="62" fill="#ffd43b" opacity=".28" />
      <circle cx="82" cy="112" r="43" fill="#ffd43b" />
      <path
        fill="#fff"
        opacity=".75"
        d="M-10 176c4-22 32-26 42-10 10-24 48-22 54 4 20-8 36 4 36 20H-10z"
      />
    </svg>
    <!-- Nube lejana: solo con espacio de sobra, desde 700 px. -->
    <svg class="lejos" viewBox="0 30 390 200" focusable="false">
      <path
        fill="#fff"
        opacity=".6"
        d="M40 150c4-18 26-24 36-8 10-20 44-20 50 4 16-6 30 2 30 14H40z"
      />
    </svg>
    <!-- Isla, castillo, palmera, maleta y avión: anclados a la derecha. -->
    <svg class="escena" viewBox="0 30 390 200" focusable="false">
      <path
        fill="#fff"
        opacity=".55"
        d="M210 190c2-16 24-20 32-8 8-18 38-16 42 4 14-6 28 2 28 14H210z"
      />
      <path
        fill="none"
        stroke="#fff"
        stroke-width="3"
        stroke-dasharray="1 10"
        stroke-linecap="round"
        d="M96 206c60-14 96-44 104-78 6-30-32-38-36-10-4 34 56 24 112-28"
      />
      <g [class.vuela]="flies">
        <g transform="translate(312 68) rotate(-24) scale(1.25)">
          <path fill="#cfe3ef" d="M4-4-8-22h8L18-4z" />
          <path fill="#ffd43b" d="m-29 0-11-18h10L-14-2z" />
          <path fill="#fff" d="M-36 3C-33-7 8-9 25-5c9 2 13 7 9 10-4 4-42 6-60 3-6-1-10-2-10-5z" />
          <path fill="#8fb4c8" d="M4 3-13 26h10L18 4z" />
          <path
            fill="none"
            stroke="#1b6594"
            stroke-width="3"
            stroke-dasharray=".1 7"
            stroke-linecap="round"
            d="M-16-2H20"
          />
        </g>
      </g>
      <path fill="#ffe3a3" d="M166 230c20-22 84-29 146-27 40 2 62 12 76 27z" />
      <g transform="translate(186 135)">
        <path fill="#dca544" d="M31 50 33 14h-3V4h6v5h6V4h6v5h6V4h6v10h-3l2 36z" />
        <path stroke="#8a5a2b" stroke-width="2" d="M45 5v-23M13 27V11" />
        <path fill="#ff7a4d" d="m45-18 17 6-17 6zM13 11l13 5-13 5z" />
        <path fill="#f0c05c" d="M18 78V46h7v6h8v-6h8v6h8v-6h8v6h8v-6h7v32z" />
        <path fill="#f8d98d" d="M0 78 4 36H1V26h6v5h5v-5h6v5h5v-5h5v10h-3l4 42z" />
        <path fill="#f8d98d" d="M61 78l4-42h-3V26h6v5h5v-5h6v5h5v-5h5v10h-3l4 42z" />
        <path
          fill="#8a5a2b"
          d="M37 78V66a8 8 0 0 1 16 0v12zM42 30v-6a3.5 3.5 0 0 1 7 0v6zM11 56v-6a3.5 3.5 0 0 1 7 0v6zM72 56v-6a3.5 3.5 0 0 1 7 0v6z"
        />
      </g>
      <path
        fill="none"
        stroke="#8a5a2b"
        stroke-width="7"
        stroke-linecap="round"
        d="M318 206c-2-24 2-40 12-58"
      />
      <g fill="#1f8a5b">
        <path d="M330 148c-14-16-34-14-44 0 18-6 30-4 44 0z" />
        <path d="M330 148c-22-4-36 10-36 28 10-16 20-24 36-28z" />
        <path d="M330 148c12-18 32-18 44-6-18-2-30 0-44 6z" />
        <path d="M330 148c20-4 36 8 38 26-12-14-22-22-38-26z" />
      </g>
      <g transform="translate(76 2)">
        <path fill="#c8512b" d="M262 200h34v20h-34z" />
        <path
          fill="none"
          stroke="#7a2d14"
          stroke-width="3"
          d="M273 200v-6h12v6M270 200v20M288 200v20"
        />
      </g>
    </svg>
    <!-- Olas: en el mar, bajo la escena y con su misma escala. -->
    <svg class="olas" viewBox="0 230 390 70" focusable="false">
      <path
        fill="none"
        stroke="#6fb4dc"
        stroke-width="3"
        stroke-linecap="round"
        d="M268 250h34M300 268h46M330 246h26M262 288h30"
      />
    </svg>
  `,
  styles: `
    /*
     * Encabezado por capas (docs/diseno.md, Pantallas grandes): el cielo y el mar son fondos que
     * llenan el ancho; los dibujos conservan su proporción y se apoyan en el horizonte. Nunca una
     * sola imagen ampliada. Su escala sale del alto completo del encabezado (--alto), no del
     * actual: al encogerse se recortan por arriba, como antes, y no se achican.
     */
    :host {
      --ancho: min(100%, calc((var(--alto, 306px) - var(--mar)) * 1.95));
      display: block;
      overflow: hidden;
      /* El cielo llega a su tono claro al 68 % de su alto, como en la ilustración original. */
      background: linear-gradient(#3f9fd8, #bfe6f8 calc((100% - var(--mar)) * 0.68));
    }
    :host::after {
      content: '';
      position: absolute;
      inset: auto 0 0;
      height: var(--mar);
      background: var(--azul);
    }
    svg {
      position: absolute;
      bottom: calc(var(--mar) - 1px);
      width: var(--ancho);
      height: auto;
      aspect-ratio: 390 / 200;
    }
    .sol {
      left: 0;
    }
    .escena {
      right: 0;
      z-index: 1;
    }
    .lejos {
      display: none;
    }
    .olas {
      right: 0;
      bottom: auto;
      top: calc(100% - var(--mar) - 1px);
      z-index: 1;
      aspect-ratio: 390 / 70;
    }
    @media (min-width: 700px) {
      .lejos {
        display: block;
        left: 42%;
      }
    }
    .vuela {
      animation: entrar 1.5s cubic-bezier(0.2, 0.7, 0.3, 1) backwards;
    }
    @keyframes entrar {
      from {
        transform: translate(-210px, 120px);
        opacity: 0;
      }
    }
  `,
})
export class HeroArt {
  /** Solo la primera vez que se abre Hoy en esta visita; volver a Hoy no lo repite. */
  protected readonly flies = !planeHasFlown;

  constructor() {
    planeHasFlown = true;
  }
}
