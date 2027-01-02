// Fase 2, tarea 6: editar datos, notas con borrador, próximo contacto y Volver a escribir.
// Datos inventados.

import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { SwUpdate } from '@angular/service-worker';
import type { LeadDetail } from '@oht/shared';
import { EMPTY } from 'rxjs';
import { routes } from '../app.routes';
import { AuthService } from '../auth/auth.service';
import { NoteDrafts } from '../leads/note-drafts';
import { workModeInterceptor } from '../mode/work-mode.service';
import { ToastService } from '../ui/toast.service';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
// 23:30 del 1 de enero en la Ciudad de México; en UTC ya es día 2.
const NOW = new Date('2027-01-02T05:30:00.000Z');
const KEY = 'oht.nota.tally_prueba';
const ME = 'Persona de Prueba';

const COUNTS = {
  nuevo: 4,
  contactado: 0,
  por_cotizar: 0,
  cotizacion_enviada: 6,
  reservado: 0,
  en_espera: 0,
  perdido: 0,
};

function lead(more: Partial<LeadDetail> = {}): LeadDetail {
  return {
    id: 'tally_prueba',
    name: 'Mariana Torres',
    destination: 'Disney World, FL',
    startDate: '2027-07-19',
    endDate: '2027-07-25',
    partySize: 5,
    status: 'contactado',
    statusChangedAt: '2026-12-28T15:00:00.000Z',
    nextContactOn: null,
    createdAt: '2026-12-28T15:00:00.000Z',
    unread: false,
    phone: '55-123 (casa)',
    phoneE164: null,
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

describe('edición (fase 2, tarea 6)', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;

  beforeEach(() => {
    localStorage.clear();
    vi.setSystemTime(NOW);
    vi.stubGlobal('confirm', () => true);
    configure();
  });

  function configure() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        provideHttpClient(withInterceptors([workModeInterceptor])),
        provideHttpClientTesting(),
        { provide: SwUpdate, useValue: { isEnabled: false, versionUpdates: EMPTY } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  }

  afterEach(() => {
    TestBed.inject(ToastService).clear();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    http.verify();
  });

  const root = () => harness.fixture.nativeElement as HTMLElement;
  const toast = () => TestBed.inject(ToastService).current()?.message;
  const body = (r: TestRequest) =>
    r.request.body as { requestId: string; version: number; changes: unknown };
  const expectEdit = () =>
    http.expectOne((r) => r.method === 'PATCH' && r.url === '/api/leads/tally_prueba');
  const notes = () => root().querySelector<HTMLTextAreaElement>('oht-notes-editor textarea');
  const sheet = () => root().querySelector<HTMLDialogElement>('oht-edit-sheet dialog[open]');

  async function render() {
    await settle();
    harness.detectChanges();
    await settle();
    harness.detectChanges();
  }

  function el(selector: string): HTMLInputElement {
    const found = root().querySelector<HTMLInputElement>(selector);
    if (!found) throw new Error(`No se encontró ${selector}`);
    return found;
  }

  function tap(label: string, parent: ParentNode = root()) {
    const found = [...parent.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === label,
    );
    if (!found) throw new Error(`No hay botón «${label}»`);
    found.click();
    harness.detectChanges();
  }

  function type(selector: string, value: string) {
    const field = el(selector);
    field.value = value;
    field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input'));
    harness.detectChanges();
  }

  function flushList(items: LeadDetail[] = [], followUps = 0) {
    http.expectOne((r) => r.url === '/api/leads').flush({ items, nextCursor: null });
    http.expectOne('/api/leads/summary').flush({ total: items.length, counts: COUNTS, followUps });
  }

  async function open(
    l: LeadDetail,
    { mode = 'app', url = '/clientes/tally_prueba' }: { mode?: 'hoja' | 'app'; url?: string } = {},
  ) {
    harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl(url);
    await settle();
    http.expectOne('/api/auth/me').flush({ name: ME, role: 'owner' });
    await navigation;
    http.expectOne('/api/work-mode').flush({ mode });
    flushList([l]);
    http.match('/api/leads/tally_prueba').forEach((r) => {
      r.flush(l);
    });
    await render();
    http.match('/api/templates').forEach((r) => {
      r.flush({ templates: [] });
    });
    await render();
  }

  async function saved(request: TestRequest, after: LeadDetail) {
    request.flush({ lead: after });
    await render();
    flushList([after]);
    await render();
  }

  async function conflict(request: TestRequest, now: LeadDetail) {
    request.flush({ error: 'conflict', lead: now }, { status: 409, statusText: 'Conflict' });
    await render();
    flushList([now]);
    await render();
  }

  describe('Editar datos', () => {
    it('manda solo lo que cambió; un teléfono inválido que no se toca no estorba', async () => {
      await open(lead());
      tap('Editar');
      expect(sheet()).not.toBeNull();
      type('#editar-name', ' Mariana Ruiz ');
      type('#editar-budget', '5,000 USD');
      type('#editar-priority', 'alta');
      tap('Guardar', sheet() ?? root());
      const request = expectEdit();
      expect(body(request)).toMatchObject({
        version: 1,
        changes: { name: 'Mariana Ruiz', budget: '5,000 USD', priority: 'alta' },
      });
      await saved(request, lead({ name: 'Mariana Ruiz', version: 2 }));
      expect(sheet()).toBeNull();
      expect(toast()).toBe('Datos guardados');
      expect(el('.cabeza h1').textContent).toBe('Mariana Ruiz');
    });

    it('señala lo que no es válido sin mandarlo', async () => {
      await open(lead());
      tap('Editar');
      type('#editar-end_date', '2027-07-01');
      type('#editar-email', 'sin arroba');
      type('#editar-party_size', '0');
      tap('Guardar', sheet() ?? root());
      expect(sheet()?.querySelectorAll('[aria-invalid="true"]')).toHaveLength(3);

      type('#editar-end_date', '2027-07-25');
      type('#editar-email', '');
      type('#editar-party_size', '5');
      type('#editar-phone', '123');
      tap('Guardar', sheet() ?? root());
      expectEdit().flush({ error: 'invalid_phone' }, { status: 422, statusText: 'x' });
      await render();
      expect(el('#editar-phone-error').textContent).toContain('10 dígitos');
    });

    it('un destino fuera del catálogo se escribe en «Otro»', async () => {
      await open(lead());
      tap('Editar');
      type('#editar-destination', 'otro');
      type('.otro', 'Crucero por Alaska');
      tap('Guardar', sheet() ?? root());
      const request = expectEdit();
      expect(body(request).changes).toEqual({ destination: 'Crucero por Alaska' });
      await saved(request, lead({ destination: 'Crucero por Alaska', version: 2 }));
    });

    it('la fecha de reservación solo se edita en Reservado', async () => {
      await open(lead({ status: 'reservado', reservedOn: '2026-12-20' }));
      tap('Editar');
      type('#editar-reserved_on', '2027-01-02');
      tap('Guardar', sheet() ?? root());
      expect(el('#editar-reserved_on-error').textContent).toContain('hoy o anterior');
      type('#editar-reserved_on', '2027-01-01');
      tap('Guardar', sheet() ?? root());
      const request = expectEdit();
      expect(body(request).changes).toEqual({ reserved_on: '2027-01-01' });
      await saved(request, lead({ status: 'reservado', reservedOn: '2027-01-01', version: 2 }));
    });

    it('si otra persona cambió otra cosa, se guarda sobre la versión nueva', async () => {
      await open(lead());
      tap('Editar');
      type('#editar-budget', '5,000 USD');
      tap('Guardar', sheet() ?? root());
      await conflict(expectEdit(), lead({ version: 2, notes: 'De otra persona' }));
      const again = expectEdit();
      expect(body(again)).toMatchObject({ version: 2, changes: { budget: '5,000 USD' } });
      await saved(again, lead({ version: 3, budget: '5,000 USD' }));
      expect(sheet()).toBeNull();
    });

    it('si cambió lo mismo, lo muestra y solo lo reemplaza al guardar otra vez', async () => {
      await open(lead());
      tap('Editar');
      type('#editar-budget', '5,000 USD');
      tap('Guardar', sheet() ?? root());
      await conflict(expectEdit(), lead({ version: 2, budget: '9,000 USD' }));
      http.expectNone((r) => r.method === 'PATCH');
      expect(sheet()?.textContent).toContain('Presupuesto: 9,000 USD');
      expect(el('#editar-budget').value).toBe('5,000 USD');
      tap('Guardar', sheet() ?? root());
      const again = expectEdit();
      expect(body(again).version).toBe(2);
      await saved(again, lead({ version: 3, budget: '5,000 USD' }));
    });

    it('sin red conserva lo escrito y reintenta con el mismo id', async () => {
      await open(lead());
      tap('Editar');
      type('#editar-budget', '5,000 USD');
      tap('Guardar', sheet() ?? root());
      const first = expectEdit();
      first.error(new ProgressEvent('error'));
      await render();
      expect(sheet()?.textContent).toContain('Revisa tu conexión');
      tap('Reintentar', sheet() ?? root());
      const again = expectEdit();
      expect(body(again)).toEqual(body(first));
      await saved(again, lead({ version: 2, budget: '5,000 USD' }));
    });

    it('si el modo pasa a hoja, lo escrito se queda a la vista', async () => {
      await open(lead());
      tap('Editar');
      type('#editar-budget', '5,000 USD');
      tap('Guardar', sheet() ?? root());
      expectEdit().flush({ error: 'sheet_mode' }, { status: 409, statusText: 'Conflict' });
      await render();
      expect(sheet()?.textContent).toContain('Ahora se trabaja en la hoja');
      expect(el('#editar-budget').value).toBe('5,000 USD');
      expect(el('#editar-budget').readOnly).toBe(true);
    });

    it('cerrar con cambios pregunta antes', async () => {
      await open(lead());
      tap('Editar');
      type('#editar-budget', '5,000 USD');
      vi.stubGlobal('confirm', () => false);
      tap('Cancelar', sheet() ?? root());
      expect(sheet()).not.toBeNull();
      vi.stubGlobal('confirm', () => true);
      tap('Cancelar', sheet() ?? root());
      expect(sheet()).toBeNull();
    });
  });

  describe('notas', () => {
    it('el borrador sobrevive a recargar la app, y guardar lo borra', async () => {
      await open(lead({ notes: 'Antes' }));
      type('oht-notes-editor textarea', 'Antes y más');
      expect(JSON.parse(localStorage.getItem(KEY) ?? '')).toEqual({
        text: 'Antes y más',
        base: 'Antes',
        by: ME,
      });

      // iOS cerró la app: todo lo que estaba en memoria se fue.
      TestBed.resetTestingModule();
      configure();
      await open(lead({ notes: 'Antes' }));
      expect(notes()?.value).toBe('Antes y más');
      expect(root().textContent).toContain('Nota sin guardar');

      tap('Guardar nota');
      const request = expectEdit();
      expect(body(request).changes).toEqual({ notes: 'Antes y más' });
      await saved(request, lead({ notes: 'Antes y más', version: 2 }));
      expect(localStorage.getItem(KEY)).toBeNull();
      expect(toast()).toBe('Nota guardada');
      expect(root().textContent).not.toContain('Nota sin guardar');
    });

    it('sin red la nota se queda; lo escrito mientras se guardaba sigue sin guardar', async () => {
      await open(lead());
      type('oht-notes-editor textarea', 'Uno');
      tap('Guardar nota');
      expectEdit().error(new ProgressEvent('error'));
      await render();
      expect(notes()?.value).toBe('Uno');
      expect(localStorage.getItem(KEY)).toContain('Uno');

      tap('Reintentar', el('oht-notes-editor'));
      const again = expectEdit();
      type('oht-notes-editor textarea', 'Uno y dos');
      await saved(again, lead({ notes: 'Uno', version: 2 }));
      expect(notes()?.value).toBe('Uno y dos');
      expect(JSON.parse(localStorage.getItem(KEY) ?? '')).toMatchObject({ base: 'Uno' });
      expect(root().textContent).not.toContain('La nota cambió');
    });

    it('si otra persona cambió la nota, muestra las dos y no pisa nada sin decidirlo', async () => {
      await open(lead({ notes: 'Antes' }));
      type('oht-notes-editor textarea', 'La mía');
      tap('Guardar nota');
      await conflict(expectEdit(), lead({ notes: 'La de otra persona', version: 2 }));
      http.expectNone((r) => r.method === 'PATCH');
      expect(notes()?.value).toBe('La mía');
      expect(el('oht-notes-editor .otra').textContent).toBe('La de otra persona');
      tap('Guardar nota');
      const again = expectEdit();
      expect(body(again)).toMatchObject({ version: 2, changes: { notes: 'La mía' } });
      await saved(again, lead({ notes: 'La mía', version: 3 }));
    });

    it('si el guardado sí llegó, al volver el borrador se da por guardado', async () => {
      localStorage.setItem(KEY, JSON.stringify({ text: 'Ya llegó ', base: '', by: ME }));
      await open(lead({ notes: 'Ya llegó', version: 2 }));
      expect(localStorage.getItem(KEY)).toBeNull();
      expect(root().textContent).not.toContain('Nota sin guardar');
    });

    it('descartar regresa a la nota guardada', async () => {
      await open(lead({ notes: 'Antes' }));
      type('oht-notes-editor textarea', 'Otra');
      tap('Descartar');
      expect(notes()?.value).toBe('Antes');
      expect(localStorage.getItem(KEY)).toBeNull();
    });

    it('el borrador de otra persona se borra; si la sesión venció, se conserva', async () => {
      localStorage.setItem(KEY, JSON.stringify({ text: 'Ajena', base: '', by: 'Otra Persona' }));
      localStorage.setItem('oht.nota.otro', JSON.stringify({ text: 'Mía', base: '', by: ME }));
      await open(lead());
      expect(notes()?.value).toBe('');
      expect(localStorage.getItem(KEY)).toBeNull();
      TestBed.inject(AuthService).user.set(null);
      await render();
      expect(localStorage.getItem('oht.nota.otro')).toContain('Mía');
      TestBed.inject(NoteDrafts).clear();
      expect(localStorage).toHaveLength(0);
    });

    it('en modo hoja son de solo lectura, pero un borrador sigue a la vista', async () => {
      await open(lead({ notes: 'De la hoja' }), { mode: 'hoja' });
      expect(notes()).toBeNull();
      expect(el('.notas').textContent).toBe('De la hoja');
      expect(root().querySelector('oht-next-contact, .editar')).toBeNull();

      TestBed.resetTestingModule();
      configure();
      localStorage.setItem(KEY, JSON.stringify({ text: 'A medias', base: '', by: ME }));
      await open(lead(), { mode: 'hoja' });
      expect(notes()?.value).toBe('A medias');
      expect(notes()?.readOnly).toBe(true);
    });
  });

  describe('próximo contacto', () => {
    it('a las 23:30, «Mañana» es el día siguiente en México', async () => {
      await open(lead());
      tap('Mañana');
      const request = expectEdit();
      expect(body(request).changes).toEqual({ next_contact: '2027-01-02' });
      await saved(request, lead({ nextContactOn: '2027-01-02', version: 2 }));
      expect(el('oht-next-contact .fecha').textContent).toBe('2 ene (mañana)');
      expect(toast()).toBe('Próximo contacto: 2 ene');
    });

    it('con la pantalla abierta desde ayer, cuenta desde hoy', async () => {
      await open(lead());
      vi.setSystemTime(new Date('2027-01-02T15:00:00.000Z'));
      tap('En una semana');
      const request = expectEdit();
      expect(body(request).changes).toEqual({ next_contact: '2027-01-09' });
      await saved(request, lead({ nextContactOn: '2027-01-09', version: 2 }));
    });

    it('Otra fecha no acepta una pasada, y Quitar la borra', async () => {
      await open(lead({ nextContactOn: '2026-12-30' }));
      expect(el('oht-next-contact .fecha').textContent).toBe('30 dic 2026 (hace 2 días)');
      tap('Otra fecha');
      type('#otra-fecha', '2026-12-31');
      tap('Guardar fecha');
      expect(el('#otra-fecha-error').textContent).toContain('hoy en adelante');
      tap('Quitar');
      const request = expectEdit();
      expect(body(request).changes).toEqual({ next_contact: null });
      await saved(request, lead({ version: 2 }));
      expect(el('oht-next-contact .fecha').textContent).toBe('Sin fecha');
    });
  });

  describe('Volver a escribir', () => {
    it('en la lista, cada renglón dice su estado y cuánto lleva; al moverlo, sale', async () => {
      const due = lead({ nextContactOn: '2026-12-29' });
      await open(due, { url: '/clientes/tally_prueba?estado=volver_a_escribir' });
      const row = el('oht-lead-row');
      expect(row.textContent).toContain('Contactado.');
      expect(row.querySelector('.edad')?.textContent).toContain('hace 3 días');
      tap('En 3 días');
      const after = lead({ nextContactOn: '2027-01-04', version: 2 });
      expectEdit().flush({ lead: after });
      await render();
      expect(root().querySelector('oht-lead-row')).toBeNull();
      const again = http.expectOne((r) => r.url === '/api/leads');
      expect(again.request.params.get('followUp')).toBe('1');
      expect(again.request.params.has('status')).toBe(false);
      again.flush({ items: [], nextCursor: null });
      http.expectOne('/api/leads/summary').flush({ total: 1, counts: COUNTS, followUps: 0 });
      await render();
    });

    it.each([
      ['app', 'Volver a escribir', '9'],
      ['hoja', 'Cotización enviada', '6'],
    ] as const)('en modo %s, Hoy muestra %s', async (mode, label, count) => {
      harness = await RouterTestingHarness.create();
      const navigation = harness.navigateByUrl('/');
      await settle();
      http.expectOne('/api/auth/me').flush({ name: ME, role: 'owner' });
      await navigation;
      http.expectOne('/api/work-mode').flush({ mode });
      http.expectOne('/api/leads/summary').flush({ total: 10, counts: COUNTS, followUps: 9 });
      http
        .match((r) => r.url === '/api/leads')
        .forEach((r) => {
          r.flush({ items: [], nextCursor: null });
        });
      await render();
      const tiles = [...root().querySelectorAll('.ficha')].map((t) =>
        t.textContent.replace(/\s+/g, ' ').trim(),
      );
      expect(tiles).toHaveLength(4);
      expect(tiles[2]).toMatch(new RegExp(`^${count} ?${label}$`));
    });

    it('en modo hoja, Clientes no ofrece el filtro', async () => {
      await open(lead(), { mode: 'hoja' });
      expect(el('.filtros').textContent).not.toContain('Volver a escribir');
    });
  });
});
