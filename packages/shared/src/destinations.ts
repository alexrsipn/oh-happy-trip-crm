/**
 * Igual que `destinations` en migrations/0001_fase1.sql, en el mismo orden
 * (test/leads/edit.test.ts compara los dos). `name` es el texto del formulario.
 */
export const DESTINATIONS = [
  { id: 'disneyland', name: 'Disneyland, CA' },
  { id: 'universal_hollywood', name: 'Universal Studios Hollywood' },
  { id: 'disney_world', name: 'Disney World, FL' },
  { id: 'universal_florida', name: 'Universal Studios Florida' },
  { id: 'disneyland_universal', name: 'Disneyland y Universal Studios Hollywood' },
  { id: 'disney_world_universal', name: 'Disney World y Universal Studios Florida' },
  { id: 'disney_cruise', name: 'Disney Cruise' },
  { id: 'xcaret', name: 'Hoteles Xcaret' },
  { id: 'nickelodeon', name: 'Hotel Nickelodeon Riviera Maya' },
] as const;

/** El id del catálogo, o null si es un destino escrito a mano. */
export function destinationId(name: string | null): string | null {
  return DESTINATIONS.find((d) => d.name === name)?.id ?? null;
}
