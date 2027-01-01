import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ToastService } from '../ui/toast.service';
import { onReturnToApp } from '../ui/on-return';
import { ConnectionService } from './connection.service';
import { NoticeLayout } from './notice-layout';
import { UpdateService } from './update.service';

/**
 * Avisos que flotan abajo (docs/diseno.md, App instalada; DESIGN.md, Sheets, Menu y Toast):
 * «Hay una versión nueva», solo con sesión, y la franja de conexión, en todas las pantallas.
 * También el aviso de un cambio con «Deshacer» (ui/toast.service.ts). Van encima de la barra
 * inferior o de la barra de acciones, la que esté a la vista.
 */
@Component({
  selector: 'oht-bottom-notices',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[style.--abajo]': 'bottom()' },
  template: `
    @if (showUpdate()) {
      <div class="toast" role="status">
        <p>Hay una versión nueva</p>
        <button type="button" (click)="update.apply()">Actualizar</button>
      </div>
    }
    <!-- Siempre presente: así el lector de pantalla anuncia cada aviso nuevo. -->
    <div role="status">
      @if (toast.current(); as t) {
        <div class="toast">
          <p>{{ t.message }}</p>
          @if (t.action; as action) {
            <button type="button" (click)="action.run()">{{ action.label }}</button>
          }
        </div>
      }
    </div>
    <div class="franja-lugar" role="status">
      @switch (connection.strip()) {
        @case ('offline') {
          <p class="franja">Sin conexión</p>
        }
        @case ('back') {
          <p class="franja de-vuelta">Conectado otra vez</p>
        }
      }
    </div>
  `,
  styles: `
    :host {
      position: fixed;
      left: 14px;
      right: 14px;
      bottom: var(--abajo);
      z-index: 40;
      display: flex;
      flex-direction: column;
      gap: 8px;
      pointer-events: none;
    }
    @media (min-width: 700px) {
      :host {
        left: calc(84px + env(safe-area-inset-left) + 14px);
        max-width: 480px;
      }
    }
    .toast,
    .franja {
      pointer-events: auto;
      margin: 0;
      border-radius: var(--radio-boton);
      color: var(--blanco);
      background: var(--tinta);
      animation: aparecer 0.22s ease-out;
    }
    /* DESIGN.md, toast-update: el aviso de 52 px, sin caducar. */
    .toast {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      min-height: 52px;
      padding: 6px 8px 6px 16px;
    }
    .toast p {
      flex: 1;
      margin: 0;
      font-weight: 600;
    }
    .toast button {
      min-height: 44px;
      padding: 0 12px;
      border: 0;
      border-radius: var(--radio-boton);
      background: none;
      color: var(--amarillo);
      font-weight: 700;
      cursor: pointer;
    }
    .toast button:focus-visible {
      outline: 3px solid var(--amarillo);
      outline-offset: -3px;
    }
    /* DESIGN.md, connection-strip. */
    .franja {
      display: grid;
      place-items: center;
      min-height: 36px;
      padding: 0 12px;
      font-weight: 600;
      font-size: var(--tipo-dato);
    }
    .de-vuelta {
      background: #1c7a3c;
    }
    @keyframes aparecer {
      from {
        opacity: 0;
        transform: translateY(12px);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      @keyframes aparecer {
        from {
          opacity: 0;
        }
      }
    }
  `,
})
export class BottomNotices {
  protected readonly update = inject(UpdateService);
  protected readonly toast = inject(ToastService);
  protected readonly connection = inject(ConnectionService);
  private readonly layout = inject(NoticeLayout);

  /** Solo con sesión: en Entrar, Invitación y Recuperar salen los códigos de un solo uso. */
  protected readonly showUpdate = computed(() => this.update.ready() && this.layout.inShell());
  protected readonly bottom = computed(() => {
    const inset = Math.max(this.layout.navInset(), this.layout.actionsInset());
    return inset > 0 ? `${String(inset + 14)}px` : 'calc(14px + env(safe-area-inset-bottom))';
  });

  constructor() {
    onReturnToApp(() => {
      this.update.check();
    });
  }
}
