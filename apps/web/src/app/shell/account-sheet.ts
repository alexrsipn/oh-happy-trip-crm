import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { initials } from '../leads/format';
import { LeadChanges } from '../leads/lead-changes';
import { LeadsApi } from '../leads/leads.api';
import { NoteDrafts } from '../leads/note-drafts';
import { WorkModeService } from '../mode/work-mode.service';
import { AppBadge } from '../pwa/app-badge.service';
import { isStandalone } from '../pwa/display-mode';
import { InstallGuide } from '../pwa/install-guide';
import { PushService, pushSupported } from '../pwa/push.service';
import { TemplatesService } from '../templates/templates.service';

/**
 * Botón de cuenta (docs/diseno.md): las iniciales de quien entró, en la navegación. Abre una
 * hoja con Cerrar sesión, «Activar avisos» para la dueña con la app instalada (docs/diseno.md,
 * Avisos), las plantillas de WhatsApp en modo app y, solo para admin, Campos.
 */
@Component({
  selector: 'oht-account-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, InstallGuide],
  template: `
    <button
      type="button"
      class="cuenta"
      [attr.aria-label]="buttonLabel()"
      aria-haspopup="dialog"
      (click)="open()"
    >
      {{ letters() }}
    </button>
    <dialog #dialog aria-labelledby="cuenta-titulo" (close)="closed()">
      <div class="hoja">
        @if (guide()) {
          <oht-install-guide (done)="backFromGuide()" />
        } @else {
          <h2 id="cuenta-titulo">{{ auth.user()?.name }}</h2>
          <p class="rol">Entraste como {{ roleLabel() }}.</p>
          @if (!workMode.canEdit()) {
            <p class="modo-hoja">
              <strong>Trabajando en la hoja:</strong> los cambios se hacen ahí.
            </p>
          }
          @if (canInstall) {
            <button #install type="button" class="boton secundario" (click)="guide.set(true)">
              Instalar en el iPhone
            </button>
          }
          @if (showPush()) {
            @switch (push.state()) {
              @case ('granted') {
                <p class="caja">Avisos activados</p>
              }
              @case ('denied') {
                <p class="caja">
                  Los avisos están bloqueados. Actívalos en Ajustes › Notificaciones › Oh Happy
                  Trip.
                </p>
              }
              @default {
                <button
                  type="button"
                  class="boton secundario"
                  [disabled]="push.busy()"
                  (click)="enablePush()"
                >
                  {{ push.busy() ? 'Activando avisos…' : 'Activar avisos' }}
                </button>
                @if (push.failed()) {
                  <p class="aviso" role="alert">
                    No se pudieron activar los avisos. Revisa tu conexión y vuelve a intentar.
                  </p>
                }
              }
            }
          }
          @if (workMode.canEdit()) {
            <a class="boton secundario enlace" routerLink="/plantillas" (click)="close()"
              >Plantillas de WhatsApp</a
            >
          }
          @if (isAdmin()) {
            <a class="boton secundario enlace" routerLink="/campos" (click)="close()">Campos</a>
          }
          <button type="button" class="boton" [disabled]="busy()" (click)="logout()">
            {{ busy() ? 'Cerrando sesión…' : 'Cerrar sesión' }}
          </button>
          @if (error()) {
            <p class="aviso" role="alert">
              No se pudo cerrar la sesión. Revisa tu conexión y vuelve a intentar.
            </p>
          }
          <button #stay type="button" class="boton secundario" (click)="close()">Volver</button>
        }
      </div>
    </dialog>
  `,
  styles: `
    :host {
      display: grid;
      place-items: center;
    }
    /* 44 px: el mínimo de un control, también en el iPad. */
    .cuenta {
      width: 2.75rem;
      height: 2.75rem;
      border-radius: 50%;
      border: 0;
      background: var(--tinta);
      color: var(--blanco);
      font-weight: 700;
      font-size: 0.875rem;
      cursor: pointer;
    }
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
    /* docs/diseno.md, Pantallas grandes: desde 700 px las hojas son ventanas centradas de 480 px. */
    @media (min-width: 700px) {
      dialog {
        max-width: 480px;
        margin: auto;
        border-radius: 1.25rem;
      }
      .hoja {
        padding-bottom: 1.25rem;
      }
    }
    dialog::backdrop {
      background: var(--velo);
    }
    .hoja {
      display: grid;
      gap: 0.75rem;
      padding: 1.25rem 1.25rem calc(1.25rem + env(safe-area-inset-bottom));
    }
    h2 {
      margin: 0;
      font-size: var(--tipo-titulo-hoja);
    }
    .rol {
      margin: 0 0 0.25rem;
      color: var(--tinta-suave);
    }
    .aviso {
      margin: 0;
    }
    /* DESIGN.md, Sheets: caja informativa (info-box), sin ícono ni borde. */
    .modo-hoja,
    .caja {
      margin: 0 0 0.25rem;
      padding: 0.875rem 1rem;
      border-radius: 0.875rem;
      background: var(--cielo);
      color: var(--tinta);
      font-size: var(--tipo-cuerpo);
      line-height: 1.45;
    }
    .modo-hoja strong {
      font-weight: 600;
    }
    .enlace {
      display: grid;
      place-items: center;
      text-decoration: none;
    }
    @keyframes subir {
      from {
        transform: translateY(4rem);
        opacity: 0.2;
      }
    }
  `,
})
export class AccountSheet {
  protected readonly auth = inject(AuthService);
  private readonly leads = inject(LeadsApi);
  private readonly changes = inject(LeadChanges);
  private readonly drafts = inject(NoteDrafts);
  private readonly templates = inject(TemplatesService);
  protected readonly workMode = inject(WorkModeService);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly stay = viewChild<ElementRef<HTMLButtonElement>>('stay');
  private readonly install = viewChild<ElementRef<HTMLButtonElement>>('install');

  /** Solo en el navegador: instalada, la guía no tiene caso (docs/diseno.md, App instalada). */
  protected readonly canInstall = !isStandalone();
  protected readonly guide = signal(false);

  protected readonly letters = computed(() => initials(this.auth.user()?.name ?? null));
  /**
   * Empieza con lo que se ve (WCAG 2.5.3): con Control por voz, «toca AD» tiene que funcionar.
   * Después, para VoiceOver, qué es y de quién.
   */
  protected readonly buttonLabel = computed(() => {
    const name = this.auth.user()?.name.trim();
    return name ? `${this.letters()}, tu cuenta: ${name}` : `${this.letters()}, tu cuenta`;
  });
  protected readonly roleLabel = computed(() =>
    this.auth.user()?.role === 'owner' ? 'dueña' : 'administrador',
  );
  protected readonly isAdmin = computed(() => this.auth.user()?.role === 'admin');
  protected readonly push = inject(PushService);
  private readonly badge = inject(AppBadge);
  /** Solo la dueña, con la app instalada y un navegador con avisos; en los dos modos. */
  private readonly pushAvailable = isStandalone() && pushSupported();
  protected readonly showPush = computed(
    () =>
      this.pushAvailable &&
      this.auth.user()?.role === 'owner' &&
      this.push.state() !== 'unsupported',
  );
  protected readonly busy = signal(false);
  protected readonly error = signal(false);

  protected open(): void {
    // Lee el permiso y deja lista la llave antes de que toque «Activar avisos».
    if (this.pushAvailable && this.auth.user()?.role === 'owner') void this.push.prepare();
    this.dialog().nativeElement.showModal();
    // Foco en «Volver», no en «Cerrar sesión»: un Enter de más no debe sacar a nadie.
    this.stay()?.nativeElement.focus();
  }

  protected closed(): void {
    this.error.set(false);
    this.guide.set(false);
  }

  /** «Listo» regresa a la cuenta, con el foco en el botón que abrió la guía. */
  protected backFromGuide(): void {
    this.guide.set(false);
    afterNextRender(
      () => {
        this.install()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  /** Sin esperas antes: iOS solo pide el permiso dentro del toque. */
  protected enablePush(): void {
    void this.push.enable();
  }

  constructor() {
    // Tocar fuera de la hoja la cierra. Con teclado, Escape lo hace el propio <dialog>.
    afterNextRender(() => {
      const dialog = this.dialog().nativeElement;
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) this.close();
      });
    });
  }

  protected async logout(): Promise<void> {
    if (
      this.drafts.count() > 0 &&
      !confirm('Hay una nota sin guardar y se borrará. ¿Cerrar sesión de todos modos?')
    ) {
      return;
    }
    this.busy.set(true);
    this.error.set(false);
    try {
      await this.auth.logout();
    } catch {
      // La sesión sigue abierta en el servidor: quedarse aquí y decirlo.
      this.error.set(true);
      return;
    } finally {
      this.busy.set(false);
    }
    this.leads.clear();
    this.changes.clear();
    this.drafts.clear();
    this.templates.clear();
    this.workMode.clear();
    // El servidor ya borró la suscripción con la sesión; el dispositivo también la suelta.
    void this.push.unsubscribe();
    this.badge.clear();
    this.close();
    await this.router.navigateByUrl('/entrar');
  }
}
