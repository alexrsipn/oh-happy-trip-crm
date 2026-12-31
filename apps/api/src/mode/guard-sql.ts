// Condición SQL del modo, sin dependencias: la usa también la importación, que corre en Node.

/**
 * Verdadera solo en modo hoja. La importación la lleva en cada sentencia: en modo app ninguna
 * escribe, aunque el modo cambie a la mitad del archivo o Wrangler no lo aplique todo junto.
 * Sin la fila de ajustes es falsa: ante la duda, no se importa.
 */
export const IMPORT_ALLOWED_SQL =
  "EXISTS (SELECT 1 FROM app_settings WHERE id = 'settings' AND work_mode = 'hoja')";
