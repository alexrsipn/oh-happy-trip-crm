import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { FormQuestionView } from '@oht/shared';
import { FieldsPage } from './fields.page';
import { suggestNames } from './name-editor';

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

  async function open(questions = QUESTIONS) {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(FieldsPage);
    http.expectOne('/api/admin/questions').flush({ questions });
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
    expect(put.request.body).toEqual({
      field: 'phone',
      customName: null,
      previous: null,
      previousName: null,
    });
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

  describe('nombres propios (fase 2, tarea 9)', () => {
    const question = (key: string, customName: string | null): FormQuestionView => ({
      formId: 'form_prueba',
      key: `question_${key}`,
      label: key,
      type: 'TEXTAREA',
      field: null,
      customName,
      firstSeenAt: NOW,
      lastSeenAt: NOW,
    });
    const NAMED = [
      question('edadesViajeros', 'Edades'),
      question('edadesCrucero', null),
      question('parques', 'Parques'),
      ...QUESTIONS,
    ];
    const WRITE = ':escribir';

    const counter = () => el().querySelector('.contador')?.textContent.trim();
    const editor = () => el().querySelector('oht-name-editor');
    const select = (i: number) => el().querySelectorAll('select')[i];
    const shown = (i: number) => select(i)?.selectedOptions[0]?.textContent.trim();
    const pills = () =>
      [...el().querySelectorAll('.sugerencias button')].map((b) => b.textContent.trim());
    const fieldError = () => editor()?.querySelector('.error-campo')?.textContent.trim();

    function write(text: string) {
      const input = editor()?.querySelector('input');
      if (!input) throw new Error('Sin texto');
      input.value = text;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }
    async function save() {
      editor()?.querySelector<HTMLButtonElement>('button[type=submit]')?.click();
      await settle();
      fixture.detectChanges();
    }
    async function startNaming(i: number) {
      await choose(i, WRITE);
      fixture.detectChanges();
    }

    it('cuenta las preguntas sin campo ni nombre', async () => {
      await open(NAMED);
      expect(counter()).toBe('2 preguntas sin campo ni nombre');
      expect(shown(0)).toBe('Edades');
    });

    it('con todas resueltas, el contador no aparece', async () => {
      await open([question('edadesViajeros', 'Edades')]);
      expect(counter()).toBeUndefined();
    });

    it('sugiere nombres usados, guarda el elegido y actualiza el contador', async () => {
      await open(NAMED);
      await startNaming(1);
      expect(shown(1)).toBe('Nombre propio…');
      expect(pills()).toEqual(['Edades', 'Parques']);
      write('ÉDA');
      expect(pills()).toEqual(['Edades']);
      el().querySelector<HTMLButtonElement>('.sugerencias button')?.click();
      fixture.detectChanges();
      await save();

      const put = http.expectOne('/api/admin/questions/form_prueba/question_edadesCrucero');
      expect(put.request.body).toEqual({
        field: null,
        customName: 'Edades',
        previous: null,
        previousName: null,
      });
      put.flush({ question: question('edadesCrucero', 'Edades'), pending: 0 });
      await settle();
      // Un nombre no reprocesa clientes: http.verify() confirma que no hay otra petición.
      http.expectOne('/api/admin/alerts').flush({ alerts: [ALERT] });
      await settle();
      fixture.detectChanges();
      expect(editor()).toBeNull();
      expect(shown(1)).toBe('Edades');
      expect(status()).toBe('Guardado.');
      expect(counter()).toBe('1 pregunta sin campo ni nombre');
    });

    it('renombrar empieza con el nombre actual y lo manda como anterior', async () => {
      await open(NAMED);
      await startNaming(0);
      expect(editor()?.querySelector('input')?.value).toBe('Edades');
      write('  Edades   de viajeros ');
      await save();
      const put = http.expectOne('/api/admin/questions/form_prueba/question_edadesViajeros');
      expect(put.request.body).toMatchObject({
        customName: 'Edades de viajeros',
        previousName: 'Edades',
      });
      put.flush({ question: question('edadesViajeros', 'Edades de viajeros'), pending: 0 });
      await settle();
      http.expectOne('/api/admin/alerts').flush({ alerts: [ALERT] });
      await settle();
      fixture.detectChanges();
      expect(shown(0)).toBe('Edades de viajeros');
    });

    it('no acepta el nombre de un campo, uno vacío ni uno sin letras', async () => {
      await open(NAMED);
      await startNaming(1);
      write('telefono');
      await save();
      expect(fieldError()).toBe('«Teléfono» es un campo de la app. Elígelo en la lista de arriba.');
      write('   ');
      await save();
      expect(fieldError()).toBe('Escribe un nombre.');
      write('¿?');
      await save();
      expect(fieldError()).toBe('Usa al menos una letra o un número.');
    });

    it('cancelar regresa el selector a lo que tenía y no guarda', async () => {
      await open(NAMED);
      await startNaming(0);
      write('Otra cosa');
      editor()?.querySelector<HTMLButtonElement>('button.secundario')?.click();
      fixture.detectChanges();
      expect(editor()).toBeNull();
      expect(shown(0)).toBe('Edades');
      // Y guardar el mismo nombre tampoco manda nada.
      await startNaming(0);
      await save();
      expect(editor()).toBeNull();
      expect(shown(0)).toBe('Edades');
    });

    it('sin red conserva lo escrito; con 409 cierra y muestra como quedó', async () => {
      await open(NAMED);
      await startNaming(1);
      write('Edades del crucero');
      await save();
      const path = '/api/admin/questions/form_prueba/question_edadesCrucero';
      http.expectOne(path).error(new ProgressEvent('error'));
      await settle();
      fixture.detectChanges();
      expect(status()).toContain('vuelve a tocar Guardar');
      expect(editor()?.querySelector('input')?.value).toBe('Edades del crucero');

      await save();
      http.expectOne(path).flush({ error: 'conflict' }, { status: 409, statusText: 'Conflict' });
      await settle();
      http
        .expectOne('/api/admin/questions')
        .flush({ questions: NAMED.map((q, i) => (i === 1 ? { ...q, customName: 'Niños' } : q)) });
      http.expectOne('/api/admin/alerts').flush({ alerts: [ALERT] });
      await settle();
      fixture.detectChanges();
      expect(editor()).toBeNull();
      expect(shown(1)).toBe('Niños');
    });

    it('pasar de nombre a un campo que falla regresa al nombre', async () => {
      await open(NAMED);
      await choose(0, 'email');
      const put = http.expectOne('/api/admin/questions/form_prueba/question_edadesViajeros');
      expect(put.request.body).toMatchObject({
        field: 'email',
        customName: null,
        previousName: 'Edades',
      });
      put.error(new ProgressEvent('error'));
      await settle();
      fixture.detectChanges();
      expect(shown(0)).toBe('Edades');
    });
  });
});

describe('suggestNames', () => {
  it('primero los que empiezan igual, sin repetir por acentos ni pasar de cinco', () => {
    expect(
      suggestNames(['Hotel preferido', 'Tipo de hotel', 'HOTEL PREFERIDO', 'Visa'], 'hot'),
    ).toEqual(['Hotel preferido', 'Tipo de hotel']);
    expect(suggestNames(['a1', 'a2', 'a3', 'a4', 'a5', 'a6'], 'a')).toHaveLength(5);
    // Lo que ya está escrito completo no se sugiere.
    expect(suggestNames(['Edades'], 'edades')).toEqual([]);
  });
});
