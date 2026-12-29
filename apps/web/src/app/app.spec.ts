import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from './app.routes';

/** Deja correr el guard hasta que pida /api/auth/me. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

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

  it('con sesión, el inicio saluda y muestra el rol', async () => {
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl('/');
    await settle();
    http.expectOne('/api/auth/me').flush({ name: 'Persona de Prueba', role: 'owner' });
    await navigation;
    harness.detectChanges();

    expect(TestBed.inject(Router).url).toBe('/');
    expect(harness.routeNativeElement?.textContent).toContain('Hola, Persona de Prueba');
    expect(harness.routeNativeElement?.textContent).toContain('dueña');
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
});
