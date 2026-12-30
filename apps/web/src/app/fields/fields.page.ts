import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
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
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="vista">
      <div class="contenido-campos">
        <h1>Campos</h1>
        <p class="tenue entrada">
          Qué dato del cliente llena cada pregunta del formulario. Al asignar una, se completan los
          clientes que ya llegaron sin ese dato.
        </p>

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
                  <label [for]="selectId(q)">{{ q.label || 'Pregunta sin texto' }}</label>
                  <p class="meta" [id]="selectId(q) + '-meta'">
                    {{ typeName(q.type) }} · {{ seenText(q) }}
                  </p>
                  <select
                    [id]="selectId(q)"
                    [attr.aria-describedby]="selectId(q) + '-meta'"
                    [disabled]="busy()"
                    (change)="assign(q, $event)"
                  >
                    <option value="" [selected]="!q.field">Sin campo</option>
                    @for (f of fields; track f) {
                      <option [value]="f" [selected]="f === q.field">{{ fieldName(f) }}</option>
                    }
                  </select>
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

  protected readonly fields = LEAD_FIELDS;
  protected readonly questions = signal<FormQuestionView[]>([]);
  protected readonly alerts = signal<AlertView[]>([]);
  protected readonly loaded = signal(false);
  protected readonly loadFailed = signal(false);
  protected readonly progress = signal<Progress | null>(null);
  /** Mientras se guarda o se completan clientes, no se cambia otra pregunta. */
  protected readonly busy = signal(false);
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

  protected async assign(q: FormQuestionView, event: Event): Promise<void> {
    const select = event.target as HTMLSelectElement;
    const value = select.value;
    const field: LeadField | null = isLeadField(value) ? value : null;
    if (field === q.field) return;

    const base = { key: q.key, formId: q.formId, field, retry: null, error: false };
    this.busy.set(true);
    this.progress.set({ ...base, text: 'Guardando…' });
    try {
      const saved = await this.api.assign(q.formId, q.key, { field, previous: q.field });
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
      }
      // El aviso de «campo sin pregunta» se cierra en el servidor al asignar.
      void this.refreshAlerts();
    } catch (error) {
      select.value = q.field ?? '';
      const conflict = error instanceof HttpErrorResponse && error.status === 409;
      this.progress.set({
        ...base,
        error: true,
        text: conflict
          ? 'Otra sesión cambió esta pregunta. Ya se muestra como quedó.'
          : 'No se pudo guardar. Revisa tu conexión y vuelve a elegir el campo.',
      });
      this.busy.set(false);
      if (conflict) void this.load();
    }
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
