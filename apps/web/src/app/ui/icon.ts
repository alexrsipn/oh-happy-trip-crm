import { ChangeDetectionStrategy, Component, input } from '@angular/core';

// Íconos propios de trazo, de docs/prototipo.html. Decorativos: el botón lleva el nombre.
export type IconName =
  | 'castle'
  | 'people'
  | 'inbox'
  | 'pen'
  | 'plus'
  | 'filter'
  | 'chat'
  | 'hourglass'
  | 'back'
  | 'refresh'
  | 'search'
  | 'dots'
  | 'no'
  | 'copy'
  | 'check'
  | 'whatsapp';

@Component({
  selector: 'oht-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', class: 'icono' },
  template: `
    <svg viewBox="0 0 24 24" focusable="false">
      @switch (name()) {
        @case ('castle') {
          <path d="M3 20V9.5h1.7v1.6h1.6V9.5H8v3.5h8V9.5h1.7v1.6h1.6V9.5H21V20z" />
          <path d="M10 20v-2.5a2 2 0 0 1 4 0V20M12 13V4l4.5 1.8L12 7.6" />
        }
        @case ('people') {
          <circle cx="9" cy="8" r="3.5" />
          <path
            d="M2.5 20c.6-4 3-6 6.5-6s5.9 2 6.5 6M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.5c2 .8 3.2 2.7 3.5 5.5"
          />
        }
        @case ('inbox') {
          <path d="M4 13 6.5 5h11L20 13v5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18z" />
          <path d="M4 13h4.5a3.5 3.5 0 0 0 7 0H20" />
        }
        @case ('pen') {
          <path d="m5 19 1-4L16.5 4.5l3 3L9 18z" />
        }
        @case ('plus') {
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v8M8 12h8" />
        }
        @case ('filter') {
          <path d="M4 7h16M7 12h10M10 17h4" />
        }
        @case ('chat') {
          <path d="M4 5h16v11H10l-4.5 4V16H4z" />
        }
        @case ('hourglass') {
          <path d="M7 4h10M7 20h10M8 4c0 5 8 5 8 8s-8 3-8 8M16 4c0 5-8 5-8 8s8 3 8 8" />
        }
        @case ('back') {
          <path d="m14.5 5-7 7 7 7" />
        }
        @case ('refresh') {
          <path d="M20 11a8 8 0 1 0-2.3 5.7" />
          <path d="M20 5v6h-6" />
        }
        @case ('dots') {
          <path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.5" />
        }
        @case ('no') {
          <circle cx="12" cy="12" r="9" />
          <path d="m6 6 12 12" />
        }
        @case ('copy') {
          <path d="M9 9h11v11H9zM5.5 15H4V4h11v1.5" />
        }
        @case ('check') {
          <path d="m4.5 12.5 5 5 10-11" />
        }
        @case ('whatsapp') {
          <path d="m4 20 1.3-4A8 8 0 1 1 8.5 19z" />
          <path d="M9 9.5c.5 2.5 3 5 5.5 5.5" />
        }
        @case ('search') {
          <circle cx="11" cy="11" r="6.5" />
          <path d="m16 16 4.5 4.5" />
        }
      }
    </svg>
  `,
})
export class Icon {
  readonly name = input.required<IconName>();
}
