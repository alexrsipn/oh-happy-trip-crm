import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { BACK_ONLINE_MS, connectionInterceptor, ConnectionService } from './connection.service';

describe('conexión', () => {
  let http: HttpTestingController;
  let client: HttpClient;
  let connection: ConnectionService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([connectionInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(HttpClient);
    connection = TestBed.inject(ConnectionService);
  });

  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  /** Una llamada a la API que no llega: status 0, como sin red. */
  async function failByNetwork(url = '/api/leads') {
    const call = firstValueFrom(client.get(url)).catch((e: unknown) => e);
    http.expectOne(url).error(new ProgressEvent('error'));
    await call;
  }

  it('las llamadas a /api/ no pasan por el service worker; las demás sí', () => {
    void firstValueFrom(client.get('/api/leads'));
    void firstValueFrom(client.get('/manifest.webmanifest'));
    expect(http.expectOne('/api/leads').request.headers.get('ngsw-bypass')).toBe('true');
    expect(http.expectOne('/manifest.webmanifest').request.headers.has('ngsw-bypass')).toBe(false);
  });

  it('un error de red muestra «Sin conexión»; una respuesta de error no', async () => {
    const call = firstValueFrom(client.get('/api/leads')).catch(() => undefined);
    http.expectOne('/api/leads').flush(null, { status: 500, statusText: 'Error' });
    await call;
    expect(connection.online()).toBe(true);
    expect(connection.strip()).toBeNull();

    await failByNetwork();
    expect(connection.online()).toBe(false);
    expect(connection.strip()).toBe('offline');
  });

  it('al volver la red, la franja se pone verde, se va sola y avisa una vez', async () => {
    vi.useFakeTimers();
    const reconnected = vi.fn();
    connection.onReconnect(reconnected);
    await failByNetwork();

    const call = firstValueFrom(client.get('/api/leads'));
    http.expectOne('/api/leads').flush({});
    await call;
    expect(connection.strip()).toBe('back');
    expect(reconnected).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(BACK_ONLINE_MS);
    expect(connection.strip()).toBeNull();

    // Otra respuesta con red no vuelve a avisar.
    const again = firstValueFrom(client.get('/api/leads'));
    http.expectOne('/api/leads').flush({});
    await again;
    expect(reconnected).toHaveBeenCalledTimes(1);
  });

  it('sigue los eventos online y offline del navegador', () => {
    dispatchEvent(new Event('offline'));
    expect(connection.strip()).toBe('offline');
    dispatchEvent(new Event('online'));
    expect(connection.online()).toBe(true);
    expect(connection.strip()).toBe('back');
  });

  it('si se pierde la red otra vez, la franja verde no la tapa', async () => {
    vi.useFakeTimers();
    dispatchEvent(new Event('offline'));
    dispatchEvent(new Event('online'));
    await failByNetwork();
    vi.advanceTimersByTime(BACK_ONLINE_MS);
    expect(connection.strip()).toBe('offline');
  });
});
