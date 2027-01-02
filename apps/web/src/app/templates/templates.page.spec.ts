// Fase 2, tarea 5: editar las plantillas de WhatsApp.

import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { MessageTemplate } from '@oht/shared';
import { AuthService } from '../auth/auth.service';
import { workModeInterceptor, WorkModeService } from '../mode/work-mode.service';
import { TemplatesPage } from './templates.page';

const TEMPLATE: MessageTemplate = {
  id: 'seguimiento',
  name: 'Dar seguimiento',
  body: 'Hola, {nombre}.',
  version: 3,
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('plantillas de WhatsApp', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<TemplatesPage>;
  const root = () => fixture.nativeElement as HTMLElement;
  const field = () => {
    const found = root().querySelector('textarea');
    if (!found) throw new Error('No hay campo');
    return found;
  };
  const button = (label: string) =>
    [...root().querySelectorAll('button')].find((b) => b.textContent.trim() === label);

  async function render() {
    await settle();
    fixture.detectChanges();
  }
  function write(value: string) {
    field().value = value;
    field().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }
  const expectSave = () => http.expectOne('/api/templates/seguimiento');

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([workModeInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(WorkModeService).mode.set('app');
    const auth = TestBed.inject(AuthService).refresh();
    http.expectOne('/api/auth/me').flush({ name: 'Persona de Prueba', role: 'owner' });
    await auth;
    fixture = TestBed.createComponent(TemplatesPage);
    http.expectOne('/api/templates').flush({ templates: [TEMPLATE] });
    await render();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    http.verify();
  });

  it('inserta un dato donde está el cursor y guarda con la versión vista', async () => {
    expect(button('Guardar')?.disabled).toBe(true);
    field().setSelectionRange(5, 5);
    button('destino')?.click();
    fixture.detectChanges();
    expect(field().value).toBe('Hola,{destino} {nombre}.');
    button('Guardar')?.click();
    const request = expectSave();
    expect(request.request.body).toEqual({
      version: 3,
      name: 'Dar seguimiento',
      body: 'Hola,{destino} {nombre}.',
    });
    request.flush({ template: { ...TEMPLATE, body: 'Hola,{destino} {nombre}.', version: 4 } });
    await render();
    expect(root().querySelector('.guardada')).not.toBeNull();
    expect(button('Guardar')?.disabled).toBe(true);
    expect(fixture.componentInstance.canLeave()).toBe(true);
  });

  it('no manda un dato que no existe ni un mensaje vacío', () => {
    write('Tu hotel: {hotel}');
    button('Guardar')?.click();
    fixture.detectChanges();
    expect(root().querySelector('.error-campo')?.textContent).toContain('«{hotel}»');
    write(' ');
    button('Guardar')?.click();
    fixture.detectChanges();
    expect(root().querySelector('.error-campo')?.textContent).toContain('necesita un nombre');
  });

  it('si cambió en otro dispositivo, conserva lo escrito y muestra la otra', async () => {
    write('Mi versión');
    button('Guardar')?.click();
    expectSave().flush(
      { error: 'conflict', template: { ...TEMPLATE, body: 'La otra', version: 7 } },
      { status: 409, statusText: 'Conflict' },
    );
    await render();
    expect(field().value).toBe('Mi versión');
    expect(root().querySelector('.otra')?.textContent).toBe('La otra');
    button('Guardar')?.click();
    const again = expectSave();
    expect(again.request.body).toMatchObject({ version: 7, body: 'Mi versión' });
    again.flush({ template: { ...TEMPLATE, body: 'Mi versión', version: 8 } });
    await render();
    expect(root().querySelector('.otra')).toBeNull();
  });

  it('sin red o en modo hoja, lo escrito se queda', async () => {
    write('Mi versión');
    button('Guardar')?.click();
    expectSave().error(new ProgressEvent('error'));
    await render();
    expect(root().querySelector('[role=alert]')?.textContent).toContain('No se guardó');
    button('Reintentar')?.click();
    expectSave().flush({ error: 'sheet_mode' }, { status: 409, statusText: 'Conflict' });
    await render();
    expect(field().value).toBe('Mi versión');
    expect(field().readOnly).toBe(true);
    expect(button('Guardar')).toBeUndefined();
    expect(root().textContent).toContain('este cambio no se guardó');
  });

  it('avisa antes de salir con cambios sin guardar', () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    expect(fixture.componentInstance.canLeave()).toBe(true);
    expect(ask).not.toHaveBeenCalled();
    write('Mi versión');
    expect(fixture.componentInstance.canLeave()).toBe(false);
  });
});
