import { HttpErrorResponse } from '@angular/common/http';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  Injector,
  signal,
} from '@angular/core';
import {
  isLeadField,
  LEAD_FIELD_NAMES,
  LEAD_FIELDS,
  type AlertView,
  type FormQuestionView,
  type LeadField,
} from '@oht/shared';
import { ageLabel, businessDate, daysBetween, shortDate } from '../leads/format';
import { onReturnToApp } from '../ui/on-return';
import { FieldsApi } from './fields.api';
import { NameEditor } from './name-editor';

/** Una pregunta que no llega en este tiempo probablemente se borró de Tally. */
const STALE_DAYS = 30;

/** Tipos de pregunta de Tally, en palabras. Uno desconocido se muestra tal cual. */
const TYPE_NAMES: Record<string, string> = {
  INPUT_TEXT: 'Texto',
  TEXTAREA: 'Texto largo',
  INPUT_PHONE_NUMBER: 'Teléfono',
  INPUT_EMAIL: 'Correo',
  INPUT_DATE: 'Fecha',
  INPUT_NUMBER: 'Número',
  MULTIPLE_CHOICE: 'Opción múltiple',
  DROPDOWN: 'Lista',
  CHECKBOXES: 'Casillas',
  MULTI_SELECT: 'Varias opciones',
  CALCULATED_FIELDS: 'Calculado',
  HIDDEN_FIELDS: 'Oculto',
};

/** Opciones del selector que no son un campo. */
const NAMED = ':nombre';
const WRITE_NAME = ':escribir';

/** Lo que pasa con la pregunta que se acaba de cambiar; se lee debajo de su selector. */
interface Progress {
  key: string;
  formId: string;
  field: LeadField | null;
  text: string;
  /** Si falló a la mitad: desde dónde sigue «Reintentar». */
  retry: { cursor: string | null; total: number; done: number; filled: number } | null;
  error: boolean;
}

@Component({
  selector: 'oht-fields-page',
  imports: [NameEditor],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="vista">
      <div class="contenido-campos">
        <h1>Campos</h1>
        <p class="tenue entrada">
          Qué dato del cliente llena cada pregunta del formulario. Al asignar una, se completan los
          clientes que ya llegaron sin ese dato. A las demás puedes ponerles un nombre propio, que
          se ve en las respuestas de cada cliente.
        </p>
        @if (pendingText(); as text) {
          <p class="contador">{{ text }}</p>
        }

        @if (loadFailed()) {
          <div class="aviso en-linea" role="alert">
            <p>No se pudieron cargar las preguntas.</p>
            <button type="button" class="boton secundario" (click)="load()">Reintentar</button>
          </div>
        }

        @if (alerts().length) {
          <section aria-labelledby="avisos-titulo">
            <h2 id="avisos-titulo">Avisos</h2>
            <ul class="avisos">
              @for (alert of alerts(); track alert.id) {
                <li class="caja">
                  <p class="mensaje">{{ alert.message }}</p>
                  <p class="tenue meta">{{ age(alert.createdAt) }}</p>
                  <button
                    type="button"
                    class="boton secundario"
                    [disabled]="resolving() === alert.id"
                    (click)="resolve(alert)"
                  >
                    Resuelto
                  </button>
                </li>
              }
            </ul>
            @if (resolveFailed()) {
              <p class="aviso" role="alert">No se pudo cerrar el aviso. Vuelve a intentar.</p>
            }
          </section>
        }

        @for (group of groups(); track group.formId) {
          <section [attr.aria-labelledby]="'form-' + group.formId">
            <h2 [id]="'form-' + group.formId">
              {{ groups().length > 1 ? 'Formulario ' + group.formId : 'Preguntas' }}
            </h2>
            <ul class="preguntas">
              @for (q of group.questions; track q.key) {
                <li class="pregunta" [class.vieja]="stale(q)">
                  <label [for]="selectId(q)" [id]="selectId(q) + '-texto'">{{
                    q.label || 'Pregunta sin texto'
                  }}</label>
                  <p class="meta" [id]="selectId(q) + '-meta'">
                    {{ typeName(q.type) }} · {{ seenText(q) }}
                  </p>
                  <select
                    [id]="selectId(q)"
                    [attr.aria-describedby]="selectId(q) + '-meta'"
                    [disabled]="busy()"
                    (change)="choose(q, $event)"
                  >
                    <option value="" [selected]="option(q) === ''">Sin campo</option>
                    @for (f of fields; track f) {
                      <option [value]="f" [selected]="option(q) === f">{{ fieldName(f) }}</option>
                    }
                    @if (q.customName) {
                      <option [value]="named" [selected]="option(q) === named">
                        {{ q.customName }}
                      </option>
                    }
                    <option [value]="writeName" [selected]="option(q) === writeName">
                      Nombre propio…
                    </option>
                  </select>
                  @if (editing() === selectId(q)) {
                    <oht-name-editor
                      [inputId]="selectId(q) + '-nombre'"
                      [questionId]="selectId(q) + '-texto'"
                      [current]="q.customName"
                      [used]="usedNames()"
                      [saving]="busy()"
                      (saved)="assign(q, null, $event)"
                      (cancelled)="cancelName(q)"
                    />
                  }
                  @if (progress(); as p) {
                    @if (p.key === q.key && p.formId === q.formId) {
                      <div class="estado" [class.aviso]="p.error" [class.en-linea]="p.error">
                        <p role="status">{{ p.text }}</p>
                        @if (p.error && p.retry) {
                          <button type="button" class="boton secundario" (click)="resume()">
                            Reintentar
                          </button>
                        }
                      </div>
                    }
                  }
                </li>
              }
            </ul>
          </section>
        } @empty {
          @if (loaded() && !loadFailed()) {
            <p class="vacio">Todavía no llega ningún formulario.</p>
          }
        }
      </div>
    </div>
  `,
  styleUrl: './fields.page.css',
})
export class FieldsPage {
  private readonly api = inject(FieldsApi);
  private readonly injector = inject(Injector);

  protected readonly fields = LEAD_FIELDS;
  protected readonly named = NAMED;
  protected readonly writeName = WRITE_NAME;
  protected readonly questions = signal<FormQuestionView[]>([]);
  protected readonly alerts = signal<AlertView[]>([]);
  protected readonly loaded = signal(false);
  protected readonly loadFailed = signal(false);
  protected readonly progress = signal<Progress | null>(null);
  /** Mientras se guarda o se completan clientes, no se cambia otra pregunta. */
  protected readonly busy = signal(false);
  /** La pregunta (el id de su selector) a la que se le está escribiendo un nombre. */
  protected readonly editing = signal<string | null>(null);
  protected readonly resolving = signal<string | null>(null);
  protected readonly resolveFailed = signal(false);

  /** Por formulario, en el orden de la API: la vista más reciente primero. */
  protected readonly groups = computed(() => {
    const byForm = new Map<string, FormQuestionView[]>();
    for (const q of this.questions()) {
      byForm.set(q.formId, [...(byForm.get(q.formId) ?? []), q]);
    }
    return [...byForm].map(([formId, questions]) => ({ formId, questions }));
  });

  protected readonly usedNames = computed(() =>
    this.questions().flatMap((q) => (q.customName ? [q.customName] : [])),
  );

  /** Cuenta también las que ya no llegan: siguen en las respuestas de clientes anteriores. */
  protected readonly pendingText = computed(() => {
    const n = this.questions().filter((q) => !q.field && !q.customName).length;
    if (n === 0) return null;
    return n === 1
      ? '1 pregunta sin campo ni nombre'
      : `${String(n)} preguntas sin campo ni nombre`;
  });

  constructor() {
    void this.load();
    onReturnToApp(() => {
      if (!this.busy()) void this.load();
    });
  }

  async load(): Promise<void> {
    try {
      const [questions, alerts] = await Promise.all([this.api.questions(), this.api.alerts()]);
      this.questions.set(questions.questions);
      this.alerts.set(alerts.alerts);
      this.loadFailed.set(false);
    } catch {
      this.loadFailed.set(true);
    } finally {
      this.loaded.set(true);
    }
  }

  protected selectId(q: FormQuestionView): string {
    return `campo-${q.formId}-${q.key}`;
  }

  protected fieldName(field: LeadField): string {
    return LEAD_FIELD_NAMES[field];
  }

  protected typeName(type: string): string {
    return TYPE_NAMES[type] ?? type;
  }

  protected age(instant: string): string {
    return ageLabel(instant, new Date());
  }

  protected stale(q: FormQuestionView): boolean {
    return daysBetween(businessDate(q.lastSeenAt), businessDate(new Date())) > STALE_DAYS;
  }

  protected seenText(q: FormQuestionView): string {
    if (this.stale(q)) {
      const today = businessDate(new Date());
      return `ya no llega; la última, el ${shortDate(businessDate(q.lastSeenAt), Number(today.slice(0, 4)))}`;
    }
    const age = this.age(q.lastSeenAt);
    return /^\d/.test(age) ? `recibida el ${age}` : `recibida ${age}`;
  }

  /** La opción elegida en el selector de una pregunta. */
  protected option(q: FormQuestionView): string {
    if (this.editing() === this.selectId(q)) return WRITE_NAME;
    return q.field ?? (q.customName ? NAMED : '');
  }

  protected choose(q: FormQuestionView, event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (value === WRITE_NAME) {
      this.progress.set(null);
      this.editing.set(this.selectId(q));
      return;
    }
    this.editing.set(null);
    const field = isLeadField(value) ? value : null;
    // Volver a lo que ya tenía no guarda nada.
    if (value === NAMED || (field === q.field && !q.customName)) return;
    void this.assign(q, field, null);
  }

  protected cancelName(q: FormQuestionView): void {
    this.progress.set(null);
    this.stopEditing(q);
  }

  /** Cierra el texto; el foco vuelve al selector de esa pregunta. */
  private stopEditing(q: FormQuestionView): void {
    this.editing.set(null);
    afterNextRender(() => document.getElementById(this.selectId(q))?.focus(), {
      injector: this.injector,
    });
  }

  protected async assign(
    q: FormQuestionView,
    field: LeadField | null,
    customName: string | null,
  ): Promise<void> {
    const base = { key: q.key, formId: q.formId, field, retry: null, error: false };
    this.busy.set(true);
    this.progress.set({ ...base, text: 'Guardando…' });
    try {
      const saved = await this.api.assign(q.formId, q.key, {
        field,
        customName,
        previous: q.field,
        previousName: q.customName,
      });
      this.questions.update((list) =>
        list.map((item) =>
          item.formId === q.formId && item.key === q.key ? saved.question : item,
        ),
      );
      if (field && saved.pending > 0) {
        await this.run(q.formId, field, null, saved.pending, 0, 0);
      } else {
        this.progress.set({
          ...base,
          text: field ? 'Guardado. No hay clientes por completar.' : 'Guardado.',
        });
        this.busy.set(false);
        if (customName) this.stopEditing(q);
      }
      // El aviso de «campo sin pregunta» se cierra en el servidor al asignar.
      void this.refreshAlerts();
    } catch (error) {
      const conflict = error instanceof HttpErrorResponse && error.status === 409;
      this.progress.set({
        ...base,
        error: true,
        text: conflict
          ? 'Otra sesión cambió esta pregunta. Ya se muestra como quedó.'
          : customName
            ? 'No se pudo guardar. Revisa tu conexión y vuelve a tocar Guardar.'
            : 'No se pudo guardar. Revisa tu conexión y vuelve a elegir.',
      });
      this.busy.set(false);
      if (conflict) {
        this.editing.set(null);
        void this.load();
      }
      this.showSaved(q);
    }
  }

  /**
   * Después de un error, el selector regresa a lo guardado. Hace falta aquí porque lo eligió la
   * persona: para Angular la opción guardada nunca dejó de estar elegida.
   */
  private showSaved(q: FormQuestionView): void {
    const select = document.getElementById(this.selectId(q));
    if (select instanceof HTMLSelectElement) select.value = this.option(q);
  }

  /** Sigue desde donde se quedó el lote que falló. */
  protected async resume(): Promise<void> {
    const p = this.progress();
    if (!p?.retry || !p.field) return;
    this.busy.set(true);
    await this.run(p.formId, p.field, p.retry.cursor, p.retry.total, p.retry.done, p.retry.filled);
  }

  /** Pide lotes hasta que la API dice que no hay más. Cada lote cabe en una petición. */
  private async run(
    formId: string,
    field: LeadField,
    start: string | null,
    total: number,
    doneBefore: number,
    filledBefore: number,
  ): Promise<void> {
    const key = this.progress()?.key ?? '';
    const base = { key, formId, field, retry: null, error: false };
    let cursor = start;
    let done = doneBefore;
    let filled = filledBefore;
    this.progress.set({
      ...base,
      text: `Completando clientes: ${String(done)} de ${String(total)}`,
    });
    try {
      do {
        const batch = await this.api.reprocess({ formId, field, cursor });
        done += batch.processed;
        filled += batch.filled + batch.created;
        cursor = batch.nextCursor;
        this.progress.set({
          ...base,
          text: `Completando clientes: ${String(Math.min(done, total))} de ${String(total)}`,
        });
      } while (cursor);
      this.progress.set({ ...base, text: this.doneText(filled, done) });
    } catch {
      this.progress.set({
        ...base,
        error: true,
        retry: { cursor, total, done, filled },
        text: `Se detuvo en ${String(done)} de ${String(total)}. Revisa tu conexión.`,
      });
    } finally {
      this.busy.set(false);
    }
  }

  private doneText(filled: number, reviewed: number): string {
    const clients = filled === 1 ? '1 cliente' : `${String(filled)} clientes`;
    if (filled === reviewed) return `Listo: se completaron ${clients}.`;
    if (filled === 0) return 'Listo: ningún envío traía esa pregunta con respuesta.';
    return `Listo: se completaron ${clients}. Los demás no traían esa pregunta con respuesta.`;
  }

  private async refreshAlerts(): Promise<void> {
    try {
      this.alerts.set((await this.api.alerts()).alerts);
    } catch {
      // Se quedan los que había; se actualizan al volver a la app.
    }
  }

  protected async resolve(alert: AlertView): Promise<void> {
    this.resolving.set(alert.id);
    this.resolveFailed.set(false);
    try {
      await this.api.resolve(alert.id);
      this.alerts.update((list) => list.filter((a) => a.id !== alert.id));
    } catch (error) {
      // Si ya estaba cerrado (404), también se quita de la lista.
      if (error instanceof HttpErrorResponse && error.status === 404) {
        this.alerts.update((list) => list.filter((a) => a.id !== alert.id));
      } else {
        this.resolveFailed.set(true);
      }
    } finally {
      this.resolving.set(null);
    }
  }
}
