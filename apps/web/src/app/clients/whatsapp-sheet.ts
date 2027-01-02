import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  viewChild,
} from '@angular/core';
import {
  businessDate,
  isTemplateId,
  type LeadDetail,
  TEMPLATE_FOR_STATUS,
  type TemplateId,
} from '@oht/shared';
import { LeadChanges, SHEET_MODE_MESSAGE } from '../leads/lead-changes';
import {
  fillTemplate,
  firstName,
  messageText,
  VARIABLE_NAMES,
  whatsappLink,
} from '../leads/message';
import { WorkModeService } from '../mode/work-mode.service';
import { TemplatesService } from '../templates/templates.service';
import { Icon } from '../ui/icon';
import { Sheet } from '../ui/sheet';

const list = new Intl.ListFormat('es-MX', { type: 'conjunction' });

/**
 * Hoja de WhatsApp (docs/diseno.md, WhatsApp): plantilla, vista previa, «Editar» solo para este
 * envío y el enlace que abre el chat. Con un teléfono que no sirve, primero pide corregirlo.
 */
@Component({
  selector: 'oht-whatsapp-sheet',
  imports: [Icon, Sheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <oht-sheet #sheet [heading]="heading()">
      @if (lead(); as l) {
        @if (l.phoneE164 === null) {
          <form (submit)="savePhone($event)" novalidate>
            <p class="nota">
              {{
                l.phone === null
                  ? 'Este cliente no tiene teléfono. Escríbelo para abrir WhatsApp.'
                  : 'A este teléfono no se le puede escribir por WhatsApp. Corrígelo para seguir.'
              }}
            </p>
            <div>
              <label [attr.for]="phoneId">Teléfono</label>
              <input
                type="tel"
                autocomplete="off"
                maxlength="40"
                [id]="phoneId"
                [value]="phone()"
                [attr.aria-invalid]="phoneInvalid()"
                [attr.aria-describedby]="phoneInvalid() ? phoneId + '-error' : null"
                (input)="typedPhone($event)"
              />
              @if (phoneInvalid()) {
                <p class="error-campo" role="alert" [id]="phoneId + '-error'">
                  Escribe los 10 dígitos o, si es de otro país, empieza con + y su lada.
                </p>
              }
            </div>
            @if (phoneError(); as message) {
              <p class="aviso" role="alert">{{ message }}</p>
            }
            @if (workMode.canEdit()) {
              <button type="submit" class="boton" [disabled]="changes.busy()">
                {{
                  changes.busy() ? 'Guardando…' : phoneError() ? 'Reintentar' : 'Guardar teléfono'
                }}
              </button>
            }
          </form>
        } @else if (template()) {
          <div>
            <label [attr.for]="selectId">Plantilla</label>
            <select #select [id]="selectId" (change)="picked($event)">
              @for (t of templates.templates(); track t.id) {
                <option [value]="t.id" [selected]="t.id === templateId()">{{ t.name }}</option>
              }
            </select>
          </div>
          <div>
            <div class="titulo">
              <label [attr.for]="editing() ? textId : null">Mensaje</label>
              @if (!editing()) {
                <button type="button" class="editar" (click)="edit()">
                  <oht-icon name="pen" />Editar
                </button>
              }
            </div>
            @if (editing()) {
              <textarea
                #textarea
                maxlength="3000"
                [id]="textId"
                [value]="draft()"
                (input)="typed($event)"
              ></textarea>
              <p class="pista">El cambio vale solo para este envío.</p>
            } @else {
              <!-- En una línea: los espacios del HTML se verían en el mensaje. -->
              <!-- prettier-ignore -->
              <p class="burbuja">@for (part of parts(); track $index) {@if (part.missing) {<mark>{{ part.text }}</mark>} @else {{{ part.text }}}}</p>
              @if (missing(); as names) {
                <p class="pista">Falta: {{ names }}.</p>
              }
            }
          </div>
          @if (!workMode.canEdit()) {
            <p class="aviso" role="alert">{{ sheetMode }}</p>
          } @else if (link(); as href) {
            <!-- Un enlace y no window.open: iOS solo abre la otra app con el toque mismo. -->
            <a
              class="boton whatsapp"
              target="_blank"
              rel="noopener noreferrer"
              [href]="href"
              (click)="opened(l)"
            >
              <oht-icon name="whatsapp" />Abrir WhatsApp
            </a>
          } @else {
            <p class="aviso" role="alert">Escribe un mensaje para abrir WhatsApp.</p>
          }
        } @else if (templates.failed()) {
          <div class="aviso en-linea" role="alert">
            <p>No se pudieron cargar las plantillas.</p>
            <button type="button" class="boton secundario" (click)="reload()">Reintentar</button>
          </div>
        } @else {
          <p class="nota" role="status">Cargando plantillas…</p>
        }
      }
      <button type="button" class="boton secundario" (click)="sheet.close()">
        {{ workMode.canEdit() ? 'Cancelar' : 'Cerrar' }}
      </button>
    </oht-sheet>
  `,
  styles: `
    form {
      display: grid;
      gap: 0.75rem;
    }
    .nota,
    .pista {
      margin: 0;
      color: var(--tinta-suave);
    }
    .pista {
      margin-top: 0.375rem;
      font-size: var(--tipo-dato);
    }
    .aviso {
      margin: 0;
    }
    .error-campo {
      margin: 0.3125rem 0 0;
      color: var(--urgente);
      font-weight: 600;
    }
    .titulo {
      display: flex;
      align-items: center;
      justify-content: space-between;
      min-height: 2.75rem;
    }
    .titulo label {
      margin: 0;
    }
    .editar {
      display: flex;
      align-items: center;
      gap: 0.375rem;
      min-height: 2.75rem;
      padding: 0 0.25rem;
      border: 0;
      background: none;
      color: var(--azul-profundo);
      font-weight: 700;
      cursor: pointer;
      --icono: 1.25rem;
    }
    /* DESIGN.md, Mensaje de WhatsApp: la burbuja de la vista previa y el campo para editarlo. */
    .burbuja {
      margin: 0;
      padding: 13px;
      border-radius: 14px 14px 14px 3px;
      background: var(--whatsapp-burbuja);
      font-size: var(--tipo-etiqueta-campo);
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      text-wrap: wrap;
    }
    mark {
      padding: 0 0.1875rem;
      border-radius: 0.1875rem;
      background: var(--amarillo);
      color: var(--tinta);
      font-weight: 700;
    }
    textarea {
      display: block;
      width: 100%;
      min-height: 270px;
      max-height: 50dvh;
      /* Crece con el texto, si el navegador puede; si no, se desplaza por dentro. */
      field-sizing: content;
      padding: 0.5625rem 0.75rem;
      border: 2px solid var(--whatsapp);
      border-radius: var(--radio-campo);
      background: var(--blanco);
      color: var(--tinta);
      font: inherit;
      resize: vertical;
    }
    .whatsapp {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 9px;
      background: var(--whatsapp);
      text-decoration: none;
    }
  `,
})
export class WhatsappSheet {
  protected readonly changes = inject(LeadChanges);
  protected readonly workMode = inject(WorkModeService);
  protected readonly templates = inject(TemplatesService);
  private readonly injector = inject(Injector);

  readonly lead = input.required<LeadDetail | null>();

  private readonly sheet = viewChild.required<Sheet>('sheet');
  private readonly select = viewChild<ElementRef<HTMLSelectElement>>('select');
  private readonly textarea = viewChild<ElementRef<HTMLTextAreaElement>>('textarea');

  protected readonly selectId = 'plantilla-whatsapp';
  protected readonly textId = 'texto-whatsapp';
  protected readonly phoneId = 'telefono-whatsapp';
  protected readonly sheetMode = SHEET_MODE_MESSAGE;

  private openedFor: string | null = null;
  protected readonly templateId = signal<TemplateId>('confirmar');
  protected readonly editing = signal(false);
  protected readonly draft = signal('');
  protected readonly phone = signal('');
  protected readonly phoneInvalid = signal(false);
  protected readonly phoneError = signal<string | null>(null);

  protected readonly heading = computed(() => {
    const name = firstName(this.lead()?.name ?? null);
    return name ? `Mensaje para ${name}` : 'Mensaje de WhatsApp';
  });
  protected readonly template = computed(
    () => this.templates.templates()?.find((t) => t.id === this.templateId()) ?? null,
  );
  protected readonly parts = computed(() => {
    const lead = this.lead();
    const template = this.template();
    const year = Number(businessDate(new Date()).slice(0, 4));
    return lead && template ? fillTemplate(template.body, lead, year) : [];
  });
  /** «personas y presupuesto». */
  protected readonly missing = computed(() => {
    const names = this.parts().flatMap((p) => (p.missing ? [VARIABLE_NAMES[p.missing]] : []));
    return names.length ? list.format(new Set(names)) : null;
  });
  private readonly text = computed(() =>
    this.editing() ? this.draft() : messageText(this.parts()),
  );
  protected readonly link = computed(() => {
    const phone = this.lead()?.phoneE164;
    const text = this.text().trim();
    return phone && text ? whatsappLink(phone, text) : null;
  });

  open(): void {
    const lead = this.lead();
    if (!lead) return;
    void this.templates.load();
    // Cerrarla sin querer no borra lo escrito: al volver a abrirla en el mismo cliente, sigue ahí.
    if (this.openedFor !== lead.id || !this.editing()) {
      this.openedFor = lead.id;
      this.templateId.set(TEMPLATE_FOR_STATUS[lead.status]);
      this.editing.set(false);
    }
    this.phone.set(lead.phone ?? '');
    this.phoneInvalid.set(false);
    this.phoneError.set(null);
    this.sheet().open();
  }

  protected reload(): void {
    void this.templates.load({ force: true });
  }

  protected picked(event: Event): void {
    const id = event.target instanceof HTMLSelectElement ? event.target.value : '';
    if (!isTemplateId(id)) return;
    this.templateId.set(id);
    this.draft.set(messageText(this.parts()));
  }

  protected edit(): void {
    this.draft.set(messageText(this.parts()));
    this.editing.set(true);
    this.afterRender(() => {
      const field = this.textarea()?.nativeElement;
      field?.setSelectionRange(0, 0);
      field?.focus();
    });
  }

  protected typed(event: Event): void {
    if (event.target instanceof HTMLTextAreaElement) this.draft.set(event.target.value);
  }

  /** El enlace abre WhatsApp por su cuenta; aquí solo se registra (lead-changes.ts). */
  protected opened(lead: LeadDetail): void {
    const edited = this.editing() && this.draft().trim() !== messageText(this.parts()).trim();
    this.changes.whatsappOpened(lead, this.templateId(), edited);
    // Después del clic: el enlace sigue en la pantalla mientras el navegador lo abre.
    setTimeout(() => {
      this.editing.set(false);
      this.sheet().close();
    });
  }

  protected typedPhone(event: Event): void {
    if (event.target instanceof HTMLInputElement) this.phone.set(event.target.value);
    this.phoneInvalid.set(false);
  }

  protected async savePhone(event: Event): Promise<void> {
    event.preventDefault();
    const lead = this.lead();
    if (!lead) return;
    this.phoneError.set(null);
    if (!this.phone().trim()) {
      this.phoneInvalid.set(true);
      return;
    }
    const outcome = await this.changes.correctPhone(lead, this.phone().trim());
    switch (outcome.kind) {
      case 'applied':
        // Con el teléfono corregido, la misma hoja ya muestra el mensaje.
        this.afterRender(() => this.select()?.nativeElement.focus());
        return;
      case 'conflict':
        this.phoneError.set(outcome.message);
        return;
      case 'rejected':
        this.phoneInvalid.set(true);
        return;
      case 'sheet_mode':
        this.phoneError.set(SHEET_MODE_MESSAGE);
        return;
      case 'failed':
        this.phoneError.set('No se guardó el teléfono. Revisa tu conexión.');
        return;
      case 'ignored':
        return;
    }
  }

  private afterRender(run: () => void): void {
    afterNextRender(run, { injector: this.injector });
  }
}
