import { Injectable, signal } from '@angular/core';

/** Filtro y búsqueda de Clientes, como van en la dirección. */
export interface ClientsParams {
  estado?: string | undefined;
  buscar?: string | undefined;
}

/**
 * Lo que Clientes recuerda al salir a Hoy y volver por la barra: Andy sale y entra todo el
 * tiempo (WhatsApp, llamadas) y no debe perder su lugar. Vive en memoria; al recargar la app
 * se empieza de nuevo.
 */
@Injectable({ providedIn: 'root' })
export class ClientsMemory {
  /** Para el enlace de la barra: regresa con el mismo filtro y la misma búsqueda. */
  readonly params = signal<ClientsParams>({});

  /** Dónde se quedó la lista: para qué filtro y búsqueda, cuántos renglones y su desplazamiento. */
  place: { key: string; rows: number; scrollTop: number } | null = null;
}

export function placeKey(status: string | null, search: string): string {
  return `${status ?? ''}|${search}`;
}
