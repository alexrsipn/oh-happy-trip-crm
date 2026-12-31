// SQL de `npm run mode`. Lo usa scripts/mode.ts y lo prueba test/mode/mode-sql.test.ts.
// Sin dependencias de Node ni del Worker, como revoke-sql.ts. Node corre este archivo sin
// compilar, así que no importa @oht/shared: la prueba comprueba que los modos coinciden.

/** Igual que WORK_MODES en @oht/shared y el CHECK de migrations/0002_fase2_modo.sql. */
export const MODES = ['hoja', 'app'] as const;
export type Mode = (typeof MODES)[number];

export function isMode(value: unknown): value is Mode {
  return (MODES as readonly unknown[]).includes(value);
}

/** Modo y desde cuándo. Sin la fila, ninguna. */
export const READ_MODE_SQL =
  "SELECT work_mode, work_mode_changed_at FROM app_settings WHERE id = 'settings';";

/**
 * Cambia el modo y después lo lee. Si ya estaba en ese modo no cambia nada, ni la fecha: se
 * puede repetir. El valor viene de MODES, nunca del texto que escribió alguien.
 */
export function setModeSql(mode: Mode, nowIso: string): string {
  if (!isMode(mode)) throw new Error(`Modo no válido: ${String(mode)}`);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(nowIso))
    throw new Error('Instante no válido');
  return [
    `UPDATE app_settings SET work_mode = '${mode}', work_mode_changed_at = '${nowIso}' WHERE id = 'settings' AND work_mode != '${mode}';`,
    READ_MODE_SQL,
  ].join('\n');
}

/** Lo que conviene saber al llegar a cada modo (docs/fase-2.md). */
export const MODE_NOTES: Record<Mode, string> = {
  app: 'Modo app: Andy trabaja en la app y la importación de la hoja queda bloqueada.',
  hoja: 'Modo hoja: la app ya no guarda cambios de clientes. No vuelvas a importar la hoja antes de pasar a mano los cambios hechos en la app: se perderían.',
};
