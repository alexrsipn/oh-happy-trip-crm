// El mensaje de WhatsApp: una plantilla con los datos del cliente (docs/diseno.md, WhatsApp).

import { type LeadDetail, TEMPLATE_VARIABLES, type TemplateVariable } from '@oht/shared';
import { tripDates } from './format';

/** Un pedazo del mensaje. `missing`: el dato que falta; la vista previa lo resalta. */
export interface MessagePart {
  text: string;
  missing: TemplateVariable | null;
}

export type MessageLead = Pick<
  LeadDetail,
  'name' | 'destination' | 'startDate' | 'endDate' | 'partySize' | 'budget'
>;

const MISSING = 'por confirmar';

/** Con qué palabra se dice cada dato: en la lista de faltantes y en los botones del editor. */
export const VARIABLE_NAMES: Record<TemplateVariable, string> = {
  nombre: 'nombre',
  destino: 'destino',
  fechas: 'fechas',
  personas: 'personas',
  presupuesto: 'presupuesto',
};

/** La primera palabra con letras, sin los emojis o signos que la rodeen. */
export function firstName(name: string | null): string | null {
  const word = (name ?? '').split(/\s+/).find((w) => /\p{L}/u.test(w));
  return word?.replace(/^[^\p{L}]+|[^\p{L}\p{M}]+$/gu, '') ?? null;
}

function values(lead: MessageLead, year: number): Record<TemplateVariable, string | null> {
  const clean = (text: string | null) => (text?.trim() ? text.trim() : null);
  return {
    nombre: firstName(lead.name),
    destino: clean(lead.destination),
    fechas: lead.startDate ? tripDates(lead.startDate, lead.endDate, year) : null,
    personas: lead.partySize !== null && lead.partySize > 0 ? String(lead.partySize) : null,
    presupuesto: clean(lead.budget),
  };
}

/** Sin nombre, el saludo queda sin él: «Hola, {nombre}.» es «Hola.», no «Hola, por confirmar.» */
function withoutName(body: string): string {
  return body.replace(/^\{nombre\}[,.:]?[ \t]*/gm, '').replace(/,?[ \t]*\{nombre\}/g, '');
}

export function fillTemplate(body: string, lead: MessageLead, year: number): MessagePart[] {
  const data = values(lead, year);
  const source = data.nombre === null ? withoutName(body) : body;
  // Con paréntesis, split deja el nombre del dato en los lugares impares.
  return source
    .split(new RegExp(`\\{(${TEMPLATE_VARIABLES.join('|')})\\}`))
    .map((piece, i): MessagePart => {
      if (i % 2 === 0) return { text: piece, missing: null };
      const variable = piece as TemplateVariable;
      const value = data[variable];
      return value === null ? { text: MISSING, missing: variable } : { text: value, missing: null };
    })
    .filter((part) => part.text !== '');
}

export function messageText(parts: readonly MessagePart[]): string {
  return parts.map((part) => part.text).join('');
}

/** `phoneE164` como +525555550101. El enlace va sin «+» ni separadores. */
export function whatsappLink(phoneE164: string, text: string): string {
  // Medio emoji, que puede llegar en un texto del cliente, haría fallar encodeURIComponent.
  return `https://wa.me/${phoneE164.replace(/\D/g, '')}?text=${encodeURIComponent(text.toWellFormed())}`;
}
