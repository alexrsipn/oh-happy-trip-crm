-- Fase 2, tarea 4: fecha de reservación.
-- Solo agrega: la versión publicada sigue funcionando con esta base (docs/fase-2.md).

-- YYYY-MM-DD en la Ciudad de México. La pide «Ya reservó»; la fase 3 cuenta desde aquí los 30 días
-- de la comisión. NULL si no ha reservado o si llegó Reservado de la hoja. Al cancelar se conserva,
-- para que Reabrir regrese a Reservado con su fecha: solo cuenta en los leads Reservado.
ALTER TABLE leads ADD COLUMN reserved_on TEXT;
