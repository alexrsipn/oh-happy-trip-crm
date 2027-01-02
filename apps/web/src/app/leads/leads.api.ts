import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import {
  type GroupsOpenedRequest,
  type GroupsOpenedResponse,
  type GroupsUndoRequest,
  type GroupsUndoResponse,
  LEAD_FILTER_KEYS,
  type LeadFilters,
} from '@oht/shared';
import type {
  LeadActionRequest,
  LeadChangeResponse,
  LeadCreateRequest,
  LeadEditRequest,
  LeadDetail,
  LeadListItem,
  LeadListResponse,
  LeadStatusId,
  LeadSummary,
  LeadPhoneRequest,
  LeadUndoRequest,
  LeadWhatsappRequest,
} from '@oht/shared';
import { firstValueFrom } from 'rxjs';

/** Los atrasados y los de hoy, de cualquier estado menos Perdido (docs/diseno.md, Hoy). */
export const FOLLOW_UP = 'volver_a_escribir';

/** Los filtros de Clientes, como van en la dirección (?estado=). */
export type LeadFilter = LeadStatusId | typeof FOLLOW_UP;

export interface LeadListQuery {
  status?: LeadFilter | null;
  q?: string;
  cursor?: string | null;
  limit?: number;
  filters?: LeadFilters;
  /** Los más recientes primero, aunque la lista de ese estado vaya al revés. */
  recent?: boolean;
}

function withFilters(params: HttpParams, filters: LeadFilters = {}): HttpParams {
  return LEAD_FILTER_KEYS.reduce((all, key) => {
    const value = filters[key];
    return value === undefined ? all : all.set(key, value);
  }, params);
}

/** /api/leads/*. Guarda los renglones vistos para que el detalle abra sin esperar. */
@Injectable({ providedIn: 'root' })
export class LeadsApi {
  private readonly http = inject(HttpClient);
  private readonly seen = new Map<string, LeadListItem>();
  /**
   * Abiertos en esta sesión de la app. Los renglones ya cargados dejan de marcarse sin volver a
   * pedir la lista; la siguiente respuesta de la API ya los trae abiertos.
   */
  readonly opened = signal<ReadonlySet<string>>(new Set());

  async list(query: LeadListQuery = {}): Promise<LeadListResponse> {
    let params = withFilters(new HttpParams(), query.filters);
    if (query.recent) params = params.set('order', 'recent');
    if (query.status === FOLLOW_UP) params = params.set('followUp', '1');
    else if (query.status) params = params.set('status', query.status);
    if (query.q?.trim()) params = params.set('q', query.q.trim());
    if (query.cursor) params = params.set('cursor', query.cursor);
    if (query.limit) params = params.set('limit', String(query.limit));
    const page = await firstValueFrom(this.http.get<LeadListResponse>('/api/leads', { params }));
    for (const item of page.items) this.seen.set(item.id, item);
    return page;
  }

  /** Conteos por estado; con búsqueda o filtros, solo de los que coinciden. */
  summary(q = '', filters: LeadFilters = {}): Promise<LeadSummary> {
    let params = withFilters(new HttpParams(), filters);
    if (q.trim()) params = params.set('q', q.trim());
    return firstValueFrom(this.http.get<LeadSummary>('/api/leads/summary', { params }));
  }

  /**
   * Agrega a mano. Repetir el mismo `requestId` no agrega a otro. Con límite de tiempo: con mala
   * señal, es mejor poder reintentar que esperar sin saber.
   */
  create(body: LeadCreateRequest): Promise<LeadChangeResponse> {
    return firstValueFrom(
      this.http.post<LeadChangeResponse>('/api/leads', body, { timeout: 15_000 }),
    );
  }

  detail(id: string): Promise<LeadDetail> {
    return firstValueFrom(this.http.get<LeadDetail>(`/api/leads/${encodeURIComponent(id)}`));
  }

  /** Cambia el estado. Repetir el mismo `requestId` no repite el cambio. */
  change(id: string, body: LeadActionRequest): Promise<LeadChangeResponse> {
    return firstValueFrom(
      this.http.post<LeadChangeResponse>(`/api/leads/${encodeURIComponent(id)}/actions`, body),
    );
  }

  /** «Ya abrió» para grupos de En espera. */
  openGroups(body: GroupsOpenedRequest): Promise<GroupsOpenedResponse> {
    return firstValueFrom(
      this.http.post<GroupsOpenedResponse>('/api/leads/waiting/opened', body, { timeout: 15_000 }),
    );
  }

  undoGroups(body: GroupsUndoRequest): Promise<GroupsUndoResponse> {
    return firstValueFrom(this.http.post<GroupsUndoResponse>('/api/leads/waiting/undo', body));
  }

  undo(id: string, body: LeadUndoRequest): Promise<LeadChangeResponse> {
    return firstValueFrom(
      this.http.post<LeadChangeResponse>(`/api/leads/${encodeURIComponent(id)}/undo`, body),
    );
  }

  /**
   * Se abrió WhatsApp. `keepalive`: la petición sigue aunque el teléfono ya esté en la otra app.
   * Con límite de tiempo, para que una que quedó colgada se pueda repetir al volver.
   */
  whatsappOpened(id: string, body: LeadWhatsappRequest): Promise<LeadChangeResponse> {
    return firstValueFrom(
      this.http.post<LeadChangeResponse>(`/api/leads/${encodeURIComponent(id)}/whatsapp`, body, {
        keepalive: true,
        timeout: 10_000,
      }),
    );
  }

  edit(id: string, body: LeadEditRequest): Promise<LeadChangeResponse> {
    return firstValueFrom(
      this.http.patch<LeadChangeResponse>(`/api/leads/${encodeURIComponent(id)}`, body),
    );
  }

  correctPhone(id: string, body: LeadPhoneRequest): Promise<LeadChangeResponse> {
    return firstValueFrom(
      this.http.put<LeadChangeResponse>(`/api/leads/${encodeURIComponent(id)}/phone`, body),
    );
  }

  /** El renglón de un cliente que acaba de cambiar, para que el detalle abra al día. */
  remember(lead: LeadListItem): void {
    this.seen.set(lead.id, lead);
  }

  /** Lo marca como abierto solo para quien entró (docs/diseno.md, Clientes). */
  async markRead(id: string): Promise<void> {
    await firstValueFrom(this.http.post(`/api/leads/${encodeURIComponent(id)}/read`, {}));
    this.opened.update((ids) => new Set(ids).add(id));
  }

  /** Sin abrir para quien entró, contando lo que abrió en esta sesión. */
  isUnread(lead: LeadListItem): boolean {
    return lead.unread && !this.opened().has(lead.id);
  }

  /** El renglón que ya trajo la lista, si existe. */
  cached(id: string): LeadListItem | undefined {
    return this.seen.get(id);
  }

  /** Al cerrar sesión no queda nada de la persona anterior en memoria. */
  clear(): void {
    this.seen.clear();
    this.opened.set(new Set());
  }
}
