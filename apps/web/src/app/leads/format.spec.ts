import type { LeadEditField } from '@oht/shared';
import {
  ageLabel,
  answerGroups,
  arrivedLabel,
  answerText,
  businessDate,
  daysBetween,
  eventText,
  initials,
  instantLabel,
  partyLabel,
  shortDate,
  tripDates,
} from './format';

describe('respuestas por nombre', () => {
  it('junta las del mismo nombre donde estaba la primera; sin nombre va el texto original', () => {
    expect(
      answerGroups([
        { label: 'parquesDisneyland', name: 'Parques', value: ['Disneyland'] },
        { label: '¿Algo más?', name: null, value: 'No' },
        { label: 'parquesUniversal', name: 'parques', value: ['Epic Universe'] },
        // Dos preguntas con el mismo texto y sin nombre no son la misma.
        { label: '¿Algo más?', name: null, value: 'Sí' },
      ]),
    ).toEqual([
      { title: 'Parques', values: [['Disneyland'], ['Epic Universe']] },
      { title: '¿Algo más?', values: ['No'] },
      { title: '¿Algo más?', values: ['Sí'] },
    ]);
  });
});

describe('fechas de viaje', () => {
  it('no se recorren un día: se leen como texto', () => {
    expect(shortDate('2027-01-01', 2026)).toBe('1 ene 2027');
    expect(shortDate('2026-12-31', 2026)).toBe('31 dic');
  });

  it('rangos dentro del mes, entre meses y entre años', () => {
    expect(tripDates('2027-07-19', '2027-07-25', 2026)).toBe('19 al 25 jul 2027');
    expect(tripDates('2026-06-28', '2026-07-03', 2026)).toBe('28 jun al 3 jul');
    expect(tripDates('2026-12-28', '2027-01-03', 2026)).toBe('28 dic 2026 al 3 ene 2027');
    expect(tripDates('2027-07-19', null, 2026)).toBe('19 jul 2027');
    expect(tripDates(null, null, 2026)).toBe('Fechas por definir');
  });

  it('días entre fechas por calendario', () => {
    expect(daysBetween('2026-12-28', '2027-01-02')).toBe(5);
  });
});

describe('antigüedad, en la hora de la Ciudad de México', () => {
  // 29 dic 2026, 01:00 en la Ciudad de México (UTC-6).
  const now = new Date('2026-12-29T07:00:00.000Z');

  it('las 23:00 del día anterior en México son «ayer», aunque en UTC ya sea hoy', () => {
    expect(businessDate('2026-12-29T05:00:00.000Z')).toBe('2026-12-28');
    expect(ageLabel('2026-12-29T05:00:00.000Z', now)).toBe('ayer');
  });

  it('hoy, hace unos días o la fecha', () => {
    expect(ageLabel('2026-12-29T06:30:00.000Z', now)).toBe('hoy');
    expect(arrivedLabel('2026-12-29T06:30:00.000Z', now)).toBe('llegó hoy');
    expect(arrivedLabel('2026-11-20T18:00:00.000Z', now)).toBe('llegó el 20 nov');
    expect(ageLabel('2026-12-24T18:00:00.000Z', now)).toBe('hace 5 días');
    expect(ageLabel('2026-10-01T18:00:00.000Z', now)).toBe('1 oct');
    expect(ageLabel('2025-10-01T18:00:00.000Z', now)).toBe('1 oct 2025');
  });

  it('el historial muestra día y hora locales', () => {
    expect(instantLabel('2026-12-29T05:42:00.000Z')).toBe('28 dic 2026, 23:42');
  });
});

describe('textos', () => {
  it('iniciales', () => {
    expect(initials('mariana torres lópez')).toBe('MT');
    expect(initials('Ángel')).toBe('Á');
    expect(initials(null)).toBe('?');
  });

  it('iniciales con emoji, signos o sin letras', () => {
    expect(initials('🌴 Ana Ruiz')).toBe('AR');
    expect(initials('(Ana) "Lu" Ruiz')).toBe('AL');
    expect(initials('ñandú 🏰')).toBe('Ñ');
    expect(initials('🙂 123')).toBe('?');
    expect(initials('   ')).toBe('?');
  });

  it('personas', () => {
    expect(partyLabel(1)).toBe('1 persona');
    expect(partyLabel(5)).toBe('5 personas');
    expect(partyLabel(null)).toBe('personas por definir');
  });

  it('respuestas', () => {
    expect(answerText(['Epcot', 'Magic Kingdom'])).toBe('Epcot, Magic Kingdom');
    expect(answerText(true)).toBe('Sí');
    expect(answerText(null)).toBe('Sin respuesta');
  });

  it('historial', () => {
    const base = { id: 'e', userName: null, createdAt: '2026-12-01T00:00:00.000Z' };
    expect(eventText({ ...base, type: 'created', fromStatus: null, toStatus: 'nuevo' })).toBe(
      'Llegó del formulario',
    );
    expect(
      eventText({ ...base, type: 'status_changed', fromStatus: 'nuevo', toStatus: 'contactado' }),
    ).toBe('Pasó de Nuevo a Contactado');
    expect(
      eventText({ ...base, type: 'created', userName: 'Ana', fromStatus: null, toStatus: 'nuevo' }),
    ).toBe('Se agregó a mano');
    const edited = (fields: LeadEditField[], nextContactOn: string | null = null) =>
      eventText({
        ...base,
        type: 'lead_edited',
        fromStatus: null,
        toStatus: null,
        edited: { fields, nextContactOn },
      });
    expect(edited(['name', 'reserved_on'])).toBe('Editó: Nombre, Fecha de reservación');
    expect(edited(['next_contact'], '2027-01-05')).toBe('Próximo contacto: 5 ene 2027');
    expect(edited(['next_contact'])).toBe('Quitó el próximo contacto');
  });
});
