import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { workModeInterceptor, WorkModeService } from './work-mode.service';

describe('modo de trabajo', () => {
  let http: HttpTestingController;
  let client: HttpClient;
  let service: WorkModeService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([workModeInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(HttpClient);
    service = TestBed.inject(WorkModeService);
  });

  afterEach(() => {
    http.verify();
  });

  async function readAs(mode: unknown) {
    const done = service.refresh();
    http.expectOne('/api/work-mode').flush({ mode });
    await done;
  }

  it('empieza en hoja: ante la duda no se edita', () => {
    expect(service.mode()).toBe('hoja');
    expect(service.canEdit()).toBe(false);
  });

  it('lee el modo de la API e ignora un valor desconocido', async () => {
    await readAs('app');
    expect(service.canEdit()).toBe(true);
    await readAs('otro');
    expect(service.mode()).toBe('app');
  });

  it('un 409 sheet_mode pasa la app a hoja y el error llega a quien escribió', async () => {
    await readAs('app');
    const write = firstValueFrom(client.post('/api/leads/x/status', {}));
    http
      .expectOne('/api/leads/x/status')
      .flush({ error: 'sheet_mode' }, { status: 409, statusText: 'Conflict' });
    await expect(write).rejects.toMatchObject({ status: 409 });
    expect(service.mode()).toBe('hoja');
  });

  it('otro 409 (edición simultánea) no cambia el modo', async () => {
    await readAs('app');
    const write = firstValueFrom(client.post('/api/leads/x/status', {}));
    http
      .expectOne('/api/leads/x/status')
      .flush({ error: 'conflict' }, { status: 409, statusText: 'Conflict' });
    await expect(write).rejects.toMatchObject({ status: 409 });
    expect(service.mode()).toBe('app');
  });
});
