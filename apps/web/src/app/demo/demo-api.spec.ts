import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import type {
  AlertsResponse,
  AssignFieldResponse,
  CurrentUser,
  FormQuestionsResponse,
  LeadDetail,
  LeadListResponse,
  LeadSummary,
  ReprocessResponse,
} from '@oht/shared';
import { firstValueFrom } from 'rxjs';
import { DEMO_USER, demoApi, demoLeads } from './demo-api';

const LEADS = demoLeads(300);

function http(): HttpClient {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(withInterceptors([demoApi(LEADS)]))],
  });
  return TestBed.inject(HttpClient);
}

function list(client: HttpClient, params: Record<string, string> = {}): Promise<LeadListResponse> {
  return firstValueFrom(client.get<LeadListResponse>('/api/leads', { params }));
}

describe('modo demo', () => {
  it('entra sin sesión como un usuario inventado', async () => {
    expect(await firstValueFrom(http().get<CurrentUser>('/api/auth/me'))).toEqual(DEMO_USER);
  });

  it('pagina del más reciente al más antiguo, sin repetir', async () => {
    const client = http();
    const first = await list(client);
    expect(first.items).toHaveLength(50);
    expect(first.nextCursor).not.toBeNull();
    const second = await list(client, { cursor: first.nextCursor ?? '' });
    const ids = [...first.items, ...second.items].map((i) => i.id);
    expect(new Set(ids).size).toBe(100);
    const dates = [...first.items, ...second.items].map((i) => i.createdAt);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it('filtra por estado y busca sin acentos, como la API', async () => {
    const client = http();
    const nuevos = await list(client, { status: 'nuevo', limit: '200' });
    expect(nuevos.items.every((i) => i.status === 'nuevo')).toBe(true);

    const accented = LEADS.find((l) => /[áéíóúñ]/i.test(l.name));
    if (!accented) throw new Error('Los datos inventados deberían traer acentos');
    const plain = accented.name
      .split(' ')[1]
      ?.normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toUpperCase();
    const found = await list(client, { q: plain ?? '', limit: '200' });
    expect(found.items.map((i) => i.id)).toContain(accented.id);

    const byPhone = await list(client, { q: '5555-1007' });
    expect(byPhone.items.map((i) => i.id)).toEqual(['fake_000008']);
  });

  it('cuenta por estado y abre el detalle; un id desconocido da 404', async () => {
    const client = http();
    const summary = await firstValueFrom(client.get<LeadSummary>('/api/leads/summary'));
    expect(summary.total).toBe(300);
    expect(Object.values(summary.counts).reduce((a, b) => a + b, 0)).toBe(300);

    const detail = await firstValueFrom(client.get<LeadDetail>('/api/leads/fake_000001'));
    expect(detail.phone).toMatch(/^55 5555 \d{4}$/);
    expect(detail.events[0]?.type).toBe(detail.status === 'nuevo' ? 'created' : 'status_changed');

    await expect(firstValueFrom(client.get('/api/leads/no_existe'))).rejects.toMatchObject({
      status: 404,
    });
  });

  it('no deja salir nada más de /api', async () => {
    await expect(firstValueFrom(http().post('/api/auth/login/options', {}))).rejects.toMatchObject({
      status: 404,
    });
  });

  it('«Campos»: asignar el teléfono cierra su aviso y el reproceso termina por lotes', async () => {
    const client = http();
    const { questions } = await firstValueFrom(
      client.get<FormQuestionsResponse>('/api/admin/questions'),
    );
    const nueva = questions.find((q) => q.field === null && q.type === 'INPUT_PHONE_NUMBER');
    if (!nueva) throw new Error('El demo no trae la pregunta rehecha');
    const path = `/api/admin/questions/${nueva.formId}/${nueva.key}`;

    const saved = await firstValueFrom(
      client.put<AssignFieldResponse>(path, { field: 'phone', previous: null }),
    );
    expect(saved.question.field).toBe('phone');
    await expect(
      firstValueFrom(client.put(path, { field: 'email', previous: null })),
    ).rejects.toMatchObject({ status: 409 });

    let cursor: string | null = null;
    let processed = 0;
    do {
      const batch: ReprocessResponse = await firstValueFrom(
        client.post<ReprocessResponse>('/api/admin/reprocess', {
          formId: nueva.formId,
          field: 'phone',
          cursor,
        }),
      );
      processed += batch.processed;
      cursor = batch.nextCursor;
    } while (cursor);
    expect(processed).toBe(saved.pending);

    const { alerts } = await firstValueFrom(client.get<AlertsResponse>('/api/admin/alerts'));
    expect(alerts.map((a) => a.id)).toEqual(['demo_alerta_destino']);
  });
});
