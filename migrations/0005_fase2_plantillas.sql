-- Fase 2, tarea 5: plantillas de WhatsApp.
-- Solo agrega: la versión publicada sigue funcionando con esta base (docs/fase-2.md).

-- Cuatro fijas: se editan desde la cuenta, pero no se agregan ni se borran. Los ids y el estado en
-- que se propone cada una están en packages/shared/src/templates.ts.
-- body lleva los datos del cliente entre llaves: {nombre}, {destino}, {fechas}, {personas} y
-- {presupuesto}.
-- version: edición simultánea, igual que en leads.
CREATE TABLE message_templates (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  body       TEXT NOT NULL,
  sort       INTEGER NOT NULL,
  version    INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL
);

-- Los tres primeros textos son los de docs/prototipo.html; el cuarto lo aprobó Alex.
INSERT INTO message_templates (id, name, body, sort, updated_at) VALUES
  ('confirmar', 'Confirmar datos', 'Hola 👋🏻

Soy Andy Lugo de Oh happy trip, agente de viajes, certificada en Disney y Universal.

Estamos trabajando en tu cotización.

Solo para confirmar:

Destino: {destino}
Fechas: {fechas}
Cantidad de personas: {personas}
Presupuesto: {presupuesto}

¿Es correcto?', 1, '2027-01-02T00:00:00.000Z'),
  ('seguimiento', 'Dar seguimiento', 'Hola, {nombre}. ¿Pudiste revisar la cotización de {destino}? Con gusto resuelvo tus dudas o la ajustamos.', 2, '2027-01-02T00:00:00.000Z'),
  ('antes_viaje', 'Antes del viaje', 'Hola, {nombre}. Ya casi es tu viaje a {destino}. Te comparto tu itinerario y quedo al pendiente de lo que necesites.', 3, '2027-01-02T00:00:00.000Z'),
  ('apertura', 'Ya abrieron las fechas', 'Hola, {nombre}. Ya abrieron las fechas para tu viaje a {destino}. ¿Quieres que prepare tu cotización?', 4, '2027-01-02T00:00:00.000Z');
