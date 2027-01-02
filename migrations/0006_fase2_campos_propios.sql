-- Fase 2, tarea 9: nombre propio de cada pregunta del formulario.
-- Solo agrega: la versión publicada sigue funcionando con esta base (docs/fase-2.md).

-- Lo que Alex escribe en Campos, como «Edades», cuando la pregunta no llena un campo del lead.
-- Varias preguntas pueden llevar el mismo. Una pregunta lleva campo o nombre, no los dos: lo cuida
-- la API y no un CHECK, porque la versión anterior asigna el campo sin conocer esta columna y su
-- UPDATE fallaría. Si una fila tuviera los dos, manda el campo.
ALTER TABLE form_questions ADD COLUMN custom_name TEXT;
