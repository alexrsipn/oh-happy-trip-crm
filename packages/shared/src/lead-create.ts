// Agregar a un cliente a mano (docs/diseno.md, Agregar cliente).

import type { LeadField } from './fields';
import type { LeadEdits } from './lead-edit';
import type { LeadListItem } from './leads';

/** Cuerpo de `POST /api/leads`. */
export interface LeadCreateRequest {
  /** De él sale el id del cliente: repetir la petición no crea otro. */
  requestId: string;
  /** Nombre y teléfono, siempre; lo demás, solo si se escribió. */
  lead: Partial<Pick<LeadEdits, LeadField>>;
  /** Ya se vio que el teléfono existe y se agrega de todos modos: puede ser otro viaje. */
  allowDuplicate?: boolean;
}

/** Respuesta 409 si el teléfono ya existe: no se guardó nada. */
export interface LeadDuplicateResponse {
  error: 'duplicate_phone';
  /** Del más reciente al más antiguo. */
  matches: LeadListItem[];
}
