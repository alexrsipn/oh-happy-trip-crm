import { HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import {
  leadStatusName,
  type LeadAction,
  type LeadActionRequest,
  type LeadConflictResponse,
  type LeadDetail,
  type LeadStatusId,
} from '@oht/shared';
import { Subject } from 'rxjs';
import { isSheetModeError } from '../mode/work-mode.service';
import { ToastService } from '../ui/toast.service';
import { LeadsApi } from './leads.api';

/** Un cliente cambió aquí mismo; lo escuchan la lista y el detalle. */
export interface LeadChange {
  lead: LeadDetail;
  from: LeadStatusId;
  /** El cambio que lo causó; null si fue Deshacer o si se trae lo que cambió otra persona. */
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
  | { kind: 'conflict'; message: string; version: number }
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

interface Attempt {
  leadId: string;
  body: LeadActionRequest;
}

/** Cambios de estado y Deshacer (docs/diseno.md, Detalle). */
@Injectable({ providedIn: 'root' })
export class LeadChanges {
  private readonly api = inject(LeadsApi);
  private readonly toast = inject(ToastService);

  readonly changed = new Subject<LeadChange>();
  readonly busy = signal(false);
  private settledAt = 0;
  /** El último intento que no se sabe si llegó: repetirlo igual usa el mismo id. */
  private unsure: Attempt | null = null;

  /** false mientras se guarda un cambio o si el botón acaba de cambiar bajo el dedo. */
  ready(): boolean {
    return !this.busy() && performance.now() >= this.settledAt;
  }

  async apply(
    lead: LeadDetail,
    action: LeadAction,
    extra: Pick<LeadActionRequest, 'reservedOn' | 'lostReason'> = {},
  ): Promise<ChangeOutcome> {
    if (!this.ready()) return { kind: 'ignored' };
    const attempt = this.attempt(lead, { version: lead.version, action, ...extra });
    this.busy.set(true);
    try {
      const { lead: after } = await this.api.change(lead.id, attempt.body);
      this.unsure = null;
      this.settledAt = performance.now() + SETTLE_MS;
      this.publish({ lead: after, from: lead.status, action });
      const verb = action === 'reopened' ? 'Regresó' : 'Pasó';
      const undo = { leadId: lead.id, eventId: attempt.body.requestId, from: after.status };
      this.toast.show({
        message: `${verb} a ${leadStatusName(after.status)}`,
        action: {
          label: 'Deshacer',
          run: () => void this.undo({ ...undo, requestId: crypto.randomUUID() }),
        },
      });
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

  /** Al cerrar sesión. */
  clear(): void {
    this.unsure = null;
    this.toast.clear();
  }

  private attempt(lead: LeadDetail, change: Omit<LeadActionRequest, 'requestId'>): Attempt {
    const last = this.unsure;
    if (last?.leadId === lead.id) {
      const same: LeadActionRequest = { requestId: last.body.requestId, ...change };
      if (
        same.version === last.body.version &&
        same.action === last.body.action &&
        same.reservedOn === last.body.reservedOn &&
        same.lostReason === last.body.lostReason
      ) {
        return last;
      }
    }
    return { leadId: lead.id, body: { requestId: crypto.randomUUID(), ...change } };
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
