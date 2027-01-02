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
import type { LeadDetail, LeadStatusId } from '@oht/shared';
import { routes } from '../app.routes';
import { EMPTY } from 'rxjs';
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
    answers: [],
    events: [],
    ...more,
  };
}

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
    http.expectOne('/api/leads/summary').flush({ total: items.length, counts: ZERO });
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
  }

  const expectChange = () => http.expectOne('/api/leads/tally_prueba/actions');
  const body = (r: TestRequest) => r.request.body as Record<string, unknown>;

  it('cada estado muestra su acción y lo que va en «Más»', async () => {
    const expected: Record<LeadStatusId, [string[], string[]]> = {
      nuevo: [
        ['Ya confirmó', 'Más opciones'],
        ['En espera de apertura', 'Marcar como perdido'],
      ],
      contactado: [
        ['Ya confirmó', 'Más opciones'],
        ['En espera de apertura', 'Marcar como perdido'],
      ],
      por_cotizar: [
        ['Ya coticé', 'Más opciones'],
        ['En espera de apertura', 'Marcar como perdido'],
      ],
      cotizacion_enviada: [
        ['Ya reservó', 'Más opciones'],
        ['En espera de apertura', 'Marcar como perdido'],
      ],
      reservado: [['Más opciones'], ['Canceló la reservación']],
      en_espera: [['Ya abrió', 'Más opciones'], ['Marcar como perdido']],
      perdido: [['Reabrir'], []],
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
    expect(buttons(bar())).toEqual(['Ya coticé', 'Más opciones']);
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
      expect(buttons(bar())).toEqual(['Ya confirmó', 'Más opciones']);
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
      expect(buttons(bar())).toEqual(['Reabrir']);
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
    expect(buttons(bar())).toEqual(['Ya abrió', 'Más opciones']);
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
