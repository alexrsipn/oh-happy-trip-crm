// Fase 2, tarea 4: barra de acciones, hojas, Deshacer y teléfono con «Copiar». Datos inventados.

import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import type { WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { SwUpdate } from '@angular/service-worker';
import type { LeadDetail, LeadStatusId, MessageTemplate } from '@oht/shared';
import { routes } from '../app.routes';
import { EMPTY } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { LeadChanges } from '../leads/lead-changes';
import { workModeInterceptor } from '../mode/work-mode.service';
import { BottomNotices } from '../pwa/bottom-notices';
import { NoticeLayout } from '../pwa/notice-layout';
import { ToastService } from '../ui/toast.service';
import { LeadDetailPage } from './lead-detail.page';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
// 23:30 del 1 de enero en la Ciudad de México; en UTC ya es día 2.
const NOW = new Date('2027-01-02T05:30:00.000Z');

const ZERO = {
  nuevo: 0,
  contactado: 0,
  por_cotizar: 0,
  cotizacion_enviada: 0,
  reservado: 0,
  en_espera: 0,
  perdido: 0,
};

function lead(status: LeadStatusId, more: Partial<LeadDetail> = {}): LeadDetail {
  return {
    id: 'tally_prueba',
    name: 'Mariana Torres',
    destination: 'Disney World, FL',
    startDate: '2027-07-19',
    endDate: '2027-07-25',
    partySize: 5,
    status,
    statusChangedAt: '2026-12-28T15:00:00.000Z',
    nextContactOn: null,
    createdAt: '2026-12-28T15:00:00.000Z',
    unread: false,
    phone: '55 5555 0101',
    phoneE164: '+525555550101',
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

const TEMPLATES: MessageTemplate[] = [
  {
    id: 'confirmar',
    name: 'Confirmar datos',
    body: 'Hola 👋🏻\n\nDestino: {destino}\nPresupuesto: {presupuesto}\n\n¿Es correcto?',
    version: 1,
  },
  { id: 'seguimiento', name: 'Dar seguimiento', body: 'Hola, {nombre}. ¿Dudas?', version: 1 },
  { id: 'antes_viaje', name: 'Antes del viaje', body: 'Ya casi, {nombre}.', version: 1 },
  { id: 'apertura', name: 'Ya abrieron las fechas', body: 'Ya abrieron.', version: 1 },
];

/** El mismo cliente después de un cambio de `userName`. */
function changed(
  status: LeadStatusId,
  from: LeadStatusId,
  more: Partial<LeadDetail> = {},
  userName = 'Persona de Prueba',
) {
  return lead(status, {
    version: 2,
    events: [
      {
        id: 'e',
        type: 'status_changed',
        fromStatus: from,
        toStatus: status,
        userName,
        createdAt: NOW.toISOString(),
      },
    ],
    ...more,
  });
}

describe('acciones del detalle (fase 2, tarea 4)', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  let clock = 0;

  beforeEach(() => {
    vi.setSystemTime(NOW);
    // El tiempo que protege del segundo toque, a mano.
    clock = 10_000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    // jsdom no dibuja: las estrellas terminan enseguida.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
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
    vi.restoreAllMocks();
    vi.useRealTimers();
    http.verify();
  });

  const root = () => harness.fixture.nativeElement as HTMLElement;
  const bar = () => root().querySelector('oht-lead-actions .acciones');
  const buttons = (parent: ParentNode | null) =>
    [...(parent?.querySelectorAll('button') ?? [])].map(
      (b) => b.getAttribute('aria-label') ?? b.textContent.trim(),
    );
  const sheet = () => root().querySelector<HTMLDialogElement>('oht-lead-actions dialog[open]');
  const toast = () => TestBed.inject(ToastService).current();
  const text = () => root().querySelector('oht-lead-detail-page')?.textContent ?? '';

  async function render() {
    await settle();
    harness.detectChanges();
    await settle();
    harness.detectChanges();
  }

  function tap(label: string, parent: ParentNode = root()) {
    const found = [...parent.querySelectorAll('button')].find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent.trim()) === label,
    );
    if (!found) throw new Error(`No hay botón «${label}»: ${buttons(parent).join(', ')}`);
    found.focus();
    found.click();
    harness.detectChanges();
  }

  /** La lista y los conteos se vuelven a pedir después de cada cambio. */
  function flushList(items: LeadDetail[] = []) {
    http.expectOne((r) => r.url === '/api/leads').flush({ items, nextCursor: null });
    http.expectOne('/api/leads/summary').flush({ total: items.length, counts: ZERO, followUps: 0 });
  }

  async function open(
    l: LeadDetail,
    { mode = 'app', url = '/clientes/tally_prueba' }: { mode?: 'hoja' | 'app'; url?: string } = {},
  ) {
    harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl(url);
    await settle();
    http.expectOne('/api/auth/me').flush({ name: 'Persona de Prueba', role: 'owner' });
    await navigation;
    http.expectOne('/api/work-mode').flush({ mode });
    flushList([l]);
    http.expectOne('/api/leads/tally_prueba').flush(l);
    await render();
    if (mode === 'hoja') return;
    // Las plantillas se piden con el cliente, para que la hoja de WhatsApp abra sin esperar.
    http.expectOne('/api/templates').flush({ templates: TEMPLATES });
    await render();
  }

  const expectChange = () => http.expectOne('/api/leads/tally_prueba/actions');
  const body = (r: TestRequest) => r.request.body as Record<string, unknown>;

  it('cada estado muestra su acción y lo que va en «Más»', async () => {
    const expected: Record<LeadStatusId, [string[], string[]]> = {
      nuevo: [
        ['WhatsApp', 'Ya confirmó', 'Más opciones'],
        ['En espera de apertura', 'Marcar como perdido'],
      ],
      contactado: [
        ['Ya confirmó', 'WhatsApp', 'Más opciones'],
        ['En espera de apertura', 'Marcar como perdido'],
      ],
      por_cotizar: [
        ['Ya coticé', 'WhatsApp', 'Más opciones'],
        ['En espera de apertura', 'Marcar como perdido'],
      ],
      cotizacion_enviada: [
        ['Ya reservó', 'WhatsApp', 'Más opciones'],
        ['En espera de apertura', 'Marcar como perdido'],
      ],
      reservado: [['WhatsApp', 'Más opciones'], ['Canceló la reservación']],
      en_espera: [['Ya abrió', 'WhatsApp', 'Más opciones'], ['Marcar como perdido']],
      perdido: [['Reabrir', 'WhatsApp'], []],
    };
    await open(lead('nuevo'));
    const page = harness.fixture.debugElement.query(By.directive(LeadDetailPage))
      .componentInstance as unknown as { full: WritableSignal<LeadDetail> };
    for (const [status, [main, more]] of Object.entries(expected)) {
      page.full.set(lead(status as LeadStatusId));
      harness.detectChanges();
      expect(buttons(bar()), status).toEqual(main);
      expect(buttons(root().querySelector('oht-lead-actions .menu')), status).toEqual(more);
    }
  });

  it('en modo hoja no hay barra, y el teléfono sí está en el encabezado', async () => {
    await open(lead('nuevo'), { mode: 'hoja' });
    expect(bar()).toBeNull();
    expect(root().querySelector('.cabeza .telefono')?.textContent).toContain('55 5555 0101');
  });

  it('«Ya confirmó» guarda con la versión vista, cambia el encabezado, la lista y ofrece Deshacer', async () => {
    await open(lead('nuevo'), { url: '/clientes/tally_prueba?estado=nuevo' });
    expect(root().querySelectorAll('oht-lead-row')).toHaveLength(1);
    tap('Ya confirmó');
    // Un segundo toque mientras se guarda no manda otra petición.
    tap('Ya confirmó');
    const request = expectChange();
    expect(body(request)).toMatchObject({ version: 1, action: 'confirmed' });
    expect(body(request)['requestId']).toMatch(/^[0-9a-f-]{36}$/);
    request.flush({ lead: changed('por_cotizar', 'nuevo') });
    await render();

    // Salió del filtro Nuevo sin esperar a la lista.
    expect(root().querySelectorAll('oht-lead-row')).toHaveLength(0);
    flushList();
    expect(root().querySelector('.cabeza strong')?.textContent).toBe('Por cotizar');
    expect(buttons(bar())).toEqual(['Ya coticé', 'WhatsApp', 'Más opciones']);
    expect(toast()).toMatchObject({
      message: 'Pasó a Por cotizar',
      action: { label: 'Deshacer' },
    });
  });

  it('el segundo toque de un doble toque no cuenta para el botón nuevo', async () => {
    await open(lead('nuevo'));
    tap('Ya confirmó');
    expectChange().flush({ lead: changed('por_cotizar', 'nuevo') });
    await render();
    flushList();
    clock += 300;
    tap('Ya coticé');
    http.expectNone('/api/leads/tally_prueba/actions');
    clock += 500;
    tap('Ya coticé');
    expect(body(expectChange())).toMatchObject({ version: 2, action: 'quoted' });
  });

  it('el color nuevo se extiende sobre el anterior', async () => {
    await open(lead('nuevo'));
    tap('Ya confirmó');
    expectChange().flush({ lead: changed('por_cotizar', 'nuevo') });
    await render();
    flushList();
    const head = root().querySelector('.cabeza');
    expect(head?.className).toContain('st-nuevo');
    expect(head?.querySelector('.mancha')?.className).toContain('st-por_cotizar');
    await new Promise((r) => setTimeout(r, 650));
    harness.detectChanges();
    expect(head?.className).toContain('st-por_cotizar');
    expect(head?.querySelector('.mancha')).toBeNull();
  });

  describe('Deshacer', () => {
    async function confirmAndUndo() {
      await open(lead('nuevo'));
      tap('Ya confirmó');
      const request = expectChange();
      request.flush({ lead: changed('por_cotizar', 'nuevo') });
      await render();
      flushList();
      toast()?.action?.run();
      const undo = http.expectOne('/api/leads/tally_prueba/undo');
      expect(body(undo)['eventId']).toBe(body(request)['requestId']);
      expect(toast()).toBeNull();
      return undo;
    }

    it('regresa al cliente y lo dice', async () => {
      const undo = await confirmAndUndo();
      undo.flush({ lead: lead('nuevo', { version: 3 }) });
      await render();
      flushList();
      expect(buttons(bar())).toEqual(['WhatsApp', 'Ya confirmó', 'Más opciones']);
      expect(toast()).toEqual({ message: 'Regresó a Nuevo' });
    });

    it('si otra persona lo cambió después, dice quién y muestra cómo quedó', async () => {
      const undo = await confirmAndUndo();
      const now = changed('perdido', 'por_cotizar', { version: 3 }, 'Otra Persona');
      undo.flush({ error: 'conflict', lead: now }, { status: 409, statusText: 'Conflict' });
      await render();
      flushList();
      expect(toast()).toEqual({
        message: 'Otra Persona lo cambió después. Ahora su estado es Perdido.',
      });
      expect(buttons(bar())).toEqual(['Reabrir', 'WhatsApp']);
    });

    it('sin red se queda con «Reintentar», que manda el mismo id', async () => {
      const undo = await confirmAndUndo();
      const first = body(undo);
      undo.error(new ProgressEvent('error'));
      await render();
      expect(toast()).toMatchObject({
        message: 'No se pudo deshacer.',
        action: { label: 'Reintentar' },
      });
      toast()?.action?.run();
      const again = http.expectOne('/api/leads/tally_prueba/undo');
      expect(body(again)).toEqual(first);
      again.flush({ lead: lead('nuevo', { version: 3 }) });
      await render();
      flushList();
    });
  });

  it('si otra persona lo cambió antes, dice quién y muestra cómo quedó', async () => {
    await open(lead('nuevo'));
    tap('Ya confirmó');
    const now = changed('en_espera', 'nuevo', {}, 'Otra Persona');
    expectChange().flush({ error: 'conflict', lead: now }, { status: 409, statusText: 'Conflict' });
    await render();
    flushList();
    expect(root().querySelector('oht-lead-actions [role=alert]')?.textContent).toContain(
      'Otra Persona lo cambió antes. Ahora su estado es En espera de apertura.',
    );
    expect(buttons(bar())).toEqual(['Ya abrió', 'WhatsApp', 'Más opciones']);
    expect(toast()).toBeNull();
  });

  it('sin red ofrece «Reintentar» con el mismo id; también si se toca el botón otra vez', async () => {
    await open(lead('nuevo'));
    tap('Ya confirmó');
    const first = expectChange();
    first.error(new ProgressEvent('error'));
    await render();
    const notice = root().querySelector('oht-lead-actions [role=alert]');
    expect(notice?.textContent).toContain('No se guardó el cambio.');
    tap('Reintentar', notice ?? root());
    const second = expectChange();
    expect(body(second)).toEqual(body(first));
    second.flush(null, { status: 503, statusText: 'Unavailable' });
    await render();
    tap('Ya confirmó');
    const third = expectChange();
    expect(body(third)).toEqual(body(first));
    third.flush({ lead: changed('por_cotizar', 'nuevo') });
    await render();
    flushList();
    expect(root().querySelector('oht-lead-actions [role=alert]')).toBeNull();
  });

  it('si la API no admite el cambio, lo dice y vuelve a pedir al cliente', async () => {
    await open(lead('nuevo'));
    tap('Ya confirmó');
    expectChange().flush({ error: 'not_allowed' }, { status: 422, statusText: 'Unprocessable' });
    await render();
    http.expectOne('/api/leads/tally_prueba').flush(lead('nuevo'));
    await render();
    expect(root().querySelector('oht-lead-actions [role=alert]')?.textContent).toContain(
      'No se pudo hacer ese cambio.',
    );
  });

  describe('Ya reservó', () => {
    const input = () => {
      const found = sheet()?.querySelector<HTMLInputElement>('input[type=date]');
      if (!found) throw new Error('No hay campo de fecha');
      return found;
    };
    const type = (value: string) => {
      input().value = value;
      input().dispatchEvent(new Event('input'));
      harness.detectChanges();
    };

    it('pide solo la fecha: empieza en hoy de México y no acepta fechas futuras', async () => {
      await open(lead('cotizacion_enviada'));
      tap('Ya reservó');
      expect(sheet()?.querySelectorAll('input, select')).toHaveLength(1);
      expect(input().value).toBe('2027-01-01');
      expect(input().max).toBe('2027-01-01');

      for (const bad of ['2027-01-02', '', '0027-01-01']) {
        type(bad);
        tap('Guardar reservación', sheet() ?? root());
        http.expectNone('/api/leads/tally_prueba/actions');
        expect(sheet()?.textContent, bad).toContain('Elige una fecha de hoy o anterior.');
      }

      type('2026-12-30');
      tap('Guardar reservación', sheet() ?? root());
      const request = expectChange();
      expect(body(request)).toMatchObject({ action: 'reserved', reservedOn: '2026-12-30' });
      request.flush({
        lead: changed('reservado', 'cotizacion_enviada', { reservedOn: '2026-12-30' }),
      });
      await render();
      flushList();
      expect(sheet()).toBeNull();
      expect(text()).toMatch(/Reservó\s*30 dic 2026/);
      expect(toast()?.message).toBe('Pasó a Reservado');
    });

    it('si el modo cambia a hoja a media captura, lo dice y deja la fecha a la vista', async () => {
      await open(lead('cotizacion_enviada'));
      tap('Ya reservó');
      type('2026-12-30');
      tap('Guardar reservación', sheet() ?? root());
      expectChange().flush({ error: 'sheet_mode' }, { status: 409, statusText: 'Conflict' });
      await render();
      expect(sheet()?.textContent).toContain(
        'Ahora se trabaja en la hoja; este cambio no se guardó.',
      );
      expect(input().value).toBe('2026-12-30');
      expect(buttons(sheet())).toEqual(['Cerrar']);
      expect(bar()).toBeNull();
    });
  });

  it('«Perdido» manda el motivo elegido, o ninguno; sin red la hoja lo conserva', async () => {
    await open(lead('por_cotizar'));
    tap('Más opciones');
    tap('Marcar como perdido', sheet() ?? root());
    const select = sheet()?.querySelector('select');
    if (!select) throw new Error('No hay motivos');
    expect(select.value).toBe('');
    tap('Marcar como perdido', sheet() ?? root());
    const first = expectChange();
    expect(body(first)).toMatchObject({ action: 'lost', lostReason: null });
    first.error(new ProgressEvent('error'));
    await render();
    expect(sheet()?.textContent).toContain('No se guardó el cambio.');

    select.value = 'Presupuesto';
    select.dispatchEvent(new Event('change'));
    harness.detectChanges();
    tap('Reintentar', sheet() ?? root());
    const second = expectChange();
    expect(body(second)).toMatchObject({ action: 'lost', lostReason: 'Presupuesto' });
    // Ya no es la misma petición: lleva otro id.
    expect(body(second)['requestId']).not.toBe(body(first)['requestId']);
    second.flush({ lead: changed('perdido', 'por_cotizar', { lostReason: 'Presupuesto' }) });
    await render();
    flushList();
    expect(sheet()).toBeNull();
    expect(text()).toMatch(/Motivo\s*Presupuesto/);
  });

  it('«Canceló» empieza con su motivo elegido', async () => {
    await open(lead('reservado', { reservedOn: '2026-12-20' }));
    tap('Más opciones');
    tap('Canceló la reservación', sheet() ?? root());
    expect(sheet()?.querySelector('h2')?.textContent).toBe('Canceló la reservación');
    expect(sheet()?.querySelector('select')?.value).toBe('Canceló el viaje');
    tap('Marcar como perdido', sheet() ?? root());
    expect(body(expectChange())).toMatchObject({
      action: 'cancelled',
      lostReason: 'Canceló el viaje',
    });
  });

  it('Escape en una hoja no cierra el detalle', async () => {
    await open(lead('nuevo'));
    tap('Más opciones');
    sheet()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect(TestBed.inject(Router).url).toBe('/clientes/tally_prueba');
  });

  it('una lectura vieja que llega tarde no pisa el cambio', async () => {
    await open(lead('nuevo'));
    let state: DocumentVisibilityState = 'hidden';
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state);
    document.dispatchEvent(new Event('visibilitychange'));
    state = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    visibility.mockRestore();
    const late = http.expectOne('/api/leads/tally_prueba');
    http.expectOne('/api/work-mode').flush({ mode: 'app' });
    flushList([lead('nuevo')]);
    await render();

    tap('Ya confirmó');
    expectChange().flush({ lead: changed('por_cotizar', 'nuevo') });
    await render();
    flushList();
    late.flush(lead('nuevo'));
    await render();
    expect(root().querySelector('.cabeza strong')?.textContent).toBe('Por cotizar');
  });

  describe('WhatsApp', () => {
    const link = () => sheet()?.querySelector<HTMLAnchorElement>('a.whatsapp') ?? null;
    const sent = () => new URL(link()?.href ?? '').searchParams.get('text');
    const expectOpened = () => http.expectOne('/api/leads/tally_prueba/whatsapp');
    // jsdom no navega: evita su aviso de «no implementado».
    const stay = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('a')) event.preventDefault();
    };
    let visibility: DocumentVisibilityState = 'visible';
    const look = (state: DocumentVisibilityState) => {
      visibility = state;
      document.dispatchEvent(new Event('visibilitychange'));
    };
    beforeEach(() => {
      visibility = 'visible';
      vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
      document.addEventListener('click', stay);
    });
    afterEach(() => {
      document.removeEventListener('click', stay);
    });

    /** Lo que deja el servidor al abrir WhatsApp. */
    function after(request: TestRequest, from: LeadStatusId): LeadDetail {
      const moved = from === 'nuevo';
      return lead(moved ? 'contactado' : from, {
        version: moved ? 2 : 1,
        events: [
          {
            id: String(body(request)['requestId']),
            type: moved ? 'status_changed' : 'whatsapp_opened',
            fromStatus: moved ? 'nuevo' : null,
            toStatus: moved ? 'contactado' : null,
            userName: 'Persona de Prueba',
            createdAt: NOW.toISOString(),
            whatsapp: { template: 'Confirmar datos', edited: false },
          },
        ],
      });
    }

    async function openChat() {
      link()?.click();
      await render();
    }

    it('muestra el mensaje con los datos, resalta lo que falta y arma el enlace', async () => {
      await open(lead('nuevo'));
      tap('WhatsApp');
      expect(sheet()?.querySelector('h2')?.textContent).toBe('Mensaje para Mariana');
      const text =
        'Hola 👋🏻\n\nDestino: Disney World, FL\nPresupuesto: por confirmar\n\n¿Es correcto?';
      expect(sheet()?.querySelector('.burbuja')?.textContent).toBe(text);
      expect([...(sheet()?.querySelectorAll('mark') ?? [])].map((m) => m.textContent)).toEqual([
        'por confirmar',
      ]);
      expect(sheet()?.textContent).toContain('Falta: presupuesto.');
      expect(link()?.href).toMatch(/^https:\/\/wa\.me\/525555550101\?text=/);
      expect(link()?.rel).toBe('noopener noreferrer');
      expect(sent()).toBe(text);
    });

    it('propone la plantilla del estado y se puede elegir otra', async () => {
      await open(lead('cotizacion_enviada'));
      tap('WhatsApp');
      const select = sheet()?.querySelector('select');
      if (!select) throw new Error('No hay plantillas');
      expect(select.value).toBe('seguimiento');
      expect(sent()).toBe('Hola, Mariana. ¿Dudas?');
      select.value = 'antes_viaje';
      select.dispatchEvent(new Event('change'));
      harness.detectChanges();
      expect(sent()).toBe('Ya casi, Mariana.');
    });

    it('desde Nuevo pasa a Contactado y ofrece Deshacer durante 7 s contados al volver', async () => {
      await open(lead('nuevo'));
      tap('WhatsApp');
      await openChat();
      const request = expectOpened();
      expect(body(request)).toMatchObject({ template: 'confirmar', edited: false });
      expect(request.request.keepalive).toBe(true);
      expect(sheet()).toBeNull();

      look('hidden');
      request.flush({ lead: after(request, 'nuevo') });
      await render();
      flushList();
      expect(root().querySelector('.cabeza strong')?.textContent).toBe('Contactado');

      // Diez minutos en WhatsApp: al volver, «Deshacer» sigue ahí y dura 7 s.
      vi.useFakeTimers();
      vi.advanceTimersByTime(600_000);
      expect(toast()).toMatchObject({ message: 'Pasó a Contactado' });
      visibility = 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(6_999);
      expect(toast()?.action?.label).toBe('Deshacer');
      vi.advanceTimersByTime(1);
      expect(toast()).toBeNull();
      vi.useRealTimers();
      http.match(() => true);
    });

    it('en otro estado solo queda en el historial, sin Deshacer', async () => {
      await open(lead('por_cotizar'));
      tap('WhatsApp');
      await openChat();
      const request = expectOpened();
      request.flush({ lead: after(request, 'por_cotizar') });
      await render();
      flushList();
      expect(toast()).toEqual({ message: 'Quedó en el historial' });
      tap('Historial');
      expect(text()).toContain('Abrió WhatsApp: Confirmar datos');
    });

    it('si la red se corta al salir, lo manda al volver con el mismo id', async () => {
      await open(lead('nuevo'));
      tap('WhatsApp');
      await openChat();
      const first = expectOpened();
      look('hidden');
      first.error(new ProgressEvent('error'));
      await render();
      http.expectNone('/api/leads/tally_prueba/whatsapp');

      look('visible');
      await settle();
      const second = expectOpened();
      expect(body(second)).toEqual(body(first));
      http.match((r) => r.method === 'GET');
      second.flush({ lead: after(second, 'nuevo') });
      await render();
      http.match((r) => r.method === 'GET');
      expect(toast()).toMatchObject({ message: 'Pasó a Contactado' });
    });

    it('si el servidor falla tres veces, pide reintentar con el mismo id', async () => {
      await open(lead('nuevo'));
      tap('WhatsApp');
      await openChat();
      vi.useFakeTimers();
      const ids = new Set<unknown>();
      for (let i = 0; i < 3; i++) {
        const failed = expectOpened();
        ids.add(body(failed)['requestId']);
        failed.flush({ error: 'internal' }, { status: 500, statusText: 'Error' });
        await vi.advanceTimersByTimeAsync(1500);
      }
      http.expectNone('/api/leads/tally_prueba/whatsapp');
      await vi.advanceTimersByTimeAsync(60_000);
      expect(toast()?.message).toBe('Falta anotar que abriste WhatsApp.');
      vi.useRealTimers();
      toast()?.action?.run();
      const last = expectOpened();
      ids.add(body(last)['requestId']);
      expect(ids.size).toBe(1);
      last.flush({ lead: after(last, 'nuevo') });
      await render();
      flushList();
      expect(toast()?.message).toBe('Pasó a Contactado');
    });

    it('si se cierra la sesión, lo pendiente no se manda con la de otra persona', async () => {
      await open(lead('nuevo'));
      tap('WhatsApp');
      await openChat();
      look('hidden');
      expectOpened().error(new ProgressEvent('error'));
      await render();
      TestBed.inject(LeadChanges).clear();
      look('visible');
      await settle();
      http.expectNone('/api/leads/tally_prueba/whatsapp');
      http.match((r) => r.method === 'GET');
    });

    it('si la sesión vence y entra otra persona, no se anota a su nombre', async () => {
      await open(lead('nuevo'));
      const { user } = TestBed.inject(AuthService);
      tap('WhatsApp');
      await openChat();
      look('hidden');
      expectOpened().flush({}, { status: 401, statusText: 'Unauthorized' });
      await render();
      for (const next of [null, { name: 'Persona Dos', role: 'admin' } as const]) {
        user.set(next);
        look('visible');
        await settle();
        http.expectNone('/api/leads/tally_prueba/whatsapp');
        http.match((r) => r.method === 'GET');
        look('hidden');
      }
    });

    it('«Editar» cambia solo ese envío, y cerrar la hoja sin querer no lo borra', async () => {
      await open(lead('en_espera'));
      tap('WhatsApp');
      tap('Editar', sheet() ?? root());
      await render();
      const field = () => sheet()?.querySelector('textarea') ?? null;
      const write = (value: string) => {
        const f = field();
        if (!f) throw new Error('No hay campo');
        f.value = value;
        f.dispatchEvent(new Event('input'));
        harness.detectChanges();
      };
      expect(field()?.value).toBe('Ya abrieron.');
      write('  ');
      expect(link()).toBeNull();
      write('¡Ya abrieron! 🏝️\n50% & más');
      tap('Cancelar', sheet() ?? root());
      tap('WhatsApp');
      expect(field()?.value).toBe('¡Ya abrieron! 🏝️\n50% & más');
      expect(sent()).toBe('¡Ya abrieron! 🏝️\n50% & más');
      await openChat();
      const request = expectOpened();
      expect(body(request)).toMatchObject({ template: 'apertura', edited: true });
      // El texto no sale hacia la API.
      expect(JSON.stringify(body(request))).not.toContain('abrieron');
      request.flush({ lead: after(request, 'en_espera') });
      await render();
      flushList();
      tap('WhatsApp');
      expect(sheet()?.querySelector('.burbuja')?.textContent).toBe('Ya abrieron.');
    });

    it('con un teléfono que no sirve, lo corrige ahí mismo y sigue con el mensaje', async () => {
      await open(lead('contactado', { phone: '55-123 (casa)', phoneE164: null }));
      tap('WhatsApp');
      expect(link()).toBeNull();
      const field = () => sheet()?.querySelector<HTMLInputElement>('input[type=tel]');
      expect(field()?.value).toBe('55-123 (casa)');
      const write = (value: string) => {
        const f = field();
        if (!f) throw new Error('No hay campo');
        f.value = value;
        f.dispatchEvent(new Event('input'));
        harness.detectChanges();
      };
      const expectPhone = () => http.expectOne('/api/leads/tally_prueba/phone');

      tap('Guardar teléfono', sheet() ?? root());
      expectPhone().flush({ error: 'invalid_phone' }, { status: 422, statusText: 'Unprocessable' });
      await render();
      expect(sheet()?.textContent).toContain('Escribe los 10 dígitos');

      write('55 5555 0199');
      tap('Guardar teléfono', sheet() ?? root());
      const lost = expectPhone();
      lost.error(new ProgressEvent('error'));
      await render();
      expect(field()?.value).toBe('55 5555 0199');
      tap('Reintentar', sheet() ?? root());
      const again = expectPhone();
      expect(body(again)).toEqual(body(lost));
      again.flush({
        lead: lead('contactado', {
          phone: '55 5555 0199',
          phoneE164: '+525555550199',
          version: 2,
        }),
      });
      await render();
      flushList();
      expect(link()?.href).toContain('https://wa.me/525555550199?');
      expect(root().querySelector('.cabeza .telefono')?.textContent).toContain('55 5555 0199');
    });
  });

  describe('teléfono', () => {
    const copy = vi.fn<(text: string) => Promise<void>>();
    beforeEach(() => {
      copy.mockReset();
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: copy },
        configurable: true,
      });
    });
    afterEach(() => {
      Reflect.deleteProperty(navigator, 'clipboard');
    });
    const phone = () => root().querySelector('.cabeza .telefono');

    it('«Copiar» lo copia como se ve, también si no es válido, y confirma', async () => {
      copy.mockResolvedValue();
      await open(lead('nuevo', { phone: '55-123 (casa)' }));
      expect(phone()?.querySelector('a')).toBeNull();
      phone()?.querySelector('button')?.click();
      await render();
      expect(copy).toHaveBeenCalledWith('55-123 (casa)');
      expect(phone()?.querySelector('button')?.getAttribute('aria-label')).toBe('Copiar teléfono');
      expect(phone()?.querySelector('.copiado')?.textContent).toBe('Copiado');
      expect(phone()?.querySelector('[role=status]')?.textContent).toBe('Teléfono copiado');
      // Va en el encabezado y no se repite abajo.
      expect(text().split('55-123 (casa)')).toHaveLength(2);
    });

    it('si el navegador no deja, lo dice; sin teléfono no hay botón', async () => {
      copy.mockRejectedValue(new Error('no'));
      await open(lead('nuevo'));
      phone()?.querySelector('button')?.click();
      await render();
      expect(phone()?.querySelector('.copiado')?.textContent).toBe('No se copió');
      expect(phone()?.textContent).toContain('No se pudo copiar el teléfono');
    });

    it('sin teléfono lo dice', async () => {
      await open(lead('nuevo', { phone: null }));
      expect(phone()?.textContent).toContain('Sin teléfono');
      expect(phone()?.querySelector('button')).toBeNull();
    });
  });

  it('el aviso se dibuja abajo, encima de la barra de acciones, y dura 7 s', () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(BottomNotices);
    const run = vi.fn();
    TestBed.inject(NoticeLayout).actionsInset.set(81);
    TestBed.inject(ToastService).show({
      message: 'Pasó a Perdido',
      action: { label: 'Deshacer', run },
    });
    fixture.detectChanges();
    const notices = fixture.nativeElement as HTMLElement;
    expect(notices.style.getPropertyValue('--abajo')).toBe('95px');
    const drawn = notices.querySelector('.toast');
    expect(drawn?.textContent).toContain('Pasó a Perdido');
    drawn?.querySelector('button')?.click();
    expect(run).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(7000);
    fixture.detectChanges();
    expect(notices.querySelector('.toast')).toBeNull();
  });
});
