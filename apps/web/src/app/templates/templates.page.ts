import { ChangeDetectionStrategy, Component, inject, viewChildren } from '@angular/core';
import type { CanDeactivateFn } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { WorkModeService } from '../mode/work-mode.service';
import { TemplateEditor } from './template-editor';
import { TemplatesService } from './templates.service';

/** Plantillas de WhatsApp (docs/diseno.md): se abre desde la cuenta, para los dos roles. */
@Component({
  selector: 'oht-templates-page',
  imports: [TemplateEditor],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="vista">
      <div class="contenido">
        <h1>Plantillas de WhatsApp</h1>
        <p class="tenue entrada">
          Cada dato entre llaves, como {{ '{nombre}' }}, se cambia por el del cliente al abrir el
          mensaje.
        </p>
        @if (!workMode.canEdit()) {
          <p class="caja"><strong>Trabajando en la hoja:</strong> aquí no se pueden editar.</p>
        }
        @for (t of service.templates(); track t.id) {
          <oht-template-editor [template]="t" />
        } @empty {
          @if (service.failed()) {
            <div class="aviso en-linea" role="alert">
              <p>No se pudieron cargar las plantillas.</p>
              <button type="button" class="boton secundario" (click)="load()">Reintentar</button>
            </div>
          } @else {
            <p class="tenue" role="status">Cargando plantillas…</p>
          }
        }
      </div>
    </div>
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      display: block;
    }
    /* DESIGN.md: 16 px de margen lateral, 18 px arriba y 24 px abajo. */
    .vista {
      height: 100%;
      overflow-y: auto;
      overscroll-behavior: contain;
      padding: calc(1.125rem + env(safe-area-inset-top)) 1rem 1.5rem;
    }
    .contenido {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 1rem;
      max-width: 43.5rem;
    }
    h1 {
      margin: 0;
      font-size: var(--tipo-titulo-detalle);
    }
    .entrada {
      margin: -0.625rem 0 0;
      max-width: 60ch;
    }
    .caja {
      margin: 0;
      padding: 0.875rem 1rem;
      border-radius: 0.875rem;
      background: var(--cielo);
    }
    .caja strong {
      font-weight: 600;
    }
  `,
})
export class TemplatesPage {
  protected readonly service = inject(TemplatesService);
  protected readonly workMode = inject(WorkModeService);
  private readonly auth = inject(AuthService);
  private readonly editors = viewChildren(TemplateEditor);

  constructor() {
    this.load();
  }

  protected load(): void {
    void this.service.load({ force: true });
  }

  /** Sin sesión (acaba de cerrarla) no hay nada que guardar. */
  canLeave(): boolean {
    return (
      !this.auth.user() ||
      !this.editors().some((e) => e.dirty()) ||
      confirm('Hay cambios sin guardar en las plantillas. ¿Salir sin guardarlos?')
    );
  }
}

export const templatesGuard: CanDeactivateFn<TemplatesPage> = (page) => page.canLeave();
