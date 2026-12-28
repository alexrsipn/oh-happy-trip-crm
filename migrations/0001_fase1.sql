-- Fase 1: usuarios, acceso, leads, respuestas del formulario e historial.
-- Convenciones: ids en TEXT; fechas de viaje 'YYYY-MM-DD'; instantes en ISO 8601 UTC.

-- ---------- Usuarios y acceso ----------
CREATE TABLE users (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  email       TEXT NOT NULL COLLATE NOCASE UNIQUE,
  role        TEXT NOT NULL CHECK (role IN ('owner', 'admin')),
  created_at  TEXT NOT NULL,
  disabled_at TEXT
);

CREATE TABLE passkeys (
  credential_id TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key    BLOB NOT NULL,
  counter       INTEGER NOT NULL DEFAULT 0,
  transports    TEXT CHECK (transports IS NULL OR json_valid(transports)),
  device_name   TEXT,
  created_at    TEXT NOT NULL,
  last_used_at  TEXT
);
CREATE INDEX passkeys_user ON passkeys(user_id);

-- Retos de un solo uso para registrar o usar una llave.
CREATE TABLE auth_challenges (
  id         TEXT PRIMARY KEY,
  user_id    TEXT REFERENCES users(id) ON DELETE CASCADE,
  purpose    TEXT NOT NULL CHECK (purpose IN ('register', 'login')),
  challenge  TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- Invitaciones y códigos de recuperación: solo se guarda el hash.
CREATE TABLE access_codes (
  code_hash  TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('invite', 'recovery')),
  expires_at TEXT,
  used_at    TEXT
);

-- El navegador guarda el token; aquí solo vive su hash.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX sessions_expiry ON sessions(expires_at);

-- ---------- Catálogos ----------
CREATE TABLE lead_statuses (
  id       TEXT PRIMARY KEY,
  name     TEXT NOT NULL,
  color    TEXT NOT NULL,
  position INTEGER NOT NULL
);

INSERT INTO lead_statuses (id, name, color, position) VALUES
  ('nuevo',              'Nuevo',                 'amarillo',  1),
  ('contactado',         'Contactado',            'lila',      2),
  ('por_cotizar',        'Por cotizar',           'azul',      3),
  ('cotizacion_enviada', 'Cotización enviada',    'naranja',   4),
  ('reservado',          'Reservado',             'verde',     5),
  ('en_espera',          'En espera de apertura', 'turquesa',  6),
  ('perdido',            'Perdido',               'gris',      7);

CREATE TABLE destinations (
  id        TEXT PRIMARY KEY,
  form_text TEXT NOT NULL UNIQUE,
  category  TEXT NOT NULL CHECK (category IN ('parques', 'playas', 'crucero'))
);

-- form_text es el texto exacto de la opción en Tally.
INSERT INTO destinations (id, form_text, category) VALUES
  ('disneyland',             'Disneyland, CA',                             'parques'),
  ('universal_hollywood',    'Universal Studios Hollywood',                'parques'),
  ('disney_world',           'Disney World, FL',                           'parques'),
  ('universal_florida',      'Universal Studios Florida',                  'parques'),
  ('disneyland_universal',   'Disneyland y Universal Studios Hollywood',   'parques'),
  ('disney_world_universal', 'Disney World y Universal Studios Florida',   'parques'),
  ('disney_cruise',          'Disney Cruise',                              'crucero'),
  ('xcaret',                 'Hoteles Xcaret',                             'playas'),
  ('nickelodeon',            'Hotel Nickelodeon Riviera Maya',             'playas');

-- ---------- Formulario ----------
-- Una fila por pregunta vista. Varias preguntas pueden alimentar el mismo campo.
CREATE TABLE form_questions (
  form_id       TEXT NOT NULL,
  question_key  TEXT NOT NULL,
  label         TEXT NOT NULL,
  type          TEXT NOT NULL,
  field         TEXT CHECK (field IN ('name', 'phone', 'email', 'destination', 'start_date',
                                      'end_date', 'party_size', 'budget', 'channel')),
  first_seen_at TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL,
  PRIMARY KEY (form_id, question_key)
);

CREATE TABLE leads (
  id                TEXT PRIMARY KEY,
  origin            TEXT NOT NULL CHECK (origin IN ('form', 'manual', 'import')),
  name              TEXT,
  phone_raw         TEXT,
  phone_e164        TEXT,
  email             TEXT,
  destination_raw   TEXT,
  destination_id    TEXT REFERENCES destinations(id),
  start_date        TEXT,
  end_date          TEXT,
  party_size        INTEGER,
  budget_raw        TEXT,
  channel           TEXT,
  status            TEXT NOT NULL DEFAULT 'nuevo' REFERENCES lead_statuses(id),
  status_changed_at TEXT NOT NULL,
  next_contact_on   TEXT,
  priority          TEXT CHECK (priority IN ('alta', 'media', 'baja')),
  notes             TEXT NOT NULL DEFAULT '',
  lost_reason       TEXT,
  -- Copia legible de TODO lo que contestó: [{key,label,type,value}]
  answers           TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(answers)),
  -- Campos clave que no llegaron: ["phone"]
  missing_fields    TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(missing_fields)),
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  version           INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX leads_status_created ON leads(status, created_at DESC);
CREATE INDEX leads_created        ON leads(created_at DESC);
CREATE INDEX leads_phone          ON leads(phone_e164);

-- El envío original, intacto. La llave primaria evita duplicados por reintentos.
CREATE TABLE submissions (
  id           TEXT PRIMARY KEY,
  source       TEXT NOT NULL CHECK (source IN ('tally', 'sheet')),
  form_id      TEXT,
  submitted_at TEXT NOT NULL,
  received_at  TEXT NOT NULL,
  payload      TEXT NOT NULL CHECK (json_valid(payload)),
  lead_id      TEXT UNIQUE REFERENCES leads(id) ON DELETE SET NULL,
  error        TEXT
);
CREATE INDEX submissions_pending ON submissions(received_at) WHERE lead_id IS NULL;

-- ---------- Historial y avisos ----------
CREATE TABLE lead_events (
  id          TEXT PRIMARY KEY,
  lead_id     TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  user_id     TEXT REFERENCES users(id),
  type        TEXT NOT NULL,
  from_status TEXT REFERENCES lead_statuses(id),
  to_status   TEXT REFERENCES lead_statuses(id),
  data        TEXT CHECK (data IS NULL OR json_valid(data)),
  created_at  TEXT NOT NULL
);
CREATE INDEX lead_events_lead ON lead_events(lead_id, created_at);

CREATE TABLE system_alerts (
  id          TEXT PRIMARY KEY,
  dedupe_key  TEXT NOT NULL,
  message     TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  resolved_at TEXT
);
-- Un solo aviso abierto por problema.
CREATE UNIQUE INDEX system_alerts_open ON system_alerts(dedupe_key) WHERE resolved_at IS NULL;
