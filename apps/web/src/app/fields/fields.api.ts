import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AlertsResponse,
  AssignFieldRequest,
  AssignFieldResponse,
  FormQuestionsResponse,
  ReprocessRequest,
  ReprocessResponse,
} from '@oht/shared';
import { firstValueFrom } from 'rxjs';

/** /api/admin/*: pantalla «Campos», solo admin. */
@Injectable({ providedIn: 'root' })
export class FieldsApi {
  private readonly http = inject(HttpClient);

  questions(): Promise<FormQuestionsResponse> {
    return firstValueFrom(this.http.get<FormQuestionsResponse>('/api/admin/questions'));
  }

  assign(formId: string, key: string, body: AssignFieldRequest): Promise<AssignFieldResponse> {
    const path = `/api/admin/questions/${encodeURIComponent(formId)}/${encodeURIComponent(key)}`;
    return firstValueFrom(this.http.put<AssignFieldResponse>(path, body));
  }

  reprocess(body: ReprocessRequest): Promise<ReprocessResponse> {
    return firstValueFrom(this.http.post<ReprocessResponse>('/api/admin/reprocess', body));
  }

  alerts(): Promise<AlertsResponse> {
    return firstValueFrom(this.http.get<AlertsResponse>('/api/admin/alerts'));
  }

  resolve(id: string): Promise<void> {
    return firstValueFrom(
      this.http.post<null>(`/api/admin/alerts/${encodeURIComponent(id)}/resolve`, null),
    ).then(() => undefined);
  }
}
