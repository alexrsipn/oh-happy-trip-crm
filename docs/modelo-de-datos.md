# Modelo de datos

Base relacional (D1, SQLite) con documentos JSON solo donde la forma cambia.

## Por qué no una base de documentos

| Dato | Forma | Cómo se guarda |
| --- | --- | --- |
| Respuestas del formulario | Cambia cada vez que se edita Tally | JSON en `leads.answers` |
| Envío original | Lo define Tally | JSON en `submissions.payload` |
| Estado, teléfono, destino, fechas | Fija; se filtra y ordena | Columnas |
| Reservaciones, comisiones, tareas | Fija; se cruza y se suma | Tablas relacionadas |

Con documentos, el teléfono o el estado de un cliente se copiaría en varios lugares y los reportes habría que armarlos en código. Con tablas, "comisiones por vencer con el nombre del cliente" es una consulta. El volumen, menos de 1,000 leads al mes, tampoco exige otra cosa.

## Tablas de la fase 1

- `submissions`: el envío tal como llegó. Su llave es el Submission ID, así que un reintento de Tally no crea duplicados.
- `form_questions`: cada pregunta vista y, si aplica, el campo que alimenta. Varias preguntas pueden apuntar al mismo campo.
- `leads`: el cliente. Combina columnas para operar y `answers` para mostrar todo lo contestado.
- `lead_events`: historial de cambios.
- `lead_statuses` y `destinations`: catálogos con sus valores iniciales.
- `system_alerts`: problemas que Alex debe revisar, sin repetir uno que siga abierto.
- `users`, `passkeys`, `auth_challenges`, `access_codes`, `sessions`: acceso.

## Tablas de la fase 2

- `app_settings`: una sola fila (`id = 'settings'`) con los ajustes del ambiente. Hoy solo `work_mode` (`hoja` o `app`) y desde cuándo. Cada ajuste nuevo es una columna nueva, para que lleve su propio CHECK.
- `lead_reads`: quién abrió cada lead y cuándo. Llave `(user_id, lead_id)`.
- `leads.track_unread`: 1 en los leads que llegan de Tally desde la fase 2. Un lead está sin abrir para una persona si tiene 1 y no hay fila suya en `lead_reads`. Los que ya existían, los importados y los inventados quedan en 0 y cuentan como abiertos.
- `leads.reserved_on`: fecha de reservación (`YYYY-MM-DD`, en México). La fase 3 cuenta desde ella los 30 días de la comisión. Se conserva si la reservación se cancela, así que solo cuenta en los leads Reservado.
- `leads.next_contact_on`: cuándo volver a escribirle (`YYYY-MM-DD`, en México). Existe desde la fase 1 y se usa desde la tarea 6. Volver a escribir son los de hoy o antes que no están en Perdido.
- `leads.phone_e164`: con él se reconocen los clientes con el mismo teléfono. No es único: una persona puede tener varios viajes. Los que no se pudieron normalizar quedan en null y no coinciden con nadie.
- `form_questions.custom_name`: el nombre que Alex le pone en Campos a una pregunta que no llena un campo, como «Edades». Varias pueden llevar el mismo. Una pregunta lleva campo o nombre, no los dos; si una fila tuviera ambos, manda el campo. El detalle lo lee al mostrarse y nunca se copia a `leads.answers`.
- `message_templates`: las cuatro plantillas de WhatsApp, con su texto, su orden y `version`. Los ids y el estado en que se propone cada una están en `packages/shared/src/templates.ts`. El texto lleva los datos del cliente entre llaves: `{nombre}`, `{destino}`, `{fechas}`, `{personas}` y `{presupuesto}`.

### Eventos desde la app

| `type` | `data` |
| --- | --- |
| `status_changed` (desde la app) | `action`, `reservedOn`, `lostReason`, `version` con la que quedó el lead y `previous` (`statusChangedAt`, `reservedOn`, `lostReason`) |
| `status_changed` al abrir WhatsApp desde Nuevo | Lo mismo, con `action: "whatsapp"` y además `whatsapp`: `id` y `name` de la plantilla, y `edited` |
| `whatsapp_opened` (en los demás estados) | `whatsapp`, igual que arriba. No cambia el lead ni su versión |
| `phone_corrected` | `version` con la que quedó el lead. Nunca los números |
| `lead_edited` | `fields`: qué se editó, con los nombres de `LEAD_EDIT_FIELDS` (`packages/shared/src/lead-edit.ts`); `version`; y `nextContactOn` si se cambió. Ningún otro valor. Reprocesar desde Campos respeta los campos que aparecen aquí |
| `created` (agregado a mano) | Sin `data`; lleva `user_id`, que es como se distingue del que llega del formulario. El lead tiene `origin: "manual"` y su id es `manual_` más el id de este evento |
| `status_undone` | `undoes`: el id del evento que se deshizo |

El id del evento es el `requestId` que manda la web. En «Ya abrió» por grupos y su Deshacer hay un evento por cliente, igual que los de arriba, con id `<requestId>:<id del cliente>`. Los `status_changed` de la importación llevan solo `source` y no se pueden deshacer.

## Formato de `leads.answers`

```json
[
  { "key": "question_abc", "label": "¿Cuántas personas viajan?", "type": "INPUT_TEXT", "value": "5" },
  { "key": "question_def", "label": "¿Cuáles parques te gustaría conocer?", "type": "CHECKBOXES", "value": ["Epcot", "Magic Kingdom"] }
]
```

Se guarda el texto de la pregunta y de la opción, no sus ids. Así un lead viejo se lee igual aunque el formulario cambie. En los leads importados, `key` es `null` y `label` es el encabezado de la hoja.

## De la hoja actual a los estados nuevos

| Hoja | App |
| --- | --- |
| Nuevo | `nuevo` |
| Contactado | `contactado` |
| Cotización enviada | `cotizacion_enviada` |
| En seguimiento | `cotizacion_enviada` |
| Confirmado | `reservado` |
| Perdido | `perdido` |

El azul de Andy (`por_cotizar`) es un color de celda y no viaja en el CSV. Ella lo asigna después de importar.

## Lo que viene

`borrador-fases-3-y-4.sql` muestra cómo se conectarán reservaciones, comisiones y tareas. Es una guía, no una migración.
