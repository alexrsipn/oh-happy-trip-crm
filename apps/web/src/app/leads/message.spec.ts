// Fase 2, tarea 5: el mensaje de WhatsApp. Datos inventados.

import { fillTemplate, firstName, type MessageLead, messageText, whatsappLink } from './message';

const LEAD: MessageLead = {
  name: 'Mariana Torres Gil',
  destination: 'Disney World, FL',
  startDate: '2027-07-19',
  endDate: '2027-07-25',
  partySize: 5,
  budget: 'De 3,000 a 5,000 USD',
};
const EMPTY: MessageLead = {
  name: null,
  destination: ' ',
  startDate: null,
  endDate: null,
  partySize: null,
  budget: null,
};
const fill = (body: string, lead = LEAD) => messageText(fillTemplate(body, lead, 2027));

describe('mensaje de WhatsApp', () => {
  it('pone cada dato del cliente', () => {
    expect(fill('{nombre}: {destino}, {fechas}, {personas}, {presupuesto}. {nombre}')).toBe(
      'Mariana: Disney World, FL, 19 al 25 jul, 5, De 3,000 a 5,000 USD. Mariana',
    );
  });

  it('lo que falta dice «por confirmar» y queda marcado; nunca un hueco', () => {
    const parts = fillTemplate('{destino} {fechas} {personas} {presupuesto}', EMPTY, 2027);
    expect(messageText(parts)).toBe('por confirmar por confirmar por confirmar por confirmar');
    expect(parts.flatMap((p) => p.missing ?? [])).toEqual([
      'destino',
      'fechas',
      'personas',
      'presupuesto',
    ]);
  });

  it('sin nombre, el saludo queda sin él', () => {
    expect(fill('Hola, {nombre}. ¿Dudas?', EMPTY)).toBe('Hola. ¿Dudas?');
    expect(fill('¡Hola {nombre}!\n\nSigo aquí', EMPTY)).toBe('¡Hola!\n\nSigo aquí');
    expect(fill('Hola\n{nombre}, ¿dudas?', EMPTY)).toBe('Hola\n¿dudas?');
  });

  it('lo que escribió el cliente no se interpreta como plantilla', () => {
    expect(fill('{destino}|{presupuesto}', { ...LEAD, destination: '{presupuesto} $&' })).toBe(
      '{presupuesto} $&|De 3,000 a 5,000 USD',
    );
  });

  it('el primer nombre ignora emojis y signos', () => {
    expect(firstName('🌴 (Ana) López')).toBe('Ana');
    expect(firstName('  ')).toBeNull();
  });

  it('el enlace conserva acentos, saltos y emojis, y aguanta medio emoji', () => {
    const text = '¿Qué tal? 👨‍👩‍👧\n50% & más #1 + 2';
    const url = new URL(whatsappLink('+525555550101', text));
    expect(url.origin + url.pathname).toBe('https://wa.me/525555550101');
    expect(url.searchParams.get('text')).toBe(text);
    expect(() => whatsappLink('+525555550101', 'x\ud83d')).not.toThrow();
  });
});
