// Fase 2, tarea 8: filtros, «Más de un año» y «Ya abrió» por grupos. Datos inventados.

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
import type {
  GroupsOpenedRequest,
  LeadDetail,
  LeadListItem,
  LeadStatusId,
  LeadSummary,
  WaitingGroup,
} from '@oht/shared';
import { EMPTY } from 'rxjs';
import { routes } from '../app.routes';
import { workModeInterceptor } from '../mode/work-mode.service';
import { ToastService } from '../ui/toast.service';
import { activeFilters } from './filters';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const FAR = `${String(new Date().getFullYear() + 3)}-07-19`;
const YEAR = FAR.slice(0, 4);

const item = (more: Partial<LeadListItem> = {}): LeadListItem => ({
  id: 'tally_lejos',
  name: 'Mariana Torres',
  destination: 'Disney World, FL',
  startDate: FAR,
  endDate: null,
  partySize: 5,
  status: 'nuevo',
  statusChangedAt: '2026-12-28T15:00:00.000Z',
  nextContactOn: null,
  createdAt: '2026-12-20T15:00:00.000Z',
  unread: false,
  ...more,
});

const detail = (status: LeadStatusId, startDate = FAR): LeadDetail => ({
  ...item({ status, startDate }),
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
});

const SUMMARY: LeadSummary = {
  total: 1,
  followUps: 0,
  counts: {
    nuevo: 1,
    contactado: 0,
    por_cotizar: 0,
    cotizacion_enviada: 0,
    reservado: 0,
    en_espera: 0,
    perdido: 0,
  },
};

const DISNEY: WaitingGroup = {
  key: `${YEAR}|Disney World, FL`,
  destination: 'Disney World, FL',
  year: YEAR,
  count: 23,
  review: true,
};
const GROUPS: WaitingGroup[] = [
  DISNEY,
  { key: 'sin_fecha', destination: null, year: null, count: 4, review: false },
];
const WAITING = [
  item({ id: 'w-1', status: 'en_espera', group: DISNEY.key }),
  item({ id: 'w-2', status: 'en_espera', startDate: null, group: 'sin_fecha' }),
];

describe('filtros y En espera (fase 2, tarea 8)', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  let clock = 0;
  let items: LeadListItem[] = [];
  let groups: WaitingGroup[] | undefined;
  let lead = detail('nuevo');
  let asked: TestRequest[] = [];

  beforeEach(() => {
    clock = 10_000;
    items = [item()];
    groups = undefined;
    lead = detail('nuevo');
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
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
    http.verify();
  });

  const root = () => harness.fixture.nativeElement as HTMLElement;
  const one = (selector: string): HTMLElement => {
    const found = root().querySelector<HTMLElement>(selector);
    if (!found) throw new Error(`No está ${selector}`);
    return found;
  };
  const button = (text: string, within = root()): HTMLButtonElement => {
    const found = [...within.querySelectorAll('button')].find((b) => b.textContent.includes(text));
    if (!found) throw new Error(`No está el botón ${text}`);
    return found;
  };
  const toast = () => TestBed.inject(ToastService).current();

  async function render() {
    await settle();
    harness.detectChanges();
    await settle();
    harness.detectChanges();
  }

  /** Contesta la lista, los conteos y el detalle; deja en `asked` lo que se pidió. */
  async function flushReads() {
    asked = [];
    for (let i = 0; i < 3; i++) {
      for (const r of http.match((q) => q.method === 'GET')) {
        asked.push(r);
        if (r.request.url === '/api/leads') {
          r.flush({ items, nextCursor: null, ...(groups && { groups }) });
        } else if (r.request.url === '/api/leads/summary') r.flush(SUMMARY);
        else if (r.request.url === '/api/templates') r.flush({ templates: [] });
        else r.flush(lead);
      }
      await render();
    }
  }
  const params = (url: string) =>
    asked.find((r) => r.request.url === url)?.request.params.toString() ?? 'no se pidió';

  async function open(url: string, mode: 'hoja' | 'app' = 'app') {
    harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl(url);
    await settle();
    http.expectOne('/api/auth/me').flush({ name: 'Persona de Prueba', role: 'owner' });
    await navigation;
    http.expectOne('/api/work-mode').flush({ mode });
    await flushReads();
  }

  function choose(selector: string, value: string) {
    const field = one(selector) as HTMLSelectElement | HTMLInputElement;
    field.value = value;
    field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input'));
    harness.detectChanges();
  }

  it('cada filtro activo se lee con su nombre', () => {
    const labels = (filters: Parameters<typeof activeFilters>[0]) =>
      activeFilters(filters).map((f) => f.label);
    expect(labels({ destination: 'otro', trip: 'lejos', priority: 'alta' })).toEqual([
      'Otro destino',
      'Más de un año',
      'Prioridad alta',
    ]);
    expect(labels({ from: '2027-07-01', to: '2027-08-31' })).toHaveLength(1);
    expect(labels({})).toEqual([]);
  });

  it('van en la dirección, se combinan con estado y búsqueda y se quitan con un toque', async () => {
    await open('/clientes?estado=nuevo&buscar=Mariana&destino=disney_world&prioridad=alta&viaje=x');
    const all = 'destination=disney_world&priority=alta&status=nuevo&q=Mariana';
    expect([...new URLSearchParams(params('/api/leads'))].sort()).toEqual(
      [...new URLSearchParams(all)].sort(),
    );
    expect(params('/api/leads/summary')).toContain('destination=disney_world&priority=alta');

    one('[aria-label="Quitar filtro: Disney World, FL"]').click();
    await render();
    await flushReads();
    expect(TestBed.inject(Router).url).toBe('/clientes?estado=nuevo&buscar=Mariana&prioridad=alta');
    expect(params('/api/leads')).not.toContain('destination');
  });

  it('la hoja revisa las fechas y aplica todo junto', async () => {
    await open('/clientes');
    one('[aria-label=Filtros]').click();
    harness.detectChanges();
    choose('#filtro-viaje', 'fechas');
    button('Ver clientes').click();
    harness.detectChanges();
    expect(one('#filtro-fechas-error').textContent).toContain('al menos una fecha');
    choose('#filtro-desde', '2027-08-01');
    choose('#filtro-hasta', '2027-07-01');
    button('Ver clientes').click();
    harness.detectChanges();
    expect(one('#filtro-fechas-error').textContent).toContain('posterior');
    choose('#filtro-hasta', '2027-08-31');
    choose('#filtro-destino', 'sin');
    button('Ver clientes').click();
    await render();
    await flushReads();
    expect(TestBed.inject(Router).url).toBe(
      '/clientes?destino=sin&desde=2027-08-01&hasta=2027-08-31',
    );
    expect(one('[aria-label="Filtros, 2 activos"]')).toBeTruthy();
  });

  it('Más de un año: se marca y se sugiere En espera, sin cambiarlo solo', async () => {
    await open('/clientes/tally_lejos');
    expect(one('oht-lead-row').textContent).toContain('Más de un año');
    expect(one('.cabeza').textContent).toContain('Más de un año');
    http.expectNone((r) => r.method === 'POST' && r.url.endsWith('/actions'));
    button('Pasar a En espera', one('oht-far-trip')).click();
    const sent = http.expectOne('/api/leads/tally_lejos/actions');
    expect(sent.request.body).toMatchObject({ action: 'wait', version: 1 });
    lead = { ...detail('en_espera'), version: 2 };
    sent.flush({ lead });
    await render();
    await flushReads();
    expect(root().querySelector('oht-far-trip')).toBeNull();
    expect(one('.cabeza').textContent).not.toContain('Más de un año');
  });

  it('en modo hoja se ve la marca y los grupos, sin sugerencia ni «Ya abrió»', async () => {
    await open('/clientes/tally_lejos', 'hoja');
    expect(one('.cabeza').textContent).toContain('Más de un año');
    expect(root().querySelector('oht-far-trip')).toBeNull();
    items = WAITING;
    groups = GROUPS;
    const going = harness.navigateByUrl('/clientes?estado=en_espera');
    await going;
    await flushReads();
    expect([...root().querySelectorAll('h2.grupo')]).toHaveLength(2);
    expect(root().querySelector('.abrio')).toBeNull();
  });

  describe('Ya abrió', () => {
    const PATH = '/api/leads/waiting/opened';
    const sheet = () => root().querySelector<HTMLElement>('oht-waiting-sheet dialog[open]');
    const submit = () => {
      one('oht-waiting-sheet button[type=submit]').click();
      harness.detectChanges();
    };

    beforeEach(async () => {
      items = WAITING;
      groups = GROUPS;
      await open('/clientes?estado=en_espera');
    });

    function pick() {
      one('.abrio').click();
      harness.detectChanges();
      one('oht-waiting-sheet input[type=checkbox]').click();
      harness.detectChanges();
    }

    it('muestra los grupos, con señal y sin fecha aparte; con filtros no se ofrece', async () => {
      const titles = [...root().querySelectorAll('h2.grupo')].map((h) =>
        h.textContent.replace(/\s+/g, ' ').trim(),
      );
      expect(titles).toEqual([`Disney World, FL ${YEAR} 23`, 'Sin fecha 4']);
      expect(root().querySelectorAll('.revisar')).toHaveLength(1);
      one('.abrio').click();
      harness.detectChanges();
      expect(root().querySelectorAll('oht-waiting-sheet input')).toHaveLength(1);
      const going = harness.navigateByUrl('/clientes?estado=en_espera&prioridad=alta');
      await going;
      await flushReads();
      expect(root().querySelector('.abrio')).toBeNull();
    });

    it('un doble toque no confirma; si se corta la red, reintenta con el mismo id', async () => {
      pick();
      expect(one('oht-waiting-sheet button[type=submit]').textContent).toContain(
        'Pasar 23 clientes a Por cotizar',
      );
      submit();
      submit();
      http.expectNone(PATH);
      clock += 2000;
      submit();
      submit();
      const first = http.expectOne(PATH);
      const body = first.request.body as GroupsOpenedRequest;
      expect(body).toMatchObject({ groups: [DISNEY.key], expected: 23 });
      first.error(new ProgressEvent('error'));
      await render();
      button('Reintentar', sheet() ?? undefined).click();
      const second = http.expectOne(PATH);
      expect(second.request.body).toEqual(body);
      second.flush({ moved: 23 });
      await render();
      await flushReads();
      expect(sheet()).toBeNull();
      expect(toast()?.message).toBe('23 clientes pasaron a Por cotizar');

      toast()?.action?.run();
      const undo = http.expectOne('/api/leads/waiting/undo');
      expect(undo.request.body).toMatchObject({ openedId: body.requestId });
      undo.flush({ restored: 22, kept: 1 });
      await render();
      await flushReads();
      expect(toast()?.message).toBe(
        '22 clientes regresaron a En espera. 1 cliente cambió después y no se tocó.',
      );
    });

    it('si el número cambió, no pasa a nadie y muestra el nuevo', async () => {
      pick();
      submit();
      clock += 2000;
      submit();
      const now = [{ ...DISNEY, count: 24 }];
      groups = now;
      http
        .expectOne(PATH)
        .flush({ error: 'groups_changed', groups: now }, { status: 409, statusText: 'Conflict' });
      await render();
      await flushReads();
      expect(sheet()?.textContent).toContain('no se pasó a nadie');
      expect(one('oht-waiting-sheet button[type=submit]').textContent).toContain('24 clientes');
    });
  });
});
