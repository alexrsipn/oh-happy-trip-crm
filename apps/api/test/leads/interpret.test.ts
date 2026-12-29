import { describe, expect, it } from 'vitest';
import {
  interpretSubmission,
  parsePartySize,
  parseTripDate,
  type InterpretContext,
} from '../../src/leads/interpret';
import { FORM_ID, field, keyFor, payload, questionFields, removeField } from './helpers';

const context: InterpretContext = {
  formId: FORM_ID,
  questionFields,
  destinations: [
    { id: 'disneyland', formText: 'Disneyland, CA' },
    { id: 'disney_world', formText: 'Disney World, FL' },
  ],
};

describe('interpretSubmission con el envío real de la copia', () => {
  const result = interpretSubmission(payload(), context);

  it('llena los campos del lead', () => {
    expect(result.lead).toEqual({
      name: 'Persona de Prueba',
      phoneRaw: '+525500000000',
      phoneE164: '+525500000000',
      email: 'persona@example.com',
      destinationRaw: 'Disneyland, CA',
      destinationId: 'disneyland',
      startDate: '2027-02-11',
      endDate: '2027-02-21',
      partySize: 3,
      budgetRaw: '4000 a 5000 dólares',
      channel: 'TikTok',
    });
    expect(result.missingFields).toEqual([]);
    expect(result.alerts).toEqual([]);
  });

  it('traduce los ids de opción a su texto', () => {
    const servicios = result.answers.find((a) => a.label === 'serviciosAdicionalesDisneyland');
    expect(servicios?.value).toEqual([
      'Hotel Disney',
      'Entradas a parques',
      'Eventos especiales (Navidad, Halloween, etc)',
    ]);
    // Ningún valor conserva un id de opción (las llaves sí pueden llevar uno).
    expect(JSON.stringify(result.answers.map((a) => a.value))).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-/,
    );
  });

  it('omite los booleanos por opción de las casillas', () => {
    expect(result.answers.some((a) => a.key?.startsWith('question_o5aVjO_'))).toBe(false);
    expect(result.questions.some((q) => q.key.startsWith('question_PbWBqB_'))).toBe(false);
    expect(result.answers.some((a) => typeof a.value === 'boolean')).toBe(false);
  });

  it('guarda las preguntas vistas, contestadas o no, y deja fuera las respuestas vacías', () => {
    expect(result.questions).toHaveLength(28);
    expect(result.questions.find((q) => q.key === 'question_2lgx6D')).toEqual({
      key: 'question_2lgx6D',
      label: 'nacionalidad',
      type: 'INPUT_TEXT',
    });
    expect(result.answers.some((a) => a.key === 'question_2lgx6D')).toBe(false);
    expect(result.answers.every((a) => a.value !== null)).toBe(true);
  });

  it('conserva el campo calculado como respuesta propia', () => {
    expect(result.answers.find((a) => a.type === 'CALCULATED_FIELDS')?.value).toBe(
      'Persona de Prueba',
    );
  });
});

describe('casos del formulario', () => {
  it('sin asignaciones: lead vacío, respuestas completas y un aviso por campo clave', () => {
    const result = interpretSubmission(payload(), { ...context, questionFields: new Map() });

    expect(result.lead.name).toBeNull();
    expect(result.missingFields).toEqual(['name', 'phone', 'destination', 'start_date']);
    expect(result.alerts.map((a) => a.dedupeKey)).toEqual([
      `unmapped_field:${FORM_ID}:name`,
      `unmapped_field:${FORM_ID}:phone`,
      `unmapped_field:${FORM_ID}:destination`,
      `unmapped_field:${FORM_ID}:start_date`,
    ]);
    expect(result.answers.find((a) => a.label === 'contactoTelefono')?.value).toBe('+525500000000');
  });

  it('pregunta asignada sin respuesta: el campo falta, pero no hay aviso', () => {
    const p = payload();
    field(p, keyFor('start_date')).value = null;

    const result = interpretSubmission(p, context);

    expect(result.missingFields).toEqual(['start_date']);
    expect(result.alerts).toEqual([]);
  });

  it('varias preguntas para un campo: gana la primera con respuesta', () => {
    const p = payload();
    field(p, keyFor('name', 0)).value = null;
    field(p, keyFor('name', 1)).value = 'Otra Persona';
    field(p, keyFor('budget', 1)).value = ['78c9f9b6-9486-41ef-aa7a-d80adf697b6f'];

    const result = interpretSubmission(p, context);

    expect(result.lead.name).toBe('Otra Persona');
    expect(result.lead.budgetRaw).toBe('4000 a 5000 dólares');
  });

  it('valor de "Otro" sin opción correspondiente: se guarda el texto', () => {
    const p = payload();
    field(p, keyFor('channel')).value = ['Me lo recomendó un amigo'];

    const result = interpretSubmission(p, context);

    expect(result.lead.channel).toBe('Me lo recomendó un amigo');
  });

  it('fecha inválida y personas con texto', () => {
    const p = payload();
    field(p, keyFor('start_date')).value = '2027-02-30';
    field(p, keyFor('party_size')).value = '4';

    const result = interpretSubmission(p, context);

    expect(result.lead.startDate).toBeNull();
    expect(result.lead.partySize).toBe(4);
    expect(result.answers.find((a) => a.key === keyFor('start_date'))?.value).toBe('2027-02-30');
  });

  it('correo con mayúsculas se guarda en minúsculas; uno inválido queda vacío', () => {
    const p = payload();
    field(p, keyFor('email')).value = ' Persona@Example.COM ';
    expect(interpretSubmission(p, context).lead.email).toBe('persona@example.com');

    field(p, keyFor('email')).value = 'no-es-correo';
    expect(interpretSubmission(p, context).lead.email).toBeNull();
  });

  it('un payload sin campos no truena: lead vacío y avisos', () => {
    const result = interpretSubmission({ data: {} }, context);

    expect(result.answers).toEqual([]);
    expect(result.missingFields).toHaveLength(4);
  });

  it('pregunta borrada: la llave asignada ya no llega', () => {
    const p = payload();
    removeField(p, keyFor('phone'));

    const result = interpretSubmission(p, context);

    expect(result.lead.phoneRaw).toBeNull();
    expect(result.missingFields).toEqual(['phone']);
    expect(result.alerts.map((a) => a.dedupeKey)).toEqual([`unmapped_field:${FORM_ID}:phone`]);
  });
});

describe('parseTripDate', () => {
  it.each(['2027-02-11', '2028-02-29', '2027-12-31'])('acepta %s', (value) => {
    expect(parseTripDate(value)).toBe(value);
  });

  it.each(['2027-02-29', '2027-13-01', '2027-00-10', '11/02/2027', '2027-2-11', ''])(
    'rechaza %j',
    (value) => {
      expect(parseTripDate(value)).toBeNull();
    },
  );
});

describe('parsePartySize', () => {
  it.each([
    [3, 3],
    ['5', 5],
    [' 12 ', 12],
    [0, null],
    [-2, null],
    [2.5, null],
    ['cinco', null],
    ['5 personas', null],
    [null, null],
  ])('%j → %j', (value, expected) => {
    expect(parsePartySize(value)).toBe(expected);
  });
});
