-- Fase 2, tarea 3: avisos de cliente nuevo (Web Push).
-- Solo agrega: la versión publicada sigue funcionando con esta base (docs/fase-2.md).

-- ---------- Dispositivos que reciben avisos ----------
-- Una suscripción por dispositivo, ligada a la sesión con la que se activó. Al borrarse la
-- sesión (cerrar sesión, npm run revoke, recuperar el acceso, vencer) se borra también el aviso:
-- un teléfono perdido deja de recibirlos sin código extra.
-- endpoint, p256dh y auth los entrega el navegador; nunca salen en logs ni en respuestas.
-- app_origin: el origen de la app que la activó; el aviso abre el cliente en esa dirección.
CREATE TABLE push_subscriptions (
  id           TEXT PRIMARY KEY,
  session_hash TEXT NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint     TEXT NOT NULL UNIQUE,
  p256dh       TEXT NOT NULL,
  auth         TEXT NOT NULL,
  app_origin   TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX push_subscriptions_session ON push_subscriptions(session_hash);
CREATE INDEX push_subscriptions_user ON push_subscriptions(user_id);

-- ---------- Avisos por mandar y mandados ----------
-- Se crea en el mismo batch() que el lead: el aviso existe si y solo si existe el lead.
-- La llave primaria deja un solo aviso por cliente y dispositivo.
-- last_status: el código HTTP de la última respuesta del servicio de avisos, o NULL.
CREATE TABLE push_deliveries (
  subscription_id TEXT NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
  lead_id         TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  attempts        INTEGER NOT NULL DEFAULT 0,
  last_status     INTEGER,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  PRIMARY KEY (subscription_id, lead_id)
);
-- El cron busca los pendientes por antigüedad.
CREATE INDEX push_deliveries_pending ON push_deliveries(created_at) WHERE status = 'pending';
CREATE INDEX push_deliveries_lead ON push_deliveries(lead_id);
