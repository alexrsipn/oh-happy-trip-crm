// En espera por grupos y «Ya abrió» (docs/diseno.md, En espera).

/** Quien no tiene fecha de salida va en un solo grupo, que no se puede pasar completo. */
export const NO_DATE_GROUP = 'sin_fecha';

export interface WaitingGroup {
  /** Año y destino; `sin_fecha` para quien no tiene fecha. */
  key: string;
  /** El del catálogo o, si no está, el texto que llegó; null si no hay. */
  destination: string | null;
  year: string | null;
  count: number;
  /** Algún viaje del grupo empieza en un año o menos. */
  review: boolean;
}

/** Cuerpo de `POST /api/leads/waiting/opened`. */
export interface GroupsOpenedRequest {
  requestId: string;
  groups: string[];
  /** Cuántos clientes se vieron antes de confirmar: si ya no son esos, no cambia nadie. */
  expected: number;
}

export interface GroupsOpenedResponse {
  moved: number;
}

/** 409: el número de clientes cambió; `groups` es como están ahora. */
export interface GroupsChangedResponse {
  error: 'groups_changed';
  groups: WaitingGroup[];
}

/** Cuerpo de `POST /api/leads/waiting/undo`. */
export interface GroupsUndoRequest {
  requestId: string;
  /** El `requestId` del cambio que se deshace. */
  openedId: string;
}

export interface GroupsUndoResponse {
  restored: number;
  /** Alguien los cambió después: se quedaron como están. */
  kept: number;
}

/** Más de esto no son grupos reales. */
export const MAX_WAITING_GROUPS = 200;
