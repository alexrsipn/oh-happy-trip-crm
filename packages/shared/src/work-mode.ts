// Modo de trabajo (docs/diseno.md, Modo de trabajo): quién manda, la hoja o la app.

/** Igual que el CHECK de `app_settings.work_mode` en migrations/0002_fase2_modo.sql. */
export const WORK_MODES = ['hoja', 'app'] as const;

export type WorkMode = (typeof WORK_MODES)[number];

export function isWorkMode(value: unknown): value is WorkMode {
  return (WORK_MODES as readonly unknown[]).includes(value);
}

/** `GET /api/work-mode`. */
export interface WorkModeResponse {
  mode: WorkMode;
}

/**
 * Respuesta 409 de una escritura en modo hoja. La web la reconoce por el código: un 409 de
 * edición simultánea (fase 2, tarea 4) lleva otro.
 */
export const SHEET_MODE_ERROR = 'sheet_mode';
