import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  LeadDetail,
  LeadListItem,
  LeadListResponse,
  LeadStatusId,
  LeadSummary,
} from '@oht/shared';
import { firstValueFrom } from 'rxjs';

export interface LeadListQuery {
  status?: LeadStatusId | null;
  q?: string;
  cursor?: string | null;
  limit?: number;
}

/** /api/leads/*. Guarda los renglones vistos para que el detalle abra sin esperar. */
@Injectable({ providedIn: 'root' })
export class LeadsApi {
  private readonly http = inject(HttpClient);
  private readonly seen = new Map<string, LeadListItem>();

  async list(query: LeadListQuery = {}): Promise<LeadListResponse> {
    let params = new HttpParams();
    if (query.status) params = params.set('status', query.status);
    if (query.q?.trim()) params = params.set('q', query.q.trim());
    if (query.cursor) params = params.set('cursor', query.cursor);
    if (query.limit) params = params.set('limit', String(query.limit));
    const page = await firstValueFrom(this.http.get<LeadListResponse>('/api/leads', { params }));
    for (const item of page.items) this.seen.set(item.id, item);
    return page;
  }

  /** Conteos por estado; con búsqueda, solo de los que coinciden. */
  summary(q = ''): Promise<LeadSummary> {
    let params = new HttpParams();
    if (q.trim()) params = params.set('q', q.trim());
    return firstValueFrom(this.http.get<LeadSummary>('/api/leads/summary', { params }));
  }

  detail(id: string): Promise<LeadDetail> {
    return firstValueFrom(this.http.get<LeadDetail>(`/api/leads/${encodeURIComponent(id)}`));
  }

  /** El renglón que ya trajo la lista, si existe. */
  cached(id: string): LeadListItem | undefined {
    return this.seen.get(id);
  }

  /** Al cerrar sesión no queda nada de la persona anterior en memoria. */
  clear(): void {
    this.seen.clear();
  }
}
