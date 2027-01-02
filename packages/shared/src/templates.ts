// Plantillas de WhatsApp (docs/diseno.md, WhatsApp) y contrato de /api/templates.

import type { LeadStatusId } from './leads';

/** Igual que `message_templates` en migrations/0005_fase2_plantillas.sql, en el mismo orden. */
export const TEMPLATE_IDS = ['confirmar', 'seguimiento', 'antes_viaje', 'apertura'] as const;

export type TemplateId = (typeof TEMPLATE_IDS)[number];

export function isTemplateId(value: unknown): value is TemplateId {
  return (TEMPLATE_IDS as readonly unknown[]).includes(value);
}

/** La que se propone en cada estado; en cualquiera se puede elegir otra. */
export const TEMPLATE_FOR_STATUS: Record<LeadStatusId, TemplateId> = {
  nuevo: 'confirmar',
  contactado: 'confirmar',
  por_cotizar: 'confirmar',
  cotizacion_enviada: 'seguimiento',
  reservado: 'antes_viaje',
  en_espera: 'apertura',
  perdido: 'seguimiento',
};

/** Los datos del cliente que una plantilla puede llevar entre llaves, como `{nombre}`. */
export const TEMPLATE_VARIABLES = [
  'nombre',
  'destino',
  'fechas',
  'personas',
  'presupuesto',
] as const;

export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];

/** Lo que va entre llaves y no es un dato conocido: le llegaría tal cual al cliente. */
export function unknownVariables(body: string): string[] {
  return [...body.matchAll(/\{([^{}]*)\}/g)]
    .map((match) => match[1] ?? '')
    .filter((name) => !(TEMPLATE_VARIABLES as readonly string[]).includes(name));
}

export const TEMPLATE_MAX_NAME = 40;
export const TEMPLATE_MAX_BODY = 1500;

export interface MessageTemplate {
  id: TemplateId;
  name: string;
  body: string;
  version: number;
}

/** `GET /api/templates`. */
export interface TemplatesResponse {
  templates: MessageTemplate[];
}

/** Cuerpo de `PUT /api/templates/:id`. */
export interface TemplateUpdateRequest {
  /** La que se vio al empezar a editar: si ya cambió, 409. */
  version: number;
  name: string;
  body: string;
}

/** Respuesta 200 de `PUT /api/templates/:id`. */
export interface TemplateUpdateResponse {
  template: MessageTemplate;
}

/** Respuesta 409: alguien la cambió antes; `template` es como está ahora. */
export interface TemplateConflictResponse {
  error: 'conflict';
  template: MessageTemplate;
}

/** `unknown_variable`: el texto lleva entre llaves algo que no es un dato del cliente. */
export type TemplateErrorCode = 'invalid_request' | 'not_found' | 'conflict' | 'unknown_variable';
