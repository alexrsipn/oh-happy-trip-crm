import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from './app.routes';

/** Deja correr el guard hasta que pida /api/auth/me. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function root(harness: RouterTestingHarness): HTMLElement {
  return harness.fixture.nativeElement as HTMLElement;
}

/** El elemento que la prueba espera; si falta, la prueba falla con el selector. */
function one(parent: ParentNode, selector: string): HTMLElement {
  const found = parent.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`No se encontró ${selector}`);
  return found;
}

const ZERO = {
  nuevo: 0,
  contactado: 0,
  por_cotizar: 0,
  cotizacion_enviada: 0,
  reservado: 0,
  en_espera: 0,
  perdido: 0,
};

const SUMMARY = { total: 5, counts: { ...ZERO, nuevo: 3, en_espera: 2 }, followUps: 0 };

// Persona y datos inventados.
const LEAD = {
  id: 'tally_prueba',
  name: 'Mariana Torres',
  destination: 'Disney World, FL',
  startDate: '2027-07-19',
  endDate: '2027-07-25',
  partySize: 5,
  status: 'nuevo',
  statusChangedAt: '2026-12-28T15:00:00.000Z',
  nextContactOn: null,
  createdAt: '2026-12-28T15:00:00.000Z',
  unread: false,
};

/**
 * Las pantallas leen la hora con `new Date()`. Mediodía en la Ciudad de México del día siguiente
 * a LEAD.createdAt («llegó ayer») y en 2026, así que el viaje de 2027 lleva su año. Solo se fija
 * `Date`: los temporizadores siguen siendo reales.
 */
const NOW = new Date('2026-12-29T18:00:00.000Z');

describe('rutas', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    vi.setSystemTime(NOW);
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    // Antes de verify: si verify falla, la fecha real vuelve igual.
    vi.useRealTimers();
    http.verify();
  });

  /** Hoy pide los 3 más recientes de Nuevo y de Por cotizar. */
  function flushRecent(items: Record<string, unknown[]> = {}) {
    const requests = http.match((r) => r.url === '/api/leads' && r.params.get('limit') === '3');
    for (const r of requests) {
      r.flush({ items: items[r.request.params.get('status') ?? ''] ?? [], nextCursor: null });
    }
  }

  it('sin sesión, el inicio manda a /entrar', async () => {
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl('/');
    await settle();
    http
      .expectOne('/api/auth/me')
      .flush({ error: 'unauthorized' }, { status: 401, statusText: 'Unauthorized' });
    await navigation;

    expect(TestBed.inject(Router).url).toBe('/entrar');
    expect(harness.routeNativeElement?.textContent).toContain('Entrar con llave de acceso');
  });

  async function signedIn(
    url: string,
    role: 'owner' | 'admin' = 'owner',
    mode: 'hoja' | 'app' = 'hoja',
  ) {
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl(url);
    await settle();
    http.expectOne('/api/auth/me').flush({ name: 'Persona de Prueba', role });
    await navigation;
    // La navegación lo lee al entrar (docs/diseno.md, Modo de trabajo).
    http.expectOne('/api/work-mode').flush({ mode });
    await settle();
    harness.detectChanges();
    return harness;
  }

  it('con sesión, Hoy saluda y muestra las categorías con su conteo', async () => {
    const harness = await signedIn('/');
    http.expectOne('/api/leads/summary').flush(SUMMARY);
    flushRecent();
    await settle();
    harness.detectChanges();

    expect(TestBed.inject(Router).url).toBe('/');
    const text = root(harness).textContent;
    expect(text).toContain('Hola, Persona');
    // Cada mosaico lleva el nombre del estado que abre, igual que su filtro.
    expect(text).toContain('Nuevo');
    expect(text).toContain('En espera de apertura');
    expect(text).not.toContain('Por contactar');
    expect(text).toContain('Cotización enviada');
    // Fase 1: sin categorías que todavía no tienen datos.
    expect(text).not.toContain('Comisiones');
    expect(text).not.toContain('Tareas de hoy');
    const tile = one(root(harness), 'a.st-nuevo');
    expect(tile.textContent).toContain('3');
    expect(tile.getAttribute('href')).toBe('/clientes?estado=nuevo');
  });

  it('Hoy muestra los más recientes de Nuevo y Por cotizar, y abre cada uno en Clientes', async () => {
    const harness = await signedIn('/');
    http.expectOne('/api/leads/summary').flush(SUMMARY);
    flushRecent({ nuevo: [LEAD] });
    await settle();
    harness.detectChanges();

    const sections = [...root(harness).querySelectorAll('.recientes section')];
    expect(sections.map((s) => s.querySelector('h2')?.textContent.trim())).toEqual([
      'Nuevo',
      'Por cotizar',
    ]);
    const row = one(sections[0] ?? root(harness), 'oht-lead-row a');
    expect(row.textContent).toContain('Mariana Torres');
    // El título ya nombra el estado: el renglón no lo repite.
    expect(row.textContent).not.toContain('Nuevo.');
    expect(row.getAttribute('href')).toBe('/clientes/tally_prueba?estado=nuevo');
    expect(sections[1]?.textContent).toContain('No hay clientes en Por cotizar.');
  });

  it('Campos aparece en la cuenta solo para admin y abre su pantalla', async () => {
    const harness = await signedIn('/', 'admin');
    http.expectOne('/api/leads/summary').flush(SUMMARY);
    flushRecent();
    await settle();
    harness.detectChanges();
    const link = one(root(harness), 'dialog a.enlace');
    expect(link.textContent.trim()).toBe('Campos');
    expect(link.getAttribute('href')).toBe('/campos');

    await harness.navigateByUrl('/campos');
    http.expectOne('/api/admin/questions').flush({ questions: [] });
    http.expectOne('/api/admin/alerts').flush({ alerts: [] });
    await settle();
    harness.detectChanges();
    expect(one(root(harness), 'h1').textContent).toContain('Campos');
  });

  it('la dueña no ve Campos y, si entra por la dirección, vuelve a Hoy', async () => {
    const harness = await signedIn('/campos');
    http.expectOne('/api/leads/summary').flush(SUMMARY);
    flushRecent();
    await settle();
    harness.detectChanges();
    expect(TestBed.inject(Router).url).toBe('/');
    expect(root(harness).querySelector('dialog a.enlace')).toBeNull();
  });

  it('la barra lleva solo Hoy y Clientes', async () => {
    const harness = await signedIn('/');
    http.expectOne('/api/leads/summary').flush(SUMMARY);
    flushRecent();
    const links = [...root(harness).querySelectorAll('nav[aria-label=Secciones] a')].map((a) =>
      a.getAttribute('aria-label'),
    );
    expect(links).toEqual(['Hoy', 'Clientes']);
  });

  it('Clientes filtra por el estado de la dirección; el filtro elegido nombra el color', async () => {
    const harness = await signedIn('/clientes?estado=nuevo');
    const list = http.expectOne((r) => r.url === '/api/leads');
    expect(list.request.params.get('status')).toBe('nuevo');
    list.flush({ items: [LEAD], nextCursor: null });
    http.expectOne('/api/leads/summary').flush(SUMMARY);
    await settle();
    harness.detectChanges();

    const row = one(root(harness), 'oht-lead-row a');
    expect(row.textContent).toContain('Mariana Torres');
    // Con un filtro de estado, el renglón no repite el estado: lo dice el filtro elegido.
    expect(row.textContent).not.toContain('Nuevo.');
    expect(row.textContent).toContain('19 al 25 jul 2027, 5 personas');
    expect(row.getAttribute('href')).toBe('/clientes/tally_prueba?estado=nuevo');
    const pressed = one(root(harness), '.filtros [aria-pressed=true]');
    expect(pressed.textContent).toContain('Nuevo 3');

    one(root(harness), '.filtros button').click();
    await settle();
    http.expectOne((r) => r.url === '/api/leads').flush({ items: [LEAD], nextCursor: null });
    await settle();
    harness.detectChanges();
    expect(one(root(harness), 'oht-lead-row a').textContent).toContain('Nuevo.');
  });

  it('si falla actualizar Clientes, los renglones se quedan y se avisa con Reintentar', async () => {
    const harness = await signedIn('/clientes');
    http.expectOne((r) => r.url === '/api/leads').flush({ items: [LEAD], nextCursor: null });
    http.expectOne('/api/leads/summary').flush(SUMMARY);
    await settle();
    harness.detectChanges();

    one(root(harness), 'button[aria-label=Actualizar]').click();
    http
      .expectOne((r) => r.url === '/api/leads')
      .flush(null, { status: 503, statusText: 'Unavailable' });
    http.expectOne('/api/leads/summary').flush(SUMMARY);
    await settle();
    harness.detectChanges();

    expect(one(root(harness), 'oht-lead-row a').textContent).toContain('Mariana Torres');
    const notice = one(root(harness), '.arriba [role=alert]');
    expect(notice.textContent).toContain('No se pudo actualizar');

    one(notice, 'button').click();
    http.expectOne((r) => r.url === '/api/leads').flush({ items: [LEAD], nextCursor: null });
    http.expectOne('/api/leads/summary').flush(SUMMARY);
    await settle();
    harness.detectChanges();
    expect(root(harness).querySelector('.arriba [role=alert]')).toBeNull();
  });

  it('si falla actualizar Hoy, los conteos se quedan y se avisa', async () => {
    const harness = await signedIn('/');
    http.expectOne('/api/leads/summary').flush(SUMMARY);
    flushRecent();
    await settle();
    harness.detectChanges();

    // Al volver a la app se actualiza solo.
    let state: DocumentVisibilityState = 'hidden';
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state);
    document.dispatchEvent(new Event('visibilitychange'));
    state = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    visibility.mockRestore();
    http.expectOne('/api/leads/summary').flush(null, { status: 503, statusText: 'Unavailable' });
    flushRecent();
    // El modo también se vuelve a leer; si falla, se queda como estaba.
    http.expectOne('/api/work-mode').flush(null, { status: 503, statusText: 'Unavailable' });
    await settle();
    harness.detectChanges();

    expect(one(root(harness), 'a.st-nuevo').textContent).toContain('3');
    expect(one(root(harness), '[role=alert]').textContent).toContain('No se pudo actualizar');
  });

  it('la búsqueda va en la dirección y la barra regresa a Clientes con filtro y búsqueda', async () => {
    const harness = await signedIn('/clientes?estado=nuevo&buscar=Mariana');
    const list = http.expectOne((r) => r.url === '/api/leads');
    expect(list.request.params.get('q')).toBe('Mariana');
    list.flush({ items: [LEAD], nextCursor: null });
    // Con búsqueda, los conteos son de los que coinciden.
    http
      .expectOne((r) => r.url === '/api/leads/summary' && r.params.get('q') === 'Mariana')
      .flush({ ...SUMMARY, total: 1, counts: { ...SUMMARY.counts, nuevo: 1 } });
    await settle();
    harness.detectChanges();

    expect(one(root(harness), 'input[type=search]')).toHaveProperty('value', 'Mariana');
    expect(one(root(harness), '.filtros [aria-pressed=true]').textContent.trim()).toBe('Nuevo 1');

    await harness.navigateByUrl('/');
    http.expectOne('/api/leads/summary').flush(SUMMARY);
    flushRecent();
    harness.detectChanges();
    const link = one(root(harness), 'nav a[aria-label=Clientes]');
    expect(link.getAttribute('href')).toBe('/clientes?estado=nuevo&buscar=Mariana');
  });

  it('sin resultados, el vacío dice qué no coincidió y ofrece salidas', async () => {
    const harness = await signedIn('/clientes?estado=reservado&buscar=zzqq');
    http.expectOne((r) => r.url === '/api/leads').flush({ items: [], nextCursor: null });
    http.expectOne((r) => r.url === '/api/leads/summary').flush(SUMMARY);
    await settle();
    harness.detectChanges();

    const empty = one(root(harness), '.vacio');
    expect(empty.textContent).toContain('Nadie en Reservado coincide con «zzqq».');
    const exits = [...empty.querySelectorAll('button')].map((b) => b.textContent.trim());
    expect(exits).toEqual(['Borrar búsqueda', 'Ver todos']);

    one(empty, 'button').click();
    await settle();
    http.expectOne((r) => r.url === '/api/leads').flush({ items: [], nextCursor: null });
    http.expectOne((r) => r.url === '/api/leads/summary').flush(SUMMARY);
    await settle();
    harness.detectChanges();
    expect(one(root(harness), '.vacio').textContent).toContain('No hay clientes en Reservado.');
    expect(one(root(harness), 'input[type=search]')).toHaveProperty('value', '');
  });

  it('un cliente que no existe se dice con una salida a Clientes', async () => {
    const harness = await signedIn('/clientes/no_existe');
    http.expectOne((r) => r.url === '/api/leads').flush({ items: [], nextCursor: null });
    http.expectOne('/api/leads/summary').flush(SUMMARY);
    http
      .expectOne('/api/leads/no_existe')
      .flush({ error: 'not_found' }, { status: 404, statusText: 'Not Found' });
    await settle();
    harness.detectChanges();

    const detail = one(root(harness), 'oht-lead-detail-page');
    expect(detail.getAttribute('aria-label')).toBe('Cliente no encontrado');
    expect(one(detail, 'h1').textContent).toContain('No encontramos a este cliente');
    expect(one(detail, '.no-encontrado button').textContent).toContain('Ir a Clientes');
    // Sin cliente no hay estado, así que la barra no lleva color de estado.
    expect(one(detail, '.barra').className).not.toContain('st-perdido');
  });

  it('el detalle muestra lo de la lista, completa el resto y tiene sus tres pestañas', async () => {
    const harness = await signedIn('/clientes/tally_prueba');
    http.expectOne((r) => r.url === '/api/leads').flush({ items: [LEAD], nextCursor: null });
    http.expectOne('/api/leads/summary').flush(SUMMARY);
    http.expectOne('/api/leads/tally_prueba').flush({
      ...LEAD,
      phone: '55 5555 0101',
      phoneE164: '+525555550101',
      email: null,
      budget: 'De 5,000 a 7,000 USD',
      channel: 'TikTok',
      priority: null,
      notes: '',
      lostReason: null,
      missingFields: ['email'],
      samePhone: [],
      answers: [
        { label: 'edadesViajeros', name: 'Edades', value: '41, 39 y 15 años' },
        { label: '¿Algo más?', name: null, value: 'Con alberca' },
        { label: 'edadesCrucero', name: 'Edades', value: '9 y 6 años' },
      ],
      events: [],
    });
    await settle();
    harness.detectChanges();

    const detail = one(root(harness), 'oht-lead-detail-page');
    expect(detail.querySelector('h1')?.textContent).toContain('Mariana Torres');
    expect(detail.textContent).toContain('De 5,000 a 7,000 USD');
    // Lo que no llegó se dice en su propio campo, una sola vez.
    expect(detail.textContent).toMatch(/Correo\s*No llegó/);
    expect(detail.textContent).not.toContain('No llegó: correo');
    // Cuánto lleva esperando va en la cabecera.
    expect(detail.querySelector('.cabeza')?.textContent).toContain('llegó ayer');
    const tabs = [...detail.querySelectorAll('[role=tab]')].map((t) => t.textContent.trim());
    expect(tabs).toEqual(['Viaje', 'Respuestas', 'Historial']);
    // En modo hoja, sin barra de acciones.
    expect(detail.querySelector('oht-lead-actions .acciones')).toBeNull();

    one(detail, '#pestana-respuestas').click();
    harness.detectChanges();
    const answers = [...detail.querySelectorAll('#panel-respuestas dl > div')].map((g) =>
      [...g.querySelectorAll('dt, dd')].map((e) => e.textContent.trim()),
    );
    expect(answers).toEqual([
      ['Edades', '41, 39 y 15 años', '9 y 6 años'],
      ['¿Algo más?', 'Con alberca'],
    ]);
  });

  it('el cliente abierto queda marcado en la lista y las flechas recorren los renglones', async () => {
    const other = { ...LEAD, id: 'tally_otra', name: 'Paola Ríos' };
    const harness = await signedIn('/clientes/tally_otra');
    http.expectOne((r) => r.url === '/api/leads').flush({ items: [LEAD, other], nextCursor: null });
    http.expectOne('/api/leads/summary').flush(SUMMARY);
    http.expectOne('/api/leads/tally_otra').flush({
      ...other,
      phone: null,
      phoneE164: null,
      email: null,
      budget: null,
      channel: null,
      priority: null,
      notes: '',
      lostReason: null,
      missingFields: [],
      samePhone: [],
      answers: [],
      events: [],
    });
    await settle();
    harness.detectChanges();

    const rows = [...root(harness).querySelectorAll<HTMLElement>('oht-lead-row a')];
    expect(rows.map((r) => r.getAttribute('aria-current'))).toEqual([null, 'true']);

    const [first, second] = rows;
    if (!first || !second) throw new Error('Faltan renglones');
    first.focus();
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(second);
    second.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(document.activeElement).toBe(first);
  });

  describe('modo de trabajo (fase 2, tarea 1)', () => {
    async function home(mode: 'hoja' | 'app') {
      const harness = await signedIn('/', 'owner', mode);
      http.expectOne('/api/leads/summary').flush(SUMMARY);
      flushRecent();
      await settle();
      harness.detectChanges();
      return harness;
    }
    const line = (harness: RouterTestingHarness) =>
      root(harness).querySelector('dialog .modo-hoja');

    it('en modo hoja, la cuenta dice que los cambios se hacen en la hoja', async () => {
      const harness = await home('hoja');
      expect(line(harness)?.textContent.replace(/\s+/g, ' ').trim()).toBe(
        'Trabajando en la hoja: los cambios se hacen ahí.',
      );
    });

    it('en modo app no aparece, y al volver a la app se nota si cambió', async () => {
      const harness = await home('app');
      expect(line(harness)).toBeNull();

      let state: DocumentVisibilityState = 'hidden';
      const visibility = vi
        .spyOn(document, 'visibilityState', 'get')
        .mockImplementation(() => state);
      document.dispatchEvent(new Event('visibilitychange'));
      state = 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
      visibility.mockRestore();
      http.expectOne('/api/leads/summary').flush(SUMMARY);
      flushRecent();
      http.expectOne('/api/work-mode').flush({ mode: 'hoja' });
      await settle();
      harness.detectChanges();

      expect(line(harness)).not.toBeNull();
    });
  });

  describe('sin abrir (fase 2, tarea 1)', () => {
    const UNREAD = { ...LEAD, unread: true };
    const DETAIL = {
      phone: null,
      phoneE164: null,
      email: null,
      budget: null,
      channel: null,
      priority: null,
      notes: '',
      lostReason: null,
      missingFields: [],
      samePhone: [],
      answers: [],
      events: [],
    };

    it('va en negritas con punto azul y lo dice al lector de pantalla', async () => {
      const harness = await signedIn('/clientes');
      http.expectOne((r) => r.url === '/api/leads').flush({ items: [UNREAD], nextCursor: null });
      http.expectOne('/api/leads/summary').flush(SUMMARY);
      await settle();
      harness.detectChanges();

      const row = one(root(harness), 'oht-lead-row a');
      expect(row.classList).toContain('sin-abrir');
      expect(row.querySelector('.punto')).not.toBeNull();
      expect(row.textContent).toContain('sin abrir');
    });

    it('abrir el detalle lo marca como abierto y el renglón deja de marcarse', async () => {
      const harness = await signedIn('/clientes/tally_prueba');
      http.expectOne((r) => r.url === '/api/leads').flush({ items: [UNREAD], nextCursor: null });
      http.expectOne('/api/leads/summary').flush(SUMMARY);
      http.expectOne('/api/leads/tally_prueba').flush({ ...UNREAD, ...DETAIL });
      await settle();
      const read = http.expectOne('/api/leads/tally_prueba/read');
      expect(read.request.method).toBe('POST');
      read.flush(null, { status: 204, statusText: 'No Content' });
      await settle();
      harness.detectChanges();

      const row = one(root(harness), 'oht-lead-row a');
      expect(row.classList).not.toContain('sin-abrir');
      expect(row.querySelector('.punto')).toBeNull();
    });

    it('con la app instalada, abrir un cliente baja el número del ícono (fase 2, tarea 3)', async () => {
      const setAppBadge = vi.fn(() => Promise.resolve());
      Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
      Object.defineProperty(navigator, 'setAppBadge', { value: setAppBadge, configurable: true });
      Object.defineProperty(navigator, 'clearAppBadge', {
        value: vi.fn(() => Promise.resolve()),
        configurable: true,
      });
      try {
        await signedIn('/clientes/tally_prueba');
        // Al entrar.
        http.expectOne('/api/leads/unread-count').flush({ unread: 2 });
        http.expectOne((r) => r.url === '/api/leads').flush({ items: [UNREAD], nextCursor: null });
        http.expectOne('/api/leads/summary').flush(SUMMARY);
        http.expectOne('/api/leads/tally_prueba').flush({ ...UNREAD, ...DETAIL });
        await settle();
        http
          .expectOne('/api/leads/tally_prueba/read')
          .flush(null, { status: 204, statusText: 'No Content' });
        await settle();
        // Después de que el servidor lo registró.
        http.expectOne('/api/leads/unread-count').flush({ unread: 1 });
        await settle();
        expect(setAppBadge.mock.calls).toEqual([[2], [1]]);
      } finally {
        for (const name of ['standalone', 'setAppBadge', 'clearAppBadge'])
          Reflect.deleteProperty(navigator, name);
      }
    });

    it('un cliente ya abierto no vuelve a avisar a la API', async () => {
      await signedIn('/clientes/tally_prueba');
      http.expectOne((r) => r.url === '/api/leads').flush({ items: [LEAD], nextCursor: null });
      http.expectOne('/api/leads/summary').flush(SUMMARY);
      http.expectOne('/api/leads/tally_prueba').flush({ ...LEAD, ...DETAIL });
      await settle();
      http.expectNone('/api/leads/tally_prueba/read');
    });
  });

  it('la invitación toma el código del # y lo quita de la barra', async () => {
    history.replaceState(null, '', '/invitacion#ABCDE-FGHJK-MNPQR-STVWX');
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/invitacion');
    harness.detectChanges();
    await harness.fixture.whenStable();

    const input = harness.routeNativeElement?.querySelector('input');
    expect(input?.value).toBe('ABCDE-FGHJK-MNPQR-STVWX');
    expect(window.location.hash).toBe('');
    expect(harness.routeNativeElement?.textContent).toContain('Código de invitación');
  });

  it('recuperar pide un código de recuperación', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/recuperar');
    expect(harness.routeNativeElement?.textContent).toContain('Código de recuperación');
  });
  describe('cerrar sesión', () => {
    async function signedInHome() {
      const harness = await signedIn('/');
      http.expectOne('/api/leads/summary').flush(SUMMARY);
      flushRecent();
      const el = root(harness);
      one(el, 'button.cuenta').click();
      harness.detectChanges();
      one(el, 'dialog .boton:not(.secundario)').click();
      await settle();
      return harness;
    }

    it('cuando el servidor confirma, va a /entrar', async () => {
      const harness = await signedInHome();
      http.expectOne('/api/auth/logout').flush({ status: 'signed_out' });
      await settle();
      await harness.fixture.whenStable();

      expect(TestBed.inject(Router).url).toBe('/entrar');
    });

    it('sin conexión se queda en el inicio y lo dice: la sesión sigue abierta', async () => {
      const harness = await signedInHome();
      http.expectOne('/api/auth/logout').error(new ProgressEvent('error'));
      await settle();
      harness.detectChanges();

      expect(TestBed.inject(Router).url).toBe('/');
      expect(root(harness).querySelector('[role=alert]')?.textContent).toContain(
        'No se pudo cerrar la sesión',
      );
    });

    it('si la sesión ya no existía (401), también cuenta como cerrada', async () => {
      const harness = await signedInHome();
      http
        .expectOne('/api/auth/logout')
        .flush({ error: 'unauthorized' }, { status: 401, statusText: 'Unauthorized' });
      await settle();
      await harness.fixture.whenStable();

      expect(TestBed.inject(Router).url).toBe('/entrar');
    });
  });
});
