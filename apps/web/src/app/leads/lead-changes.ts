import { HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import {
  editableValues,
  LEAD_EDIT_FIELDS,
  LEAD_FIELDS,
  type LeadEditField,
  type LeadEdits,
  leadStatusName,
  type LeadAction,
  type LeadActionRequest,
  type GroupsChangedResponse,
  type WaitingGroup,
  type LeadChangeResponse,
  type LeadConflictResponse,
  type LeadCreateRequest,
  type LeadDuplicateResponse,
  type LeadField,
  type LeadDetail,
  type LeadListItem,
  type LeadStatusId,
  type LeadWhatsappRequest,
  type TemplateId,
} from '@oht/shared';
import { Subject } from 'rxjs';
import { isSheetModeError } from '../mode/work-mode.service';
import { AuthService } from '../auth/auth.service';
import { ConnectionService } from '../pwa/connection.service';
import { onReturnToApp } from '../ui/on-return';
import { ToastService } from '../ui/toast.service';
import { clientsLabel } from './format';
import { LeadsApi } from './leads.api';

/** Un cliente cambió aquí mismo; lo escuchan la lista y el detalle. */
export interface LeadChange {
  lead: LeadDetail;
  from: LeadStatusId;
  /** El cambio que lo causó; null si fue Deshacer, WhatsApp, una edición u otra persona. */
  action: LeadAction | null;
}

/**
 * - `conflict`: otra persona lo cambió antes; ya se publicó como está ahora.
 * - `sheet_mode`: el modo pasó a hoja; no se guardó.
 * - `failed`: no llegó o falló el servidor; reintentar no repite el cambio.
 * - `rejected`: la API no lo admite; reintentar no sirve.
 * - `ignored`: había otro cambio en curso.
 */
export type ChangeOutcome =
  | { kind: 'applied' }
  | { kind: 'conflict'; message: string; version: number; lead: LeadDetail }
  | { kind: 'sheet_mode' | 'failed' | 'rejected' | 'ignored' };

/** Después de un cambio, el botón principal ya es otro: un segundo toque no debe contarle. */
export const SETTLE_MS = 700;

export const SHEET_MODE_MESSAGE = 'Ahora se trabaja en la hoja; este cambio no se guardó.';

/** «Andy lo cambió antes. Ahora su estado es Reservado.» */
function conflictMessage(lead: LeadDetail, when: 'antes' | 'después'): string {
  const who = lead.events[0]?.userName;
  const now = `Ahora su estado es ${leadStatusName(lead.status)}.`;
  return who ? `${who} lo cambió ${when}. ${now}` : `Este cliente cambió ${when}. ${now}`;
}

function conflictLead(error: unknown): LeadDetail | null {
  if (!(error instanceof HttpErrorResponse) || error.status !== 409) return null;
  const body = error.error as Partial<LeadConflictResponse> | null;
  return body?.error === 'conflict' && body.lead ? body.lead : null;
}

/** La API respondió que no; volver a mandarlo daría lo mismo. */
function isRejected(error: unknown): boolean {
  return error instanceof HttpErrorResponse && [400, 404, 422].includes(error.status);
}

/** Un cambio que se mandó: repetirlo igual usa el mismo id. */
interface Attempt {
  key: string;
  requestId: string;
}

/** Se abrió WhatsApp y falta que el servidor lo sepa. */
interface OpenedChat {
  leadId: string;
  from: LeadStatusId;
  body: LeadWhatsappRequest;
  tries: number;
  /** Quién lo abrió: si la sesión vence y entra otra persona, no se anota a su nombre. */
  by: string | undefined;
}

/** Con la app a la vista, cuántas veces se insiste solo antes de pedir ayuda. */
const OPENED_TRIES = 3;
const OPENED_WAIT_MS = 1500;

/** Cuántas veces se vuelve a mandar una edición que no choca con lo que cambió alguien más. */
const EDIT_TRIES = 3;

/** Como los cambios de estado, pero un conflicto dice qué campos chocaron. */
export type EditOutcome =
  | Exclude<ChangeOutcome, { kind: 'conflict' }>
  | { kind: 'conflict'; lead: LeadDetail; fields: LeadEditField[] };

/** `duplicate`: no se guardó; otros clientes ya tienen ese teléfono. */
export type CreateOutcome =
  | { kind: 'applied'; lead: LeadDetail }
  | { kind: 'duplicate'; matches: LeadListItem[] }
  | { kind: 'invalid_phone' | 'sheet_mode' | 'failed' | 'rejected' | 'ignored' };

/** `changed`: los grupos ya no son los que se vieron; no cambió nadie. */
export type GroupsOutcome =
  | { kind: 'changed'; groups: WaitingGroup[] }
  | { kind: 'applied' | 'sheet_mode' | 'failed' | 'rejected' | 'ignored' };

/** El código de error de la API, si lo trae. */
function errorBody(error: unknown): { error?: unknown } | null {
  return error instanceof HttpErrorResponse ? (error.error as { error?: unknown } | null) : null;
}

/** Cambios de estado, Deshacer, WhatsApp, edición y alta (docs/diseno.md, Detalle a Agregar cliente). */
@Injectable({ providedIn: 'root' })
export class LeadChanges {
  private readonly api = inject(LeadsApi);
  private readonly toast = inject(ToastService);
  private readonly auth = inject(AuthService);
  private readonly connection = inject(ConnectionService);

  readonly changed = new Subject<LeadChange>();
  /** Cambiaron varios a la vez: la lista y el detalle vuelven a pedir lo suyo. */
  readonly groupsChanged = new Subject<void>();
  readonly busy = signal(false);
  private settledAt = 0;
  /** El último intento que no se sabe si llegó: repetirlo igual usa el mismo id. */
  private unsure: Attempt | null = null;
  private readonly openedChats: OpenedChat[] = [];
  private sendingOpened = false;

  constructor() {
    onReturnToApp(() => {
      for (const chat of this.openedChats) chat.tries = 0;
      void this.sendOpened();
    });
  }

  /** false mientras se guarda un cambio o si el botón acaba de cambiar bajo el dedo. */
  ready(): boolean {
    return !this.busy() && performance.now() >= this.settledAt;
  }

  apply(
    lead: LeadDetail,
    action: LeadAction,
    extra: Pick<LeadActionRequest, 'reservedOn' | 'lostReason'> = {},
  ): Promise<ChangeOutcome> {
    const change = { version: lead.version, action, ...extra };
    return this.write(
      lead,
      action,
      change,
      (requestId) => this.api.change(lead.id, { requestId, ...change }),
      (after, requestId) => {
        this.offerUndo(after, requestId, action === 'reopened' ? 'Regresó' : 'Pasó');
      },
    );
  }

  /**
   * Edita al cliente. `base` es lo que había cuando se empezó a editar: si alguien más cambió otra
   * cosa, se manda de nuevo con la versión actual; si cambió lo mismo, es un conflicto y no se
   * guarda. Lo que ya está como se pide no se manda.
   */
  async edit(
    lead: LeadDetail,
    base: Partial<LeadEdits>,
    edits: Partial<LeadEdits>,
    message: string,
  ): Promise<EditOutcome> {
    let now = lead;
    for (let tries = 0; tries < EDIT_TRIES; tries++) {
      const values = editableValues(now);
      const fields = LEAD_EDIT_FIELDS.filter((f) => f in edits && edits[f] !== values[f]);
      const clash = fields.filter((f) => values[f] !== base[f]);
      if (clash.length) return { kind: 'conflict', lead: now, fields: clash };
      const change = {
        version: now.version,
        changes: Object.fromEntries(fields.map((f) => [f, edits[f]])) as Partial<LeadEdits>,
      };
      const done = () => {
        // Reemplaza a «Deshacer»: después de editar, el cambio de estado ya no se deshace.
        this.toast.show({ message });
      };
      if (fields.length === 0) {
        done();
        return { kind: 'applied' };
      }
      const outcome = await this.write(
        now,
        null,
        change,
        (requestId) => this.api.edit(lead.id, { requestId, ...change }),
        done,
        // El botón no cambia bajo el dedo: no hay segundo toque que ignorar.
        { settles: false },
      );
      if (outcome.kind !== 'conflict') return outcome;
      now = outcome.lead;
    }
    return { kind: 'failed' };
  }

  /** «Ya abrió» para grupos completos: pasan todos a Por cotizar, o nadie. */
  async openGroups(groups: string[], expected: number): Promise<GroupsOutcome> {
    if (this.busy()) return { kind: 'ignored' };
    const key = JSON.stringify([groups, expected]);
    const attempt: Attempt =
      this.unsure?.key === key ? this.unsure : { key, requestId: crypto.randomUUID() };
    const { requestId } = attempt;
    this.busy.set(true);
    try {
      const { moved } = await this.api.openGroups({ requestId, groups, expected });
      this.unsure = null;
      this.settledAt = performance.now() + SETTLE_MS;
      this.groupsChanged.next();
      const undo = { requestId: crypto.randomUUID(), openedId: requestId };
      this.toast.show({
        message: `${clientsLabel(moved)} ${moved === 1 ? 'pasó' : 'pasaron'} a Por cotizar`,
        action: { label: 'Deshacer', run: () => void this.undoGroups(undo) },
      });
      return { kind: 'applied' };
    } catch (error) {
      const answer = errorBody(error);
      if (answer?.error === 'groups_changed') {
        this.unsure = null;
        this.groupsChanged.next();
        return { kind: 'changed', groups: (answer as GroupsChangedResponse).groups };
      }
      if (isSheetModeError(error)) return { kind: 'sheet_mode' };
      if (isRejected(error)) return { kind: 'rejected' };
      this.unsure = attempt;
      return { kind: 'failed' };
    } finally {
      this.busy.set(false);
    }
  }

  private async undoGroups(undo: { requestId: string; openedId: string }): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.toast.clear();
    try {
      const { restored, kept } = await this.api.undoGroups(undo);
      this.groupsChanged.next();
      const back = `${clientsLabel(restored)} ${restored === 1 ? 'regresó' : 'regresaron'} a En espera`;
      this.toast.show({
        message: kept
          ? `${back}. ${clientsLabel(kept)} ${kept === 1 ? 'cambió' : 'cambiaron'} después y no se ${kept === 1 ? 'tocó' : 'tocaron'}.`
          : back,
      });
    } catch (error) {
      if (isSheetModeError(error)) this.toast.show({ message: SHEET_MODE_MESSAGE });
      else if (isRejected(error)) {
        this.toast.show({ message: 'Este cambio ya no se puede deshacer.' });
      } else {
        this.toast.show(
          {
            message: 'No se pudo deshacer.',
            action: { label: 'Reintentar', run: () => void this.undoGroups(undo) },
          },
          { sticky: true },
        );
      }
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * Agrega a un cliente. Si un intento anterior sí llegó y después se corrigió algo, la API
   * responde con el que ya existe y aquí se le pone lo último que se escribió.
   */
  async create(body: LeadCreateRequest): Promise<CreateOutcome> {
    if (this.busy()) return { kind: 'ignored' };
    this.busy.set(true);
    try {
      let { lead } = await this.api.create(body);
      const now = editableValues(lead);
      const late = LEAD_FIELDS.filter((f: LeadField) => (body.lead[f] ?? null) !== now[f]);
      if (late.length) {
        const changes = Object.fromEntries(
          late.map((f) => [f, body.lead[f] ?? null]),
        ) as Partial<LeadEdits>;
        const edit = { requestId: crypto.randomUUID(), version: lead.version, changes };
        ({ lead } = await this.api.edit(lead.id, edit));
      }
      // Debajo del dedo queda la barra de acciones del cliente nuevo.
      this.settledAt = performance.now() + SETTLE_MS;
      this.publish({ lead, from: lead.status, action: null });
      this.toast.show({ message: 'Cliente agregado' });
      return { kind: 'applied', lead };
    } catch (error) {
      if (isSheetModeError(error)) return { kind: 'sheet_mode' };
      const answer = errorBody(error);
      if (answer?.error === 'duplicate_phone') {
        return { kind: 'duplicate', matches: (answer as LeadDuplicateResponse).matches };
      }
      if (answer?.error === 'invalid_phone') return { kind: 'invalid_phone' };
      return { kind: isRejected(error) ? 'rejected' : 'failed' };
    } finally {
      this.busy.set(false);
    }
  }

  /** `rejected`: no es un teléfono al que se pueda escribir. */
  correctPhone(lead: LeadDetail, phone: string): Promise<ChangeOutcome> {
    const change = { version: lead.version, phone };
    return this.write(lead, null, change, (requestId) =>
      this.api.correctPhone(lead.id, { requestId, ...change }),
    );
  }

  /**
   * WhatsApp ya se abrió: esto solo lo registra, y desde Nuevo pasa a Contactado. Puede tardar o
   * fallar porque la app queda en segundo plano; lo pendiente se vuelve a mandar al volver o al
   * recuperar la red, con el mismo id.
   */
  whatsappOpened(lead: LeadDetail, template: TemplateId, edited: boolean): void {
    this.openedChats.push({
      leadId: lead.id,
      from: lead.status,
      body: { requestId: crypto.randomUUID(), template, edited },
      tries: 0,
      by: this.auth.user()?.name,
    });
    void this.sendOpened();
  }

  /** Al cerrar sesión. */
  clear(): void {
    this.unsure = null;
    this.openedChats.length = 0;
    this.toast.clear();
  }

  private async write(
    lead: LeadDetail,
    action: LeadAction | null,
    change: object,
    send: (requestId: string) => Promise<LeadChangeResponse>,
    applied?: (after: LeadDetail, requestId: string) => void,
    { settles = true } = {},
  ): Promise<ChangeOutcome> {
    if (settles ? !this.ready() : this.busy()) return { kind: 'ignored' };
    const key = JSON.stringify([lead.id, change]);
    const attempt: Attempt =
      this.unsure?.key === key ? this.unsure : { key, requestId: crypto.randomUUID() };
    this.busy.set(true);
    try {
      const { lead: after } = await send(attempt.requestId);
      this.unsure = null;
      if (settles) this.settledAt = performance.now() + SETTLE_MS;
      this.publish({ lead: after, from: lead.status, action });
      applied?.(after, attempt.requestId);
      return { kind: 'applied' };
    } catch (error) {
      const current = conflictLead(error);
      if (current) {
        this.unsure = null;
        this.publish({ lead: current, from: lead.status, action: null });
        return {
          kind: 'conflict',
          message: conflictMessage(current, 'antes'),
          version: current.version,
          lead: current,
        };
      }
      if (isSheetModeError(error)) return { kind: 'sheet_mode' };
      if (isRejected(error)) return { kind: 'rejected' };
      this.unsure = attempt;
      return { kind: 'failed' };
    } finally {
      this.busy.set(false);
    }
  }

  private offerUndo(after: LeadDetail, eventId: string, verb: 'Pasó' | 'Regresó'): void {
    const undo = { leadId: after.id, eventId, from: after.status };
    this.toast.show({
      message: `${verb} a ${leadStatusName(after.status)}`,
      action: {
        label: 'Deshacer',
        run: () => void this.undo({ ...undo, requestId: crypto.randomUUID() }),
      },
    });
  }

  /** Manda lo pendiente en orden, uno a la vez. */
  private async sendOpened(): Promise<void> {
    if (this.sendingOpened) return;
    this.sendingOpened = true;
    try {
      for (let chat = this.openedChats[0]; chat; chat = this.openedChats[0]) {
        const user = this.auth.user()?.name;
        if (chat.by !== user) {
          // Sin sesión se espera a saber quién entra.
          if (user === undefined) return;
          this.openedChats.shift();
          continue;
        }
        if (!(await this.sendOne(chat))) return;
        // Al cerrar sesión la lista se vacía a la mitad.
        if (this.openedChats[0] === chat) this.openedChats.shift();
      }
    } finally {
      this.sendingOpened = false;
    }
  }

  /** false: sigue pendiente. */
  private async sendOne(chat: OpenedChat): Promise<boolean> {
    // Mientras pasa a Contactado, la barra espera: otro cambio iría con la versión anterior y la API
    // respondería que alguien lo cambió antes.
    const blocks = chat.from === 'nuevo' && !this.busy();
    if (blocks) this.busy.set(true);
    try {
      const { lead } = await this.api.whatsappOpened(chat.leadId, chat.body);
      if (this.openedChats[0] !== chat) return true;
      const moved = lead.status !== chat.from;
      if (moved) this.settledAt = performance.now() + SETTLE_MS;
      this.publish({ lead, from: chat.from, action: null });
      const last = lead.events[0];
      // Si después alguien lo cambió, ya no hay nada que deshacer aquí.
      if (last?.id === chat.body.requestId && last.type === 'status_changed') {
        this.offerUndo(lead, chat.body.requestId, 'Pasó');
      } else if (this.toast.current()?.action?.label !== 'Deshacer') {
        // Si llega tarde, no tapa el Deshacer de otro cambio.
        this.toast.show({ message: 'Quedó en el historial' });
      }
      return true;
    } catch (error) {
      if (this.openedChats[0] !== chat) return true;
      if (isSheetModeError(error)) {
        this.toast.show({ message: SHEET_MODE_MESSAGE });
        return true;
      }
      if (isRejected(error)) {
        this.toast.show({ message: 'No se pudo anotar en el historial.' });
        return true;
      }
      this.retryOpened(chat);
      return false;
    } finally {
      if (blocks) this.busy.set(false);
    }
  }

  private retryOpened(chat: OpenedChat): void {
    chat.tries++;
    // En segundo plano o sin red, lo despierta onReturnToApp.
    if (document.visibilityState === 'hidden' || !this.connection.online()) return;
    if (chat.tries < OPENED_TRIES) {
      setTimeout(() => void this.sendOpened(), OPENED_WAIT_MS);
      return;
    }
    this.toast.show(
      {
        message: 'Falta anotar que abriste WhatsApp.',
        action: {
          label: 'Reintentar',
          run: () => {
            this.toast.clear();
            void this.sendOpened();
          },
        },
      },
      { sticky: true },
    );
  }

  private async undo(change: {
    leadId: string;
    eventId: string;
    requestId: string;
    from: LeadStatusId;
  }): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.toast.clear();
    const { leadId, eventId, requestId, from } = change;
    try {
      const { lead } = await this.api.undo(leadId, { requestId, eventId });
      this.settledAt = performance.now() + SETTLE_MS;
      this.publish({ lead, from, action: null });
      this.toast.show({ message: `Regresó a ${leadStatusName(lead.status)}` });
    } catch (error) {
      const current = conflictLead(error);
      if (current) {
        this.publish({ lead: current, from, action: null });
        this.toast.show({ message: conflictMessage(current, 'después') });
      } else if (isSheetModeError(error)) {
        this.toast.show({ message: SHEET_MODE_MESSAGE });
      } else if (isRejected(error)) {
        this.toast.show({ message: 'Este cambio ya no se puede deshacer.' });
      } else {
        // Se queda hasta que se toque: con mala señal, 7 s no alcanzan.
        this.toast.show(
          {
            message: 'No se pudo deshacer.',
            action: { label: 'Reintentar', run: () => void this.undo(change) },
          },
          { sticky: true },
        );
      }
    } finally {
      this.busy.set(false);
    }
  }

  private publish(change: LeadChange): void {
    this.api.remember(change.lead);
    this.changed.next(change);
  }
}
