-- BORRADOR. No es una migración: no aplicar en la fase 1.
-- Muestra cómo se conectarán reservaciones, comisiones y tareas con los leads.
-- Dinero en centavos (INTEGER). Porcentajes en puntos base: 10 % = 1000.

CREATE TABLE products (
  id          TEXT PRIMARY KEY,
  provider    TEXT NOT NULL,
  name        TEXT NOT NULL,
  -- Cuándo se espera el pago de la comisión.
  pay_after   TEXT NOT NULL CHECK (pay_after IN ('travel', 'settlement')),
  pay_days    INTEGER NOT NULL
);

-- Un porcentaje nuevo es una fila nueva; no se edita el anterior.
CREATE TABLE commission_rates (
  product_id TEXT NOT NULL REFERENCES products(id),
  valid_from TEXT NOT NULL,
  rate_bp    INTEGER NOT NULL CHECK (rate_bp BETWEEN 0 AND 10000),
  PRIMARY KEY (product_id, valid_from)
);

CREATE TABLE reservations (
  id                   TEXT PRIMARY KEY,
  lead_id              TEXT NOT NULL REFERENCES leads(id),
  product_id           TEXT NOT NULL REFERENCES products(id),
  booked_on            TEXT NOT NULL,
  travel_start         TEXT NOT NULL,
  travel_end           TEXT NOT NULL,
  -- Se completan después de reservar.
  hotel                TEXT,
  confirmation_number  TEXT,
  payment_due_on       TEXT,
  payment_status       TEXT NOT NULL DEFAULT 'pendiente'
                       CHECK (payment_status IN ('pendiente', 'liquidado', 'cancelado')),
  settled_on           TEXT,
  commissionable_cents INTEGER NOT NULL CHECK (commissionable_cents >= 0),
  -- Se copian al reservar: un cambio de catálogo no altera lo ya vendido.
  rate_bp              INTEGER NOT NULL,
  andy_share_bp        INTEGER NOT NULL DEFAULT 8000,
  sponsor_share_bp     INTEGER NOT NULL DEFAULT 1000,
  -- Si existe, manda sobre la estimación.
  invoice_commission_cents INTEGER,
  register_by          TEXT NOT NULL,
  commission_status    TEXT NOT NULL DEFAULT 'pendiente'
                       CHECK (commission_status IN ('pendiente', 'registrada', 'pagada')),
  registered_on        TEXT,
  expected_pay_on      TEXT,
  paid_on              TEXT,
  paid_cents           INTEGER
);
CREATE INDEX reservations_register ON reservations(register_by) WHERE commission_status = 'pendiente';

CREATE TABLE tasks (
  id             TEXT PRIMARY KEY,
  lead_id        TEXT NOT NULL REFERENCES leads(id),
  reservation_id TEXT REFERENCES reservations(id),
  kind           TEXT NOT NULL,
  title          TEXT NOT NULL,
  source         TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('auto', 'manual')),
  -- target_on: día en que abre la compra o vence la entrega. NULL en tareas manuales.
  target_on      TEXT,
  -- due_on: día del aviso. En las automáticas, un día antes de target_on.
  due_on         TEXT NOT NULL,
  completed_at   TEXT
);
CREATE INDEX tasks_open ON tasks(due_on) WHERE completed_at IS NULL;
