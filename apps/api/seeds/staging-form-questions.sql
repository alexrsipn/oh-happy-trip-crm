-- Asignación inicial de preguntas de la copia del formulario en Tally (o9o2kb), solo staging.
-- Desde la tarea 9 se asigna en la pantalla «Campos»; este archivo queda como semilla inicial y
-- para las pruebas. Solo llaves y textos de preguntas, sin datos personales.
-- Aplicar desde apps/api, con aprobación (CLAUDE.md):
--   npx wrangler d1 execute DB --env staging --config wrangler.jsonc --remote --file seeds/staging-form-questions.sql
-- Es repetible: si la pregunta ya se vio, solo cambia su campo asignado.
-- test/leads/process.test.ts usa estas mismas asignaciones con el fixture.

INSERT INTO form_questions (form_id, question_key, label, type, field, first_seen_at, last_seen_at) VALUES
  ('o9o2kb', 'question_yopqaX', 'destinoPrincipal', 'MULTIPLE_CHOICE', 'destination', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('o9o2kb', 'question_86gplz', 'nombreCompleto', 'INPUT_TEXT', 'name', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('o9o2kb', 'question_jJq9VJ_fbb222d8-8bd3-44be-ae5b-0a901606b794', 'nombre', 'CALCULATED_FIELDS', 'name', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('o9o2kb', 'question_0ZgjWB', 'contactoTelefono', 'INPUT_PHONE_NUMBER', 'phone', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('o9o2kb', 'question_zGRQ6M', 'contactoCorreo', 'INPUT_EMAIL', 'email', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('o9o2kb', 'question_5egqAZ', 'startDate', 'INPUT_DATE', 'start_date', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('o9o2kb', 'question_d842yd', 'endDate', 'INPUT_DATE', 'end_date', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('o9o2kb', 'question_YJKzAW', 'cantidadPersonas', 'INPUT_NUMBER', 'party_size', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('o9o2kb', 'question_Rb6B94', 'presupuesto', 'DROPDOWN', 'budget', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('o9o2kb', 'question_qJ7Elg', 'presupuestoHotel', 'DROPDOWN', 'budget', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('o9o2kb', 'question_9RgJK5', '¿Cómo te enteraste de mis servicios?', 'MULTIPLE_CHOICE', 'channel', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
ON CONFLICT (form_id, question_key) DO UPDATE SET field = excluded.field;
