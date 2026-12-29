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

const SUMMARY = { total: 5, counts: { ...ZERO, nuevo: 3, en_espera: 2 } };

// Persona y datos inventados.
const LEAD = {
  id: 'tally_prueba',
  name: 'Mariana Torres',
  destination: 'Disney World, FL',
  startDate: '2027-07-19',
  endDate: '2027-07-25',
  partySize: 5,
  status: 'nuevo',
  createdAt: '2026-12-28T15:00:00.000Z',
};

describe('rutas', () => {
  let http: HttpTestingController;

  beforeEach(() => {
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
    http.verify();
  });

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

  async function signedIn(url: string) {
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl(url);
    await settle();
    http.expectOne('/api/auth/me').flush({ name: 'Persona de Prueba', role: 'owner' });
    await navigation;
    harness.detectChanges();
    return harness;
  }

  it('con sesión, Hoy saluda y muestra las categorías con su conteo', async () => {
    const harness = await signedIn('/');
    http.expectOne('/api/leads/summary').flush(SUMMARY);
    await settle();
    harness.detectChanges();

    expect(TestBed.inject(Router).url).toBe('/');
    const text = root(harness).textContent;
    expect(text).toContain('Hola, Persona');
    expect(text).toContain('Por contactar');
    expect(text).toContain('Cotización enviada');
    // Fase 1: sin categorías que todavía no tienen datos.
    expect(text).not.toContain('Comisiones');
    expect(text).not.toContain('Tareas de hoy');
    const tile = one(root(harness), 'a.st-nuevo');
    expect(tile.textContent).toContain('3');
    expect(tile.getAttribute('href')).toBe('/clientes?estado=nuevo');
  });

  it('la barra lleva solo Hoy y Clientes', async () => {
    const harness = await signedIn('/');
    http.expectOne('/api/leads/summary').flush(SUMMARY);
    const links = [...root(harness).querySelectorAll('nav[aria-label=Secciones] a')].map((a) =>
      a.getAttribute('aria-label'),
    );
    expect(links).toEqual(['Hoy', 'Clientes']);
  });

  it('Clientes filtra por el estado de la dirección y escribe el estado en cada renglón', async () => {
    const harness = await signedIn('/clientes?estado=nuevo');
    const list = http.expectOne((r) => r.url === '/api/leads');
    expect(list.request.params.get('status')).toBe('nuevo');
    list.flush({ items: [LEAD], nextCursor: null });
    http.expectOne('/api/leads/summary').flush(SUMMARY);
    await settle();
    harness.detectChanges();

    const row = one(root(harness), 'oht-lead-row a');
    expect(row.textContent).toContain('Mariana Torres');
    expect(row.textContent).toContain('Nuevo.');
    expect(row.textContent).toContain('19 al 25 jul 2027, 5 personas');
    expect(row.getAttribute('href')).toBe('/clientes/tally_prueba?estado=nuevo');
    const pressed = one(root(harness), '.filtros [aria-pressed=true]');
    expect(pressed.textContent).toContain('Nuevo 3');
  });

  it('el detalle muestra lo de la lista, completa el resto y tiene sus tres pestañas', async () => {
    const harness = await signedIn('/clientes/tally_prueba');
    http.expectOne((r) => r.url === '/api/leads').flush({ items: [LEAD], nextCursor: null });
    http.expectOne('/api/leads/summary').flush(SUMMARY);
    http.expectOne('/api/leads/tally_prueba').flush({
      ...LEAD,
      phone: '55 5555 0101',
      email: null,
      budget: 'De 5,000 a 7,000 USD',
      channel: 'TikTok',
      priority: null,
      notes: '',
      lostReason: null,
      missingFields: ['email'],
      answers: [{ label: 'Edades de los viajeros', value: '41, 39, 15, 9 y 6 años' }],
      events: [],
    });
    await settle();
    harness.detectChanges();

    const detail = one(root(harness), 'oht-lead-detail-page');
    expect(detail.querySelector('h1')?.textContent).toContain('Mariana Torres');
    expect(detail.textContent).toContain('De 5,000 a 7,000 USD');
    expect(detail.textContent).toContain('No llegó: correo.');
    const tabs = [...detail.querySelectorAll('[role=tab]')].map((t) => t.textContent.trim());
    expect(tabs).toEqual(['Viaje', 'Respuestas', 'Historial']);
    // Fase 1: sin barra de acciones.
    expect(detail.textContent).not.toContain('WhatsApp');

    one(detail, '#pestana-respuestas').click();
    harness.detectChanges();
    expect(detail.textContent).toContain('Edades de los viajeros');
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
