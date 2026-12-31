/** La app corre instalada (desde el ícono) y no en una pestaña del navegador. */
export function isStandalone(): boolean {
  // Safari en iOS usa `navigator.standalone`; los demás, la consulta de medios.
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || matchMedia('(display-mode: standalone)').matches;
}
