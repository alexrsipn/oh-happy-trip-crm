import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import type {
  MessageTemplate,
  TemplateConflictResponse,
  TemplatesResponse,
  TemplateUpdateRequest,
  TemplateUpdateResponse,
} from '@oht/shared';
import { firstValueFrom } from 'rxjs';

/** Las plantillas casi nunca cambian: no hace falta pedirlas con cada cliente que se abre. */
const FRESH_MS = 5 * 60_000;

/**
 * /api/templates. Se piden al abrir un cliente y se quedan en memoria: así la hoja de WhatsApp
 * abre sin esperar, también sin red.
 */
@Injectable({ providedIn: 'root' })
export class TemplatesService {
  private readonly http = inject(HttpClient);
  readonly templates = signal<readonly MessageTemplate[] | null>(null);
  readonly failed = signal(false);
  private loadedAt: number | null = null;
  private loading = false;

  /** Las pide si no están o si ya tienen tiempo; `force`, siempre. */
  async load({ force = false } = {}): Promise<void> {
    const fresh = this.loadedAt !== null && performance.now() - this.loadedAt < FRESH_MS;
    if (this.loading || (fresh && !force)) return;
    this.loading = true;
    this.failed.set(false);
    try {
      const { templates } = await firstValueFrom(
        this.http.get<TemplatesResponse>('/api/templates'),
      );
      this.templates.set(templates);
      this.loadedAt = performance.now();
    } catch {
      // Con unas en memoria, se usan esas.
      this.failed.set(this.templates() === null);
    } finally {
      this.loading = false;
    }
  }

  async save(id: string, body: TemplateUpdateRequest): Promise<MessageTemplate> {
    const { template } = await firstValueFrom(
      this.http.put<TemplateUpdateResponse>(`/api/templates/${encodeURIComponent(id)}`, body),
    );
    this.keep(template);
    return template;
  }

  /** Cómo quedó una plantilla, guardada aquí o en otro dispositivo. */
  keep(template: MessageTemplate): void {
    this.templates.update((all) => all?.map((t) => (t.id === template.id ? template : t)) ?? null);
  }

  /** Al cerrar sesión. */
  clear(): void {
    this.templates.set(null);
    this.failed.set(false);
    this.loadedAt = null;
  }
}

/** La plantilla como está ahora, si el 409 fue porque alguien la cambió antes. */
export function templateConflict(error: unknown): MessageTemplate | null {
  if (!(error instanceof HttpErrorResponse) || error.status !== 409) return null;
  const body = error.error as Partial<TemplateConflictResponse> | null;
  return body?.error === 'conflict' && body.template ? body.template : null;
}
