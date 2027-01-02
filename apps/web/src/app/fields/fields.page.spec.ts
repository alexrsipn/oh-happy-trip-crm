import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { FormQuestionView } from '@oht/shared';
import { FieldsPage } from './fields.page';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const NOW = new Date().toISOString();
const OLD = new Date(Date.now() - 60 * 86_400_000).toISOString();

// Preguntas y avisos inventados.
const QUESTIONS: FormQuestionView[] = [
  {
    formId: 'form_prueba',
    key: 'question_telNuevo',
    label: 'Número de WhatsApp',
    type: 'INPUT_PHONE_NUMBER',
    field: null,
    customName: null,
    firstSeenAt: NOW,
    lastSeenAt: NOW,
  },
  {
    formId: 'form_prueba',
    key: 'question_telViejo',
    label: 'Teléfono de contacto',
    type: 'INPUT_PHONE_NUMBER',
    field: 'phone',
    customName: null,
    firstSeenAt: OLD,
    lastSeenAt: OLD,
  },
];
const ALERT = { id: 'a1', message: 'Falta una pregunta para «teléfono».', createdAt: NOW };

describe('Campos', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<FieldsPage>;

  const el = () => fixture.nativeElement as HTMLElement;

  async function open() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(FieldsPage);
    http.expectOne('/api/admin/questions').flush({ questions: QUESTIONS });
    http.expectOne('/api/admin/alerts').flush({ alerts: [ALERT] });
    await settle();
    fixture.detectChanges();
  }

  async function choose(index: number, value: string) {
    const select = el().querySelectorAll('select')[index];
    if (!select) throw new Error('Sin selector');
    select.value = value;
    select.dispatchEvent(new Event('change'));
    await settle();
  }

  const status = () => el().querySelector('[role=status]')?.textContent.trim();

  afterEach(() => {
    http.verify();
  });

  it('lista las preguntas con su texto, cuándo llegaron y su campo, y los avisos', async () => {
    await open();
    const rows = [...el().querySelectorAll('.pregunta')];
    expect(rows.map((r) => r.querySelector('label')?.textContent.trim())).toEqual([
      'Número de WhatsApp',
      'Teléfono de contacto',
    ]);
    expect(rows[0]?.textContent).toContain('Teléfono · recibida hoy');
    expect(rows[1]?.classList).toContain('vieja');
    expect(rows[1]?.textContent).toContain('ya no llega');
    const selects = [...el().querySelectorAll('select')];
    expect(selects.map((s) => s.value)).toEqual(['', 'phone']);
    // Cada selector se nombra con el texto de su pregunta.
    const label = el().querySelector(`label[for="${selects[0]?.id ?? ''}"]`);
    expect(label?.textContent.trim()).toBe('Número de WhatsApp');
    expect(el().querySelector('.avisos')?.textContent).toContain('Falta una pregunta');
  });

  it('asignar guarda con el campo anterior y completa los clientes por lotes', async () => {
    await open();
    await choose(0, 'phone');

    const put = http.expectOne('/api/admin/questions/form_prueba/question_telNuevo');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ field: 'phone', previous: null });
    put.flush({ question: { ...QUESTIONS[0], field: 'phone' }, pending: 25 });
    await settle();

    const first = http.expectOne('/api/admin/reprocess');
    expect(first.request.body).toEqual({ formId: 'form_prueba', field: 'phone', cursor: null });
    first.flush({ processed: 20, filled: 20, created: 0, failed: 0, nextCursor: 's20' });
    await settle();
    fixture.detectChanges();
    expect(status()).toBe('Completando clientes: 20 de 25');
    expect(el().querySelector('select')?.disabled).toBe(true);

    const second = http.expectOne('/api/admin/reprocess');
    expect(second.request.body).toMatchObject({ cursor: 's20' });
    second.flush({ processed: 5, filled: 3, created: 1, failed: 0, nextCursor: null });
    await settle();
    http.expectOne('/api/admin/alerts').flush({ alerts: [] });
    await settle();
    fixture.detectChanges();

    expect(status()).toBe(
      'Listo: se completaron 24 clientes. Los demás no traían esa pregunta con respuesta.',
    );
    expect(el().querySelector('select')?.disabled).toBe(false);
    expect(el().querySelector('.avisos')).toBeNull();
  });

  it('si otra sesión ya la cambió (409), lo dice y recarga', async () => {
    await open();
    await choose(0, 'email');
    http
      .expectOne('/api/admin/questions/form_prueba/question_telNuevo')
      .flush({ error: 'conflict' }, { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne('/api/admin/questions').flush({ questions: QUESTIONS });
    http.expectOne('/api/admin/alerts').flush({ alerts: [ALERT] });
    await settle();
    fixture.detectChanges();

    expect(status()).toContain('Otra sesión cambió esta pregunta');
    expect(el().querySelector('select')?.value).toBe('');
  });

  it('si se corta la red a la mitad, «Reintentar» sigue desde el último lote', async () => {
    await open();
    await choose(0, 'phone');
    http
      .expectOne('/api/admin/questions/form_prueba/question_telNuevo')
      .flush({ question: { ...QUESTIONS[0], field: 'phone' }, pending: 25 });
    await settle();
    http
      .expectOne('/api/admin/reprocess')
      .flush({ processed: 20, filled: 20, created: 0, failed: 0, nextCursor: 's20' });
    await settle();
    http.expectOne('/api/admin/reprocess').error(new ProgressEvent('error'));
    await settle();
    http.expectOne('/api/admin/alerts').flush({ alerts: [] });
    await settle();
    fixture.detectChanges();
    expect(status()).toBe('Se detuvo en 20 de 25. Revisa tu conexión.');

    const retry = [...el().querySelectorAll<HTMLButtonElement>('.estado button')][0];
    retry?.click();
    await settle();
    const resumed = http.expectOne('/api/admin/reprocess');
    expect(resumed.request.body).toMatchObject({ cursor: 's20' });
    resumed.flush({ processed: 5, filled: 5, created: 0, failed: 0, nextCursor: null });
    await settle();
    fixture.detectChanges();
    expect(status()).toBe('Listo: se completaron 25 clientes.');
  });

  it('«Resuelto» cierra el aviso', async () => {
    await open();
    const button = el().querySelector<HTMLButtonElement>('.avisos button');
    button?.click();
    const req = http.expectOne('/api/admin/alerts/a1/resolve');
    expect(req.request.method).toBe('POST');
    req.flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    fixture.detectChanges();
    expect(el().querySelector('.avisos')).toBeNull();
  });
});
