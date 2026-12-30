// Contrato de /api/admin/* (pantalla «Campos», solo admin) entre la API y la web.

/** Campos del lead que una pregunta de Tally puede alimentar. Igual que el CHECK de la migración. */
export const LEAD_FIELDS = [
  'name',
  'phone',
  'email',
  'destination',
  'start_date',
  'end_date',
  'party_size',
  'budget',
  'channel',
] as const;

export type LeadField = (typeof LEAD_FIELDS)[number];

export const LEAD_FIELD_NAMES: Record<LeadField, string> = {
  name: 'Nombre',
  phone: 'Teléfono',
  email: 'Correo',
  destination: 'Destino',
  start_date: 'Fecha de inicio',
  end_date: 'Fecha de fin',
  party_size: 'Personas',
  budget: 'Presupuesto',
  channel: 'Cómo se enteró',
};

export function isLeadField(value: unknown): value is LeadField {
  return (LEAD_FIELDS as readonly unknown[]).includes(value);
}

/** Una pregunta vista en un formulario. */
export interface FormQuestionView {
  formId: string;
  key: string;
  label: string;
  type: string;
  field: LeadField | null;
  /** Instantes ISO 8601 UTC. */
  firstSeenAt: string;
  lastSeenAt: string;
}

/** `GET /api/admin/questions`: de la vista más reciente a la más antigua. */
export interface FormQuestionsResponse {
  questions: FormQuestionView[];
}

/** Cuerpo de `PUT /api/admin/questions/:formId/:key`. */
export interface AssignFieldRequest {
  field: LeadField | null;
  /** El campo que tenía al abrir la pantalla: si ya cambió, 409. */
  previous: LeadField | null;
}

/** Respuesta de `PUT /api/admin/questions/:formId/:key`. */
export interface AssignFieldResponse {
  question: FormQuestionView;
  /** Envíos de ese formulario sin lead o con ese campo vacío; 0 si quedó sin campo. */
  pending: number;
}

/** Cuerpo de `POST /api/admin/reprocess`. */
export interface ReprocessRequest {
  formId: string;
  field: LeadField;
  /** El último envío revisado; null para empezar. */
  cursor: string | null;
}

/** Respuesta de `POST /api/admin/reprocess`: un lote. */
export interface ReprocessResponse {
  /** Envíos revisados en este lote. */
  processed: number;
  /** Leads a los que se les llenó al menos un campo vacío. */
  filled: number;
  /** Envíos que no tenían lead y ahora sí. */
  created: number;
  failed: number;
  /** Para pedir el lote siguiente; null si terminó. */
  nextCursor: string | null;
}

/** Un problema abierto que Alex debe revisar. */
export interface AlertView {
  id: string;
  message: string;
  createdAt: string;
}

/** `GET /api/admin/alerts`: del más reciente al más antiguo. */
export interface AlertsResponse {
  alerts: AlertView[];
}

export type AdminErrorCode = 'forbidden' | 'invalid_request' | 'not_found' | 'conflict';

/** Tope de envíos por lote: cabe en los 10 ms de CPU del plan gratuito. */
export const REPROCESS_BATCH_SIZE = 20;
