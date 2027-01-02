import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import type {
  AlertsResponse,
  AssignFieldResponse,
  CurrentUser,
  FormQuestionsResponse,
  LeadChangeResponse,
  LeadDetail,
  LeadListResponse,
  LeadSummary,
  ReprocessResponse,
  TemplatesResponse,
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

  it('cambia de estado, deshace y reabre al estado anterior, como la API', async () => {
    const client = http();
    const id = LEADS.find((l) => l.status === 'contactado')?.id ?? '';
    const post = (path: string, body: object) =>
      firstValueFrom(client.post<LeadChangeResponse>(`/api/leads/${id}/${path}`, body));

    const lost = await post('actions', {
      requestId: 'r1',
      version: 1,
      action: 'lost',
      lostReason: 'Presupuesto',
    });
    expect(lost.lead).toMatchObject({ status: 'perdido', lostReason: 'Presupuesto', version: 2 });
    const back = await post('undo', { requestId: 'r2', eventId: 'r1' });
    expect(back.lead).toMatchObject({ status: 'contactado', lostReason: null, version: 3 });
    expect(back.lead.events[0]?.type).toBe('status_undone');

    await post('actions', { requestId: 'r3', version: 3, action: 'lost' });
    const reopened = await post('actions', { requestId: 'r4', version: 4, action: 'reopened' });
    expect(reopened.lead.status).toBe('contactado');
    await expect(
      post('actions', { requestId: 'r5', version: 5, action: 'quoted' }),
    ).rejects.toMatchObject({ status: 422 });
  });

  it('abre WhatsApp, corrige el teléfono y guarda plantillas, como la API', async () => {
    const client = http();
    const nuevo = LEADS.find((l) => l.status === 'nuevo')?.id ?? '';
    const opened = await firstValueFrom(
      client.post<LeadChangeResponse>(`/api/leads/${nuevo}/whatsapp`, {
        requestId: 'w1',
        template: 'confirmar',
        edited: true,
      }),
    );
    expect(opened.lead.status).toBe('contactado');
    expect(opened.lead.events[0]?.whatsapp).toEqual({ template: 'Confirmar datos', edited: true });

    const id = LEADS.find((l) => l.status === 'contactado')?.id ?? '';
    const before = await firstValueFrom(client.get<LeadDetail>(`/api/leads/${id}`));
    expect(before.phoneE164).toBeNull();
    const fixed = await firstValueFrom(
      client.put<LeadChangeResponse>(`/api/leads/${id}/phone`, {
        requestId: 'w2',
        version: 1,
        phone: '55 5555 0199',
      }),
    );
    expect(fixed.lead.phoneE164).toBe('+525555550199');

    await firstValueFrom(
      client.put('/api/templates/apertura', { version: 1, name: 'Otra', body: 'Hola' }),
    );
    const { templates } = await firstValueFrom(client.get<TemplatesResponse>('/api/templates'));
    expect(templates.at(-1)).toEqual({ id: 'apertura', name: 'Otra', body: 'Hola', version: 2 });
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

  it('«Campos»: un nombre propio se ve en las respuestas de un cliente', async () => {
    const client = http();
    const { questions } = await firstValueFrom(
      client.get<FormQuestionsResponse>('/api/admin/questions'),
    );
    const visa = questions.find((q) => q.label.includes('visa'));
    const { items } = await firstValueFrom(client.get<LeadListResponse>('/api/leads'));
    const names = async () =>
      (
        await firstValueFrom(client.get<LeadDetail>(`/api/leads/${items[0]?.id ?? ''}`))
      ).answers.map((a) => a.name);
    expect(await names()).toEqual([null, 'Edades', null]);
    await firstValueFrom(
      client.put(`/api/admin/questions/${visa?.formId ?? ''}/${visa?.key ?? ''}`, {
        field: null,
        customName: 'Tiene visa',
        previous: null,
        previousName: null,
      }),
    );
    expect(await names()).toEqual(['Tiene visa', 'Edades', null]);
  });
});
