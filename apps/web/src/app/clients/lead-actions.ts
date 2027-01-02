import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  businessDate,
  CANCELLED_REASON,
  canApply,
  isLostReason,
  LOST_REASONS,
  MIN_RESERVED_ON,
  type LeadAction,
  type LeadActionRequest,
  type LeadDetail,
  type LeadStatusId,
  type LostReason,
} from '@oht/shared';
import { LeadChanges, SHEET_MODE_MESSAGE } from '../leads/lead-changes';
import { WorkModeService } from '../mode/work-mode.service';
import { NoticeLayout } from '../pwa/notice-layout';
import { Icon, type IconName } from '../ui/icon';
import { TemplatesService } from '../templates/templates.service';
import { Sheet } from '../ui/sheet';
import { WhatsappSheet } from './whatsapp-sheet';

/** La acción siguiente de cada estado (docs/diseno.md, Detalle). Reservado no tiene en la fase 2. */
const NEXT: readonly { action: LeadAction; label: string }[] = [
  { action: 'confirmed', label: 'Ya confirmó' },
  { action: 'quoted', label: 'Ya coticé' },
  { action: 'reserved', label: 'Ya reservó' },
  { action: 'opened', label: 'Ya abrió' },
  { action: 'reopened', label: 'Reabrir' },
];

/** Dentro de «Más». */
const MORE: readonly { action: LeadAction; label: string; icon: IconName; danger: boolean }[] = [
  { action: 'wait', label: 'En espera de apertura', icon: 'hourglass', danger: false },
  { action: 'lost', label: 'Marcar como perdido', icon: 'no', danger: true },
  { action: 'cancelled', label: 'Canceló la reservación', icon: 'no', danger: true },
];

const FAILED_MESSAGE = 'No se guardó el cambio. Revisa tu conexión.';
const REJECTED_MESSAGE = 'No se pudo hacer ese cambio. Así está el cliente ahora.';

type Extra = Pick<LeadActionRequest, 'reservedOn' | 'lostReason'>;

interface Notice {
  /** Un aviso es de un cliente y de una versión: si cualquiera cambia, deja de mostrarse. */
  leadId: string;
  version: number;
  text: string;
  retry: (() => void) | null;
}

/**
 * Barra de acciones del detalle y sus hojas (docs/diseno.md, Detalle; DESIGN.md, Action Bar).
 * En modo hoja no aparece. Las hojas siguen montadas aunque el modo cambie a media captura, para
 * que lo escrito se quede a la vista.
 */
@Component({
  selector: 'oht-lead-actions',
  imports: [Icon, NgTemplateOutlet, Sheet, WhatsappSheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shownNotice(); as n) {
      <div class="aviso en-linea" role="alert">
        <p>{{ n.text }}</p>
        @if (n.retry; as retry) {
          <button type="button" class="boton secundario" (click)="retry()">Reintentar</button>
        }
      </div>
    }
    @if (workMode.canEdit()) {
      <div #bar class="acciones" role="group" aria-label="Acciones">
        <!-- En Nuevo lo primero es escribirle; en los demás estados, la acción siguiente. -->
        @if (status() === 'nuevo') {
          <ng-container [ngTemplateOutlet]="chat" />
        }
        @if (next(); as n) {
          <button
            type="button"
            class="accion siguiente"
            [class.principal]="status() !== 'nuevo'"
            [attr.aria-disabled]="!lead() || changes.busy()"
            (click)="run(n.action)"
          >
            {{ n.label }}
          </button>
        }
        @if (status() !== 'nuevo') {
          <ng-container [ngTemplateOutlet]="chat" />
        }
        @if (more().length) {
          <button
            type="button"
            class="accion mas"
            aria-label="Más opciones"
            aria-haspopup="dialog"
            [attr.aria-disabled]="!lead() || changes.busy()"
            (click)="openMenu()"
          >
            <oht-icon name="dots" />
          </button>
        }
      </div>
    }

    <ng-template #chat>
      <button
        type="button"
        class="accion whatsapp"
        aria-haspopup="dialog"
        [class.ancho]="status() === 'nuevo' || !next()"
        [attr.aria-disabled]="!lead() || changes.busy()"
        (click)="openWhatsapp()"
      >
        <oht-icon name="whatsapp" />WhatsApp
      </button>
    </ng-template>

    <oht-whatsapp-sheet #whatsapp [lead]="lead()" />

    <oht-sheet #menu [heading]="name()">
      <div class="menu">
        @for (m of more(); track m.action) {
          <button type="button" [class.peligro]="m.danger" (click)="pick(m.action)">
            <oht-icon [name]="m.icon" />{{ m.label }}
          </button>
        }
      </div>
      <button type="button" class="boton secundario" (click)="menu.close()">Cancelar</button>
    </oht-sheet>

    <oht-sheet #reserve heading="Registrar reservación">
      <form (submit)="saveReservation($event)" novalidate>
        <div>
          <label [attr.for]="dateId">Fecha de la reservación</label>
          <input
            type="date"
            [id]="dateId"
            [min]="minDate"
            [max]="today()"
            [value]="reservedOn()"
            [attr.aria-invalid]="dateError()"
            [attr.aria-describedby]="dateError() ? dateId + '-error' : null"
            (input)="typedDate($event)"
          />
          @if (dateError()) {
            <p class="error-campo" role="alert" [id]="dateId + '-error'">
              Elige una fecha de hoy o anterior.
            </p>
          }
        </div>
        @if (sheetError(); as message) {
          <p class="aviso" role="alert">{{ message }}</p>
        }
        @if (workMode.canEdit()) {
          <button type="submit" class="boton" [disabled]="changes.busy()">
            {{
              changes.busy() ? 'Guardando…' : sheetError() ? 'Reintentar' : 'Guardar reservación'
            }}
          </button>
        }
        <button type="button" class="boton secundario" (click)="reserve.close()">
          {{ workMode.canEdit() ? 'Cancelar' : 'Cerrar' }}
        </button>
      </form>
    </oht-sheet>

    <oht-sheet
      #lost
      [heading]="losing() === 'cancelled' ? 'Canceló la reservación' : 'Marcar como perdido'"
    >
      <p class="nota">El motivo ayuda a entender qué ventas se escapan.</p>
      <form (submit)="saveLost($event)">
        <div>
          <label [attr.for]="reasonId">Motivo (opcional)</label>
          <select [id]="reasonId" (change)="pickedReason($event)">
            <option value="" [selected]="lostReason() === null">Sin motivo</option>
            @for (reason of reasons; track reason) {
              <option [value]="reason" [selected]="lostReason() === reason">{{ reason }}</option>
            }
          </select>
        </div>
        @if (sheetError(); as message) {
          <p class="aviso" role="alert">{{ message }}</p>
        }
        @if (workMode.canEdit()) {
          <button type="submit" class="boton peligro" [disabled]="changes.busy()">
            {{
              changes.busy() ? 'Guardando…' : sheetError() ? 'Reintentar' : 'Marcar como perdido'
            }}
          </button>
        }
        <button type="button" class="boton secundario" (click)="lost.close()">
          {{ workMode.canEdit() ? 'Cancelar' : 'Cerrar' }}
        </button>
      </form>
    </oht-sheet>
  `,
  styles: `
    :host {
      display: block;
      flex: none;
      background: var(--blanco);
    }
    .aviso.en-linea {
      margin: 0.625rem 0.875rem;
    }
    /* DESIGN.md, Action Bar: píldoras de 50 px, 8 px entre ellas y 20 px de aire debajo. */
    .acciones {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      padding: 10px 14px calc(20px + env(safe-area-inset-bottom));
      border-top: 1px solid var(--linea);
    }
    .accion {
      flex: 1 1 auto;
      min-height: 50px;
      padding: 0 12px;
      border: 0;
      border-radius: var(--radio-pildora);
      background: var(--relleno-activo);
      color: var(--azul-profundo);
      font-weight: 700;
      white-space: nowrap;
      cursor: pointer;
      transition: transform 0.12s;
    }
    .accion:active {
      transform: scale(0.975);
    }
    .accion[aria-disabled='true'] {
      opacity: 0.6;
      cursor: default;
    }
    .principal {
      background: var(--azul);
      color: var(--blanco);
    }
    /* DESIGN.md: el ancho libre es de la acción siguiente; en Nuevo, WhatsApp va más ancho. */
    .whatsapp {
      flex-grow: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      background: var(--whatsapp);
      color: var(--blanco);
    }
    .ancho {
      flex-grow: 3;
    }
    .mas {
      flex: 0 0 50px;
      display: grid;
      place-items: center;
      margin-left: auto;
      padding: 0;
    }
    .menu button {
      display: flex;
      align-items: center;
      gap: 14px;
      width: 100%;
      min-height: 56px;
      padding: 0;
      border: 0;
      border-bottom: 1px solid var(--linea);
      background: none;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
    }
    .menu .peligro {
      color: var(--urgente);
    }
    form {
      display: grid;
      gap: 0.75rem;
    }
    .nota {
      margin: 0;
      color: var(--tinta-suave);
    }
    form .aviso {
      margin: 0;
    }
    .error-campo {
      margin: 0.3125rem 0 0;
      color: var(--urgente);
      font-weight: 600;
    }
    /* docs/diseno.md, Lista y detalle juntos: a la izquierda y sin estirar los botones. */
    @media (min-width: 900px) {
      .acciones {
        padding-inline: 2rem;
      }
      .accion:not(.mas) {
        flex: none;
        min-width: 10rem;
      }
      .mas {
        margin-left: 0;
      }
      .aviso.en-linea {
        margin-inline: 2rem;
        max-width: 43.5rem;
      }
    }
  `,
})
export class LeadActions {
  protected readonly changes = inject(LeadChanges);
  protected readonly workMode = inject(WorkModeService);
  private readonly injector = inject(Injector);

  readonly status = input.required<LeadStatusId>();
  readonly name = input.required<string>();
  /** El cliente completo; null mientras llega. Sin su versión no se puede cambiar. */
  readonly lead = input.required<LeadDetail | null>();
  /** La API no admitió el cambio: lo que se ve ya no es lo que hay. */
  readonly stale = output();

  private readonly bar = viewChild<ElementRef<HTMLElement>>('bar');
  private readonly menuSheet = viewChild.required<Sheet>('menu');
  private readonly whatsappSheet = viewChild.required<WhatsappSheet>('whatsapp');
  private readonly reserveSheet = viewChild.required<Sheet>('reserve');
  private readonly lostSheet = viewChild.required<Sheet>('lost');

  protected readonly next = computed(() => NEXT.find((n) => canApply(n.action, this.status())));
  protected readonly more = computed(() => MORE.filter((m) => canApply(m.action, this.status())));

  private readonly notice = signal<Notice | null>(null);
  protected readonly shownNotice = computed(() => {
    const n = this.notice();
    const l = this.lead();
    return n && n.leadId === l?.id && n.version === l.version ? n : null;
  });

  protected readonly dateId = 'fecha-reservacion';
  protected readonly reasonId = 'motivo-perdido';
  protected readonly minDate = MIN_RESERVED_ON;
  protected readonly reasons = LOST_REASONS;
  protected readonly today = signal('');
  protected readonly reservedOn = signal('');
  protected readonly dateError = signal(false);
  protected readonly losing = signal<'lost' | 'cancelled'>('lost');
  protected readonly lostReason = signal<LostReason | null>(null);
  protected readonly sheetError = signal<string | null>(null);

  constructor() {
    // Antes de que toque «WhatsApp»: la hoja abre sin esperar y también sin red.
    const templates = inject(TemplatesService);
    effect(() => {
      if (this.workMode.canEdit()) void templates.load();
    });
    // Los avisos de abajo flotan encima de la barra (DESIGN.md, Toast).
    const layout = inject(NoticeLayout);
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const observer = new ResizeObserver(() => {
        layout.actionsInset.set(host.offsetHeight);
      });
      observer.observe(host);
      destroyRef.onDestroy(() => {
        observer.disconnect();
      });
    });
    destroyRef.onDestroy(() => {
      layout.actionsInset.set(0);
    });
  }

  protected openWhatsapp(): void {
    if (this.lead() && this.changes.ready()) this.whatsappSheet().open();
  }

  protected openMenu(): void {
    if (this.lead() && this.changes.ready()) this.menuSheet().open();
  }

  protected pick(action: LeadAction): void {
    this.menuSheet().close();
    if (action !== 'lost' && action !== 'cancelled') {
      this.run(action);
      return;
    }
    this.losing.set(action);
    this.lostReason.set(action === 'cancelled' ? CANCELLED_REASON : null);
    this.sheetError.set(null);
    this.lostSheet().open();
  }

  protected run(action: LeadAction): void {
    if (!this.lead() || !this.changes.ready()) return;
    if (action !== 'reserved') {
      void this.send(action, {}, null);
      return;
    }
    const today = businessDate(new Date());
    this.today.set(today);
    this.reservedOn.set(today);
    this.dateError.set(false);
    this.sheetError.set(null);
    this.reserveSheet().open();
  }

  protected typedDate(event: Event): void {
    if (event.target instanceof HTMLInputElement) this.reservedOn.set(event.target.value);
    this.dateError.set(false);
  }

  protected pickedReason(event: Event): void {
    const value = event.target instanceof HTMLSelectElement ? event.target.value : '';
    this.lostReason.set(isLostReason(value) ? value : null);
  }

  protected saveReservation(event: Event): void {
    event.preventDefault();
    const reservedOn = this.reservedOn();
    // Como texto: YYYY-MM-DD se ordena igual que la fecha. Vacía queda antes del mínimo.
    if (reservedOn < MIN_RESERVED_ON || reservedOn > this.today()) {
      this.dateError.set(true);
      return;
    }
    void this.send('reserved', { reservedOn }, this.reserveSheet());
  }

  protected saveLost(event: Event): void {
    event.preventDefault();
    void this.send(this.losing(), { lostReason: this.lostReason() }, this.lostSheet());
  }

  /** Con una hoja abierta, lo que se puede reintentar se dice ahí y la hoja conserva lo escrito. */
  private async send(action: LeadAction, extra: Extra, sheet: Sheet | null): Promise<void> {
    const lead = this.lead();
    if (!lead) return;
    this.sheetError.set(null);
    this.notice.set(null);
    const outcome = await this.changes.apply(lead, action, extra);
    const say = (text: string, version = lead.version, retry: Notice['retry'] = null) => {
      this.notice.set({ leadId: lead.id, version, text, retry });
    };
    switch (outcome.kind) {
      case 'ignored':
        return;
      case 'applied':
        sheet?.close();
        this.keepFocus();
        return;
      case 'conflict':
        sheet?.close();
        say(outcome.message, outcome.version);
        this.keepFocus();
        return;
      case 'rejected':
        sheet?.close();
        say(REJECTED_MESSAGE);
        this.stale.emit();
        return;
      case 'sheet_mode':
        if (sheet) this.sheetError.set(SHEET_MODE_MESSAGE);
        else say(SHEET_MODE_MESSAGE);
        return;
      case 'failed':
        if (sheet) this.sheetError.set(FAILED_MESSAGE);
        else say(FAILED_MESSAGE, lead.version, () => void this.send(action, extra, null));
    }
  }

  /** El botón que tenía el foco pudo desaparecer con el estado: el foco pasa al que quedó. */
  private keepFocus(): void {
    afterNextRender(
      () => {
        const active = document.activeElement;
        if (active && active !== document.body) return;
        this.bar()?.nativeElement.querySelector('button')?.focus({ preventScroll: true });
      },
      { injector: this.injector },
    );
  }
}
