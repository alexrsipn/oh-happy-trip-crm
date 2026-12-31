-- Fase 2, tarea 1: modo de trabajo y marca de no leído por usuario.
-- Solo agrega: la versión de la fase 1 sigue funcionando con esta base (docs/fase-2.md).

-- ---------- Ajustes del ambiente ----------
-- Una sola fila. Un ajuste nuevo es una columna nueva (ALTER TABLE ... ADD COLUMN), así cada
-- uno conserva su CHECK sin rehacer la tabla.
CREATE TABLE app_settings (
  id                   TEXT PRIMARY KEY CHECK (id IN ('settings')),
  -- 'hoja': la hoja es la oficial y la API rechaza lo que edita clientes.
  -- 'app': Andy trabaja en la app y la importación de la hoja queda bloqueada.
  work_mode            TEXT NOT NULL CHECK (work_mode IN ('hoja', 'app')),
  work_mode_changed_at TEXT NOT NULL
);

-- Todo ambiente empieza en modo hoja; staging y producción se cambian con `npm run mode`.
INSERT INTO app_settings (id, work_mode, work_mode_changed_at)
VALUES ('settings', 'hoja', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

-- ---------- No leído ----------
-- 1 en los leads que llegan de Tally desde la fase 2. Los que ya existían, los importados y los
-- inventados quedan en 0: cuentan como abiertos para todos sin escribir una fila por lead.
ALTER TABLE leads ADD COLUMN track_unread INTEGER NOT NULL DEFAULT 0 CHECK (track_unread IN (0, 1));

-- Quién abrió cada lead y cuándo. Un lead con track_unread = 1 sin fila aquí está sin abrir
-- para esa persona.
CREATE TABLE lead_reads (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  read_at TEXT NOT NULL,
  PRIMARY KEY (user_id, lead_id)
);
