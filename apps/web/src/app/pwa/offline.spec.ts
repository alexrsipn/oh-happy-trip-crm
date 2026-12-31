import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../app.routes';
import { safeReturnUrl } from '../pages/offline.page';
import { AccountSheet } from '../shell/account-sheet';
import { connectionInterceptor } from './connection.service';
import { isStandalone } from './display-mode';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('abrir sin red', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        provideHttpClient(withInterceptors([connectionInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('sin red no manda a Entrar: dice «Sin conexión» y recuerda a dónde iba', async () => {
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl('/clientes?estado=nuevo');
    await settle();
    http.expectOne('/api/auth/me').error(new ProgressEvent('error'));
    await navigation;
    const router = TestBed.inject(Router);
    expect(router.url).toBe('/sin-conexion?volver=%2Fclientes%3Festado%3Dnuevo');
    expect((harness.fixture.nativeElement as HTMLElement).textContent).toContain('Sin conexión');
  });

  it('con la API respondiendo que no hay sesión, a Entrar como siempre', async () => {
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl('/');
    await settle();
    http.expectOne('/api/auth/me').flush(null, { status: 401, statusText: 'Unauthorized' });
    await navigation;
    expect(TestBed.inject(Router).url).toBe('/entrar');
  });

  it('«Reintentar» sin sesión lleva a Entrar; sin red se queda', async () => {
    const harness = await RouterTestingHarness.create('/sin-conexion?volver=%2Fclientes');
    const host = harness.fixture.nativeElement as HTMLElement;
    const retry = () => {
      host.querySelector<HTMLButtonElement>('oht-offline-state button')?.click();
    };

    retry();
    http.expectOne('/api/auth/me').error(new ProgressEvent('error'));
    await settle();
    expect(TestBed.inject(Router).url).toBe('/sin-conexion?volver=%2Fclientes');

    retry();
    http.expectOne('/api/auth/me').flush(null, { status: 401, statusText: 'Unauthorized' });
    await settle();
    await harness.fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/entrar');
  });
});

describe('a dónde volver', () => {
  it('solo rutas de la propia app', () => {
    expect(safeReturnUrl('/clientes/abc?x=1')).toBe('/clientes/abc?x=1');
    expect(safeReturnUrl(undefined)).toBe('/');
    expect(safeReturnUrl('https://otro.example')).toBe('/');
    expect(safeReturnUrl('//otro.example')).toBe('/');
    expect(safeReturnUrl('/\\otro.example')).toBe('/');
  });
});

describe('instalar', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete (navigator as Navigator & { standalone?: boolean }).standalone;
  });

  it('reconoce la app instalada en iOS y en los demás navegadores', () => {
    expect(isStandalone()).toBe(false);
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
    expect(isStandalone()).toBe(true);
    delete (navigator as Navigator & { standalone?: boolean }).standalone;
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    expect(isStandalone()).toBe(true);
  });

  function sheet() {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(AccountSheet);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const install = () =>
      [...host.querySelectorAll('button')].find((b) =>
        b.textContent.includes('Instalar en el iPhone'),
      );
    return { fixture, host, install };
  }

  it('en el navegador, la cuenta ofrece la guía de tres pasos y «Listo» regresa', () => {
    const { fixture, host, install } = sheet();
    install()?.click();
    fixture.detectChanges();
    expect(host.querySelectorAll('oht-install-guide li')).toHaveLength(3);
    expect(host.textContent).toContain('te pedirá entrar una vez más');

    [...host.querySelectorAll('button')].find((b) => b.textContent.includes('Listo'))?.click();
    fixture.detectChanges();
    expect(host.querySelector('oht-install-guide')).toBeNull();
    expect(install()).toBeDefined();
  });

  it('instalada, la cuenta no la ofrece', () => {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
    expect(sheet().install()).toBeUndefined();
  });
});
