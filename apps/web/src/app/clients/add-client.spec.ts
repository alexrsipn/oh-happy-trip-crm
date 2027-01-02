// Fase 2, tarea 7: «+», teléfonos repetidos y otros registros en el detalle. Datos inventados.

import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { SwUpdate } from '@angular/service-worker';
import type { LeadCreateRequest, LeadDetail, LeadListItem } from '@oht/shared';
import { EMPTY } from 'rxjs';
import { routes } from '../app.routes';
import { workModeInterceptor } from '../mode/work-mode.service';
import { ToastService } from '../ui/toast.service';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const ITEM: LeadListItem = {
  id: 'tally_ya_estaba',
  name: 'Mariana Torres',
  destination: 'Disney World, FL',
  startDate: null,
  endDate: null,
  partySize: 5,
  status: 'contactado',
  statusChangedAt: '2026-12-28T15:00:00.000Z',
  nextContactOn: null,
  createdAt: '2026-12-28T15:00:00.000Z',
  unread: false,
};

function lead(more: Partial<LeadDetail> = {}): LeadDetail {
  return {
    ...ITEM,
    id: 'manual_prueba',
    name: 'Paola Inventada',
    destination: null,
    partySize: null,
    status: 'nuevo',
    phone: '55 5555 0199',
    phoneE164: '+525555550199',
    email: null,
    budget: null,
    channel: null,
    priority: null,
    notes: '',
    lostReason: null,
    reservedOn: null,
    version: 1,
    missingFields: [],
    samePhone: [],
    answers: [],
    events: [],
    ...more,
  };
}

describe('agregar cliente (fase 2, tarea 7)', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  let clock = 0;

  beforeEach(() => {
    clock = 10_000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    vi.stubGlobal('confirm', () => true);
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        provideHttpClient(withInterceptors([workModeInterceptor])),
        provideHttpClientTesting(),
        { provide: SwUpdate, useValue: { isEnabled: false, versionUpdates: EMPTY } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    TestBed.inject(ToastService).clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    http.verify();
  });

  const root = () => harness.fixture.nativeElement as HTMLElement;
  const sheet = () => root().querySelector<HTMLDialogElement>('oht-add-client dialog[open]');
  const expectCreate = () => http.expectOne((r) => r.method === 'POST' && r.url === '/api/leads');
  const body = (r: TestRequest) => r.request.body as LeadCreateRequest;

  async function render() {
    await settle();
    harness.detectChanges();
    await settle();
    harness.detectChanges();
  }

  /** Lo que piden Hoy, la lista y el detalle al cargar o refrescarse. */
  async function flushReads(detail: LeadDetail) {
    for (let i = 0; i < 3; i++) {
      for (const r of http.match((q) => q.method === 'GET')) {
        if (r.request.url === '/api/leads') r.flush({ items: [], nextCursor: null });
        else if (r.request.url === '/api/leads/summary')
          r.flush({
            total: 0,
            followUps: 0,
            counts: {
              nuevo: 0,
              contactado: 0,
              por_cotizar: 0,
              cotizacion_enviada: 0,
              reservado: 0,
              en_espera: 0,
              perdido: 0,
            },
          });
        else if (r.request.url === '/api/templates') r.flush({ templates: [] });
        else r.flush(detail);
      }
      await render();
    }
  }

  async function open(mode: 'hoja' | 'app' = 'app', url = '/', detail = lead()) {
    harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl(url);
    await settle();
    http.expectOne('/api/auth/me').flush({ name: 'Persona de Prueba', role: 'owner' });
    await navigation;
    http.expectOne('/api/work-mode').flush({ mode });
    await flushReads(detail);
  }

  function plus(): HTMLButtonElement {
    const button = root().querySelector<HTMLButtonElement>('[aria-label="Agregar cliente"]');
    if (!button) throw new Error('No hay «+»');
    return button;
  }

  function type(field: string, value: string) {
    const input = root().querySelector<HTMLInputElement>(`#alta-${field}`);
    if (!input) throw new Error(`No hay campo ${field}`);
    input.value = value;
    input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input'));
    harness.detectChanges();
  }

  const submitButton = () => sheet()?.querySelector<HTMLButtonElement>('button[type=submit]');
  function submit() {
    submitButton()?.click();
    harness.detectChanges();
  }

  function fill() {
    plus().click();
    harness.detectChanges();
    type('name', ' Paola Inventada ');
    type('phone', '55 5555 0199');
  }

  it('con nombre y teléfono, dos toques mandan una petición y abre al cliente', async () => {
    await open();
    fill();
    submit();
    submit();
    const request = expectCreate();
    expect(body(request)).toMatchObject({
      lead: { name: 'Paola Inventada', phone: '55 5555 0199' },
      allowDuplicate: false,
    });
    expect(Object.keys(body(request).lead)).toEqual(['name', 'phone']);
    request.flush({ lead: lead() }, { status: 201, statusText: 'Created' });
    await render();
    await flushReads(lead());
    expect(sheet()).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/clientes/manual_prueba');
    expect(TestBed.inject(ToastService).current()?.message).toBe('Cliente agregado');
  });

  it('señala lo que falta, y abre los detalles si el error está ahí', async () => {
    await open();
    plus().click();
    harness.detectChanges();
    submit();
    expect(sheet()?.querySelectorAll('[aria-invalid="true"]')).toHaveLength(2);
    type('name', 'Paola');
    type('phone', '123');
    type('party_size', '0');
    submit();
    await render();
    expect(sheet()?.querySelector('details')?.open).toBe(true);
    type('party_size', '');
    submit();
    expectCreate().flush({ error: 'invalid_phone' }, { status: 422, statusText: 'x' });
    await render();
    expect(root().querySelector('#alta-phone-error')?.textContent).toContain('10 dígitos');
  });

  it('un reintento usa el mismo id; lo corregido antes de reintentar se guarda', async () => {
    await open();
    fill();
    submit();
    const first = expectCreate();
    first.error(new ProgressEvent('error'));
    await render();
    expect(sheet()?.textContent).toContain('no se agrega dos veces');
    expect(submitButton()?.textContent.trim()).toBe('Reintentar');
    type('name', 'Paola Corregida');
    submit();
    const again = expectCreate();
    expect(body(again).requestId).toBe(body(first).requestId);
    // El primero sí había llegado.
    again.flush({ lead: lead() });
    await render();
    const edit = http.expectOne((r) => r.method === 'PATCH');
    expect(edit.request.url).toBe('/api/leads/manual_prueba');
    expect(edit.request.body).toMatchObject({ version: 1, changes: { name: 'Paola Corregida' } });
    const after = lead({ name: 'Paola Corregida', version: 2 });
    edit.flush({ lead: after });
    await render();
    await flushReads(after);
    expect(root().querySelector('.cabeza h1')?.textContent).toBe('Paola Corregida');
  });

  it('con el teléfono repetido avisa; un segundo toque seguido no lo confirma', async () => {
    await open();
    fill();
    submit();
    const first = expectCreate();
    first.flush(
      { error: 'duplicate_phone', matches: [ITEM] },
      { status: 409, statusText: 'Conflict' },
    );
    await render();
    const link = sheet()?.querySelector('oht-lead-row a');
    expect(link?.getAttribute('href')).toBe('/clientes/tally_ya_estaba');
    expect(link?.textContent).toContain('Contactado.');
    expect(submitButton()?.textContent.trim()).toBe('Agregar de todos modos');
    submit();
    http.expectNone((r) => r.method === 'POST');

    clock += 1000;
    submit();
    const again = expectCreate();
    expect(body(again)).toMatchObject({
      requestId: body(first).requestId,
      allowDuplicate: true,
    });
    again.flush({ lead: lead() });
    await render();
    await flushReads(lead());
  });

  it('cambiar el teléfono quita el aviso y se compara de nuevo', async () => {
    await open();
    fill();
    submit();
    expectCreate().flush(
      { error: 'duplicate_phone', matches: [ITEM] },
      { status: 409, statusText: 'Conflict' },
    );
    await render();
    type('phone', '55 5555 0200');
    expect(sheet()?.querySelector('oht-lead-row')).toBeNull();
    submit();
    const again = expectCreate();
    expect(body(again).allowDuplicate).toBe(false);
    again.flush({ lead: lead({ phone: '55 5555 0200' }) });
    await render();
    await flushReads(lead());
  });

  it('si el modo pasa a hoja, lo escrito se queda a la vista y «+» se va', async () => {
    await open();
    fill();
    submit();
    expectCreate().flush({ error: 'sheet_mode' }, { status: 409, statusText: 'Conflict' });
    await render();
    expect(sheet()?.textContent).toContain('Ahora se trabaja en la hoja');
    expect(root().querySelector<HTMLInputElement>('#alta-name')?.value).toBe(' Paola Inventada ');
    expect(submitButton()).toBeNull();
    expect(root().querySelector('[aria-label="Agregar cliente"]')).toBeNull();
  });

  it('cerrar con algo escrito pregunta; al abrir de nuevo empieza vacía', async () => {
    await open();
    fill();
    const cancel = () => sheet()?.querySelector<HTMLButtonElement>('button.secundario')?.click();
    vi.stubGlobal('confirm', () => false);
    cancel();
    expect(sheet()).not.toBeNull();
    vi.stubGlobal('confirm', () => true);
    cancel();
    expect(sheet()).toBeNull();
    plus().click();
    harness.detectChanges();
    expect(root().querySelector<HTMLInputElement>('#alta-name')?.value).toBe('');
  });

  it.each(['app', 'hoja'] as const)('modo %s: otros registros y «+»', async (mode) => {
    const url = '/clientes/manual_prueba';
    await open(mode, url, lead({ samePhone: [ITEM] }));
    const detail = root().querySelector('oht-lead-detail-page');
    const shown = mode === 'app';
    expect(detail?.textContent.includes('Otros registros con este teléfono')).toBe(shown);
    expect(!!detail?.querySelector('oht-lead-row a[href="/clientes/tally_ya_estaba"]')).toBe(shown);
    expect(!!root().querySelector('[aria-label="Agregar cliente"]')).toBe(shown);
  });
});
