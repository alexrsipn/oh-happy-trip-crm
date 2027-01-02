# Fase 2: App diaria

30 dic 2026 · @Alex

**Resultado:** Andy trabaja una semana completa solo desde la app, sin abrir la hoja.

La fase sale en dos entregas. La A instala la app y avisa de cada cliente nuevo mientras la hoja sigue siendo la oficial. La B activa estados, WhatsApp y alta rápida el mismo día en que Andy deja la hoja.

## Punto de partida

Revisado el 30 de diciembre de 2026 en el repositorio y en la dirección pública.

| Qué | Cómo está |
| --- | --- |
| Producción | `https://app.ohhappytrip.com` responde |
| `main` en GitHub | Commit `8da5a51`, con el dominio y las correcciones de seguridad |
| Clientes en la app | Solo lectura: lista, búsqueda, detalle e historial |
| Fuente oficial | La hoja. Tally envía a la hoja y a la app |
| Base de datos | Una sola migración, `0001_fase1.sql` |

### Tres riesgos que ordenan esta fase

1. **La importación puede borrar el trabajo de Andy.** Si se repite, reemplaza estado, notas y prioridad de cada cliente con lo que diga la hoja. Es correcto hoy; dejaría de serlo cuando Andy trabaje en la app.
2. **Un arreglo urgente arrastra lo nuevo.** “Deploy production” publica el último commit de `main`. Con la fase 2 a medias ahí, corregir la fase 1 también publicaría lo incompleto.
3. **La hoja deja de ser el respaldo.** D1 gratuito solo permite volver [7 días atrás](https://developers.cloudflare.com/d1/reference/time-travel/), y el respaldo estaba previsto hasta la fase 7.

## Alcance

| Entra | Queda para otra fase |
| --- | --- |
| Instalar la app en iPhone, iPad y Mac | Montos, comisiones y Ganancias (fase 3) |
| Notificación por cliente nuevo y número en el ícono | Resumen diario (fase 3) |
| Cambiar estado, con historial y Deshacer | Datos completos de la reservación y círculo de avance (fase 3) |
| WhatsApp con plantillas editables | Tareas, Viajes y calendario (fase 4) |
| Editar datos, notas, prioridad y próximo contacto | Reportes (fase 5) |
| Botón “+” solo con Cliente | Formulario propio (fase 6) |
| Aviso de teléfono repetido y filtros nuevos | Envío automático por la API de WhatsApp |
| En espera para viajes a más de un año, agrupados por destino y año |  |
| Marca de cliente sin abrir, por usuario, y nombre propio para cada pregunta del formulario |  |

El comportamiento de cada pantalla está en `docs/diseno.md` y los valores visuales en `DESIGN.md`. Este documento no los repite.

## Convivir con el monitoreo

### Modo de trabajo

Un ajuste guardado en la base de cada ambiente dice quién manda. Resuelve los dos primeros riesgos.

|  | Modo `hoja` | Modo `app` |
| --- | --- | --- |
| Dónde | Producción, hasta el día del cambio | Staging y local; producción después del cambio |
| Recibir clientes de Tally | Sí | Sí |
| Notificaciones, instalación y marca de no leído | Sí | Sí |
| Estados, WhatsApp, edición y alta | La API los rechaza y la app no los muestra | Sí |
| Importar la hoja | Permitido | **Bloqueado** |
| Asignar preguntas en Campos y llenar datos vacíos | Sí, como hoy | Sí |

La recepción de clientes nunca depende del modo. Cambiarlo no requiere publicar, solo un comando con confirmación escrita.

### Reglas mientras corren en paralelo

- **`main` siempre se puede publicar.** Lo incompleto queda detrás del modo `hoja` o no se integra.
- **Las migraciones solo agregan.** La versión anterior de la app debe seguir funcionando con la base nueva, porque regresar el Worker no regresa la base.
- **Los arreglos de producción van primero,** en su propia rama y con su prueba.
- **Los secretos nuevos se cargan antes de integrar el código que los exige,** en staging y en producción. Si falta uno, la publicación se detiene.
- **“Deploy staging (branch)” rechaza ramas con migraciones o dependencias nuevas.** Las tareas 1 a 3 se prueban en staging después de llegar a `main`.
- **Staging nunca lleva datos reales.**

### Revisión diaria de Alex

- [ ] El número de envíos del día coincide en Tally, la hoja y la app.
- [ ] No hay avisos abiertos en Campos ni errores en los registros de Cloudflare.
- [ ] Cada diferencia queda anotada con su causa.

La entrega A necesita **tres días seguidos sin diferencias**; la B, **siete**. Una diferencia sin explicar reinicia la cuenta.

## Tareas

Una rama y una sesión limpia por tarea. `opusplan` planea con Opus y construye con Sonnet; las tareas donde un error pierde datos o abre acceso van completas con Opus.

| # | Tarea | Modelo | Esfuerzo | Entrega | Estado |
| --- | --- | --- | --- | --- | --- |
| 1 | Base y modo de trabajo | Opus 5.6 | Alto | A | Terminada |
| 2 | App instalable | opusplan | Medio | A | Falta el iPhone real |
| 3a | CPU del webhook (arreglo de producción) | Opus 5.6 | Muy alto (`xhigh`) | A | Terminada: cola de envíos, ≤ 6 ms en staging |
| 3 | Aviso de cliente nuevo | Opus 5.6 | Alto | A | Hecha |
| 4 | Estados, historial y Deshacer | Opus 5.6 | Alto | B | Terminada |
| 5 | WhatsApp con plantillas | opusplan | Medio | B | Terminada |
| 6 | Edición y próximo contacto | opusplan | Medio | B | Terminada |
| 7 | Alta rápida y duplicados | opusplan | Medio | B | En revisión |
| 8 | Filtros y en espera | opusplan | Medio | B | En revisión |
| 9 | Campos propios | Opus 5.6 | Alto | B | Terminada |
| 10 | Diseño y seguridad | Opus 5.6 | Muy alto (`xhigh`) | B | Pendiente |
| 11 | Respaldo y cambio de la hoja | Opus 5.6 | Alto | B | Pendiente |

### Preparación, a cargo de Alex

- [x] Confirmar el cambio pendiente de `docs/fase-1.md`, volver a `main` y traer lo último: tu copia local va atrás de GitHub.
- [x] Etiquetar el commit que hoy corre en producción como `prod-fase-1`.
- [x] Guardar este documento como `docs/fase-2.md` y actualizar `CLAUDE.md`, que aún dice “fase 1”.
- [x] Cerrar los pendientes de la fase 1: prueba con 1,000 clientes inventados en staging, borrar y rehacer la pregunta del teléfono en la copia de Tally, y revisar en un iPad y una MacBook Air reales.
- [x] Responder las decisiones del final.

### 1. Base y modo de trabajo

- [x] Ajuste `modo` en la base, con valor inicial `hoja`, y un comando para cambiarlo que pida escribir `production`.
- [x] Una sola revisión en la API protege todas las escrituras de clientes. La app lee el modo y oculta lo que no aplica.
- [x] La importación revisa el modo antes de escribir.
- [x] Marca de no leído por usuario. Los clientes que ya existen quedan como leídos.

**Aceptación:** una prueba recorre todas las rutas que escriben en clientes. En modo `hoja` solo funcionan el webhook, el cron que interpreta envíos y Campos, que únicamente llena datos vacíos; ninguna otra cambia nada. En modo `app`, la importación se niega a correr.

### 2. App instalable

- [x] Manifiesto e íconos propios, sin elementos de Disney.
- [x] Service worker que guarda solo los archivos de la app. `/api/` nunca se guarda: son datos personales.
- [x] Aviso “Hay una versión nueva” con botón para actualizar, sin recargar a media edición.
- [x] Sin conexión, una pantalla que lo dice, en lugar de una lista vacía.
- [x] Guía corta para instalarla desde Safari.

**Aceptación:** se instala en un iPhone real, entra con la llave de Andy y abre sin barra de Safari. El gesto de volver no se duplica. Tras publicar otra versión, aparece el aviso. La CSP sigue sin errores.

La app instalada guarda su sesión aparte de Safari, así que Andy tendrá que entrar una vez más. Usa la misma llave.

### 3a. CPU del webhook (arreglo de producción)

La medición de la tarea 3 encontró que **el webhook de Tally ya rebasa el límite de 10 ms sin ningún aviso**. Es código de la fase 1 y corre igual en producción. Va antes de la tarea 3, en su propia rama, porque los arreglos de producción van primero.

**Medición del 31 de diciembre de 2026 en staging**, CPU por solicitud en ms, leído con `wrangler tail --env staging --format json` (campo `cpuTime`). La exportación de Workers Logs no lo trae porque los registros de invocación están apagados (regla 5).

| Solicitud | CPU (ms) |
| --- | --- |
| `GET /api/health` | 2 |
| Cifrar y firmar 0, 1 y 3 avisos (ruta temporal, rama `phase-2-task-3-push-benchmark`, sin integrar) | 1 a 2 en los tres casos |
| **`POST /api/webhooks/tally`, 3 envíos de la copia del formulario** | **17, 20, 14** |
| Cron `*/10 * * * *` | 9, 6 |

- Cada aviso cuesta menos de 0.5 ms. El problema no es el cifrado.
- Los tres envíos respondieron 200: hoy Cloudflare lo tolera, pero no hay garantía de que siempre lo haga. Si corta el webhook, Tally recibe un error y reintenta. Si el envío ya estaba guardado, el cron lo procesa. No se pierde el lead, pero dependemos de los reintentos.
- El cron también está cerca del límite, y en la tarea 3 además reintentará los avisos.

- [x] Perfilar el webhook y el cron con datos inventados (skill `workers-profiling`, o el inspector de `wrangler dev`) y separar el arranque en frío del trabajo de cada solicitud. Por revisar: la verificación de la firma, leer el JSON completo, `interpretSubmission`, `loadContext` y las sentencias que Drizzle arma para el `batch()`, con las preguntas en grupos de 16.
  - El arranque no cuenta en el `cpuTime`. Lo caro es el código que corre por primera vez en un isolate nuevo, donde caen casi todos los envíos y crons. Desglose y método en `docs/decisiones.md` (1 de enero de 2027).
- [x] Reducir el costo sin cambiar el comportamiento: primero se guarda, después se interpreta; respuestas 200, 401, 422 y 500 iguales; las mismas filas en `submissions`, `leads`, `lead_events`, `form_questions` y `system_alerts`.
  - `test/leads/golden.test.ts` fija respuestas, filas y logs desde antes del cambio y sigue pasando igual.
  - En local, el webhook en frío bajó de 8.7–9.3 ms a 2.7–3.0 ms y el cron en frío de 4.9–5.3 ms a 1.5–1.6 ms.
- [x] Medir otra vez en staging, igual que arriba, con al menos 5 envíos y 3 corridas del cron.
  - Línea base del 1 de enero de 2027, con el código de `main` de ese día: webhook 21 y 23 ms en frío, 8 en caliente; cron 9 y 7 en frío, 1 en caliente; `health` 2.
  - Después, con la versión `f1c5f3f5` (PR #27), de 11:39 a 12:10 UTC del mismo día: 10 envíos con 6, 6, 3, 3, 11, 12, 6, 8, 10 y 4 ms; 4 crons con 3, 3, 1 y 2 ms; `health` 1 y 0. Todos respondieron 200 y crearon su lead.
  - El cron cumple y el webhook no: 4 de 10 envíos pasan de 7 ms. Alex decidió seguir en el plan gratuito y vigilar. Si Cloudflare avisa o un envío no aparece en la app, se activa el plan de 5 USD (`docs/decisiones.md`, 1 de enero de 2027).

**Aceptación:** en staging, el webhook y el cron quedan en 7 ms o menos en cada medición, lo que deja espacio para 3 avisos. Pasan todas las pruebas de la API, incluidas las de la regla 1. Se anota en `docs/decisiones.md` qué costaba y qué se cambió.

Si no baja de 7 ms, se detiene y se decide entre mandar el aviso desde otra invocación (una cola, o que el Worker se llame a sí mismo), que no arregla el webhook, o activar el plan de 5 USD al mes, que arregla los dos. El plan de pago lo aprueba Alex.

**Segunda parte: cola de envíos.** Alex eligió probar una cola antes que el plan de pago: no importa que el lead tarde unos segundos, sino que llegue completo. El webhook guarda el envío, encola su id y responde. El consumidor de la cola lo interpreta en otra invocación, con sus propios 10 ms.

- [x] Cola por ambiente en `wrangler.jsonc`, un envío por invocación. Las colas de staging y producción se crearon el 1 de enero de 2027 con aprobación de Alex.
- [x] El webhook guarda y encola; si encolar falla, responde 200 y el envío queda pendiente. El consumidor interpreta y confirma el mensaje; uno repetido no cambia nada.
- [x] El cron vuelve a encolar los pendientes de más de 2 minutos y, si la cola falla, procesa uno directamente.
  - La prueba de referencia pasa por la cola con las mismas respuestas y filas; solo cambian los logs.
  - En local, en frío: webhook 1.8–1.9 ms y consumidor 1.2–1.5 ms (antes, 2.7–3.0 ms en una sola invocación). El cron con 5 pendientes gasta ~1.9 ms y cada consumidor ~0.7 ms (antes, 12.4 ms en una).
- [x] Medir en staging después del merge, porque Deploy staging (branch) no acepta cambios en `wrangler.jsonc`: al menos 10 envíos, espaciados y seguidos, y 3 crons. Por cada envío, CPU del webhook, CPU del consumidor y cuánto tarda en aparecer el lead (`waitedMs` en el log `queue_message`).
  - Versión `95f0fc00` (PR #29), de 16:07 a 16:41 UTC del 1 de enero de 2027. Hubo 10 envíos: 3 con 5 s entre ellos, 2 tras 7 y 12 minutos sin tráfico, 3 seguidos y 2 con 20 s entre ellos.
  - Webhook: 3, 6, 4, 2, 2, 5, 4, 4, 5 y 2 ms. Consumidor: 6, 3, 1, 4, 2, 6, 2, 2, 2 y 3 ms. Cron: 2, 2, 2 y 1 ms, sin pendientes. `health`: 2 y 1 ms.
  - Espera en la cola hasta crear el lead: 0.2 a 5.2 s (mediana 0.8 s). Los 10 crearon su lead al primer intento, sin errores ni reintentos.
  - Cumple: ninguna invocación pasa de 6 ms. Antes de la cola, el webhook llegaba a 12 ms.

**Aceptación de la segunda parte:** el webhook, el consumidor y el cron quedan en 7 ms o menos en cada medición, y cada envío crea su lead. Si no, se decide entre el plan de 5 USD y quitar la cola con otro PR.

### 3. Aviso de cliente nuevo

Empieza con una medición: cifrar el aviso consume procesador y el plan gratuito permite [10 ms por solicitud](https://developers.cloudflare.com/workers/platform/limits/). Se mide en staging antes de construir el resto.

**Medición hecha el 31 de diciembre de 2026:** cada aviso cuesta menos de 0.5 ms, pero el webhook ya gasta de 14 a 20 ms sin avisos. La tarea sigue después de la 3a. El plan aprobado (avisos ligados a la sesión, tabla de entregas, `sw.js` propio) y el cifrado con su prueba del RFC 8291 están en la rama `phase-2-task-3-push-benchmark`: se reusan `src/push/web-push.ts` y su prueba, y la ruta de medición no se integra. El remitente de las llaves (`VAPID_SUBJECT`) ya lo eligió Alex y va solo en el secreto.

- [x] Botón “Activar avisos”. iOS solo muestra el permiso [cuando la persona toca un botón](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers) dentro de la app instalada.
  - En la hoja de la cuenta, solo para la dueña y con la app instalada. `subscribe()` es lo primero que espera el toque.
- [x] El cliente se guarda primero y se avisa después. Si el aviso falla, el cron lo reintenta y Tally recibe 200.
  - El aviso se crea en el mismo `batch()` que el lead y sale en su propio mensaje de la cola. El cron reintenta hasta 5 veces en un día; si no sale, abre `push_failed` en Campos.
- [x] Un aviso por cliente y dispositivo. Importar o completar datos no avisa.
- [x] Texto sin nombre ni teléfono: “Cliente nuevo: Disney World”. Al tocarlo abre su detalle.
  - Dice el destino tal como está en el catálogo: “Cliente nuevo: Disney World, FL”.
- [x] Número en el ícono con los clientes sin abrir.
- [x] Cerrar sesión, `npm run revoke` y desactivar a una persona eliminan también sus avisos. Sin esto, un teléfono perdido seguiría recibiéndolos.
- [x] Las llaves de envío son secretos distintos en staging y producción, y el flujo de publicación revisa que existan.
  - `npm run vapid` las genera y las carga. Alex las carga en staging y en producción antes del merge.

**Aceptación:** un envío del formulario copia avisa en menos de 30 segundos con el iPhone bloqueado, una sola vez. Con el servicio de avisos caído, el cliente se guarda. Un dispositivo dado de baja no recibe nada.

**Resultado en staging (1 de enero de 2027, iPhone de Alex):**
- Sin activar los avisos no llegó ninguno.
- Con los avisos activos, un envío de la copia del formulario avisó una sola vez en menos de 10 segundos, con el teléfono bloqueado.
- Con un Enfoque activo, iOS lo entrega en el resumen del Enfoque; al cambiar a un Enfoque que no lo silencia, aparece fuera del resumen.
- Con el servicio de avisos caído, el cliente se guarda: lo cubren las pruebas (`test/push/notices.test.ts`), no se probó en staging.
- CPU con `wrangler tail`, 10 envíos de la copia del formulario con 90 s entre cada uno y un dispositivo suscrito. Los 10 avisos salieron (201):
  - Webhook: 4, 4, 3, 7, 4, 2, 2, 2, 6 y 2 ms.
  - Consumidor de la cola con el aviso: 6, 12, 8, 10, 6, 13, 11, 13, 6 y 6 ms. Seis pasan de 7 ms y cuatro pasan de 10 ms, aunque ninguna falló. En la tarea 3a, sin aviso, el consumidor gastaba de 1 a 6 ms. **No cumple:** se detiene la tarea hasta decidir qué hacer.
  - Alex eligió mandar el aviso en su propio mensaje de la cola, en otra invocación.
- CPU con el aviso en su propio mensaje (rama `phase-2-task-3-notice-message`, versión `0805005f`), 10 envíos más con el mismo método. Los 10 avisos salieron (201), de 6 a 10 segundos después del envío:
  - Webhook: 8, 4, 4, 4, 3, 3, 8, 4, 2 y 8 ms.
  - Consumidor que crea el lead: 4, 4, 4, 4, 9, 4, 2, 4, 2 y 2 ms.
  - Consumidor que manda el aviso: 2, 4, 3, 3, 6, 3, 2, 2, 2 y 2 ms.
  - **Cumple:** ninguna invocación pasa de 10 ms y el aviso no pasa de 7. El 9 del consumidor que crea el lead es código de la 3a, que no cambió: queda a la vista en la revisión diaria.
- Alex dio de baja su dispositivo con `npm run revoke` en staging, sin problemas, y después volvió a activar los avisos. Que la baja borra la suscripción y sus avisos lo cubren también las pruebas (`test/push/notices.test.ts`).

Si la medición no cabe en el límite, se detiene la tarea y se decide entre simplificar o activar el plan de 5 USD al mes. El correo de Tally sigue como segundo aviso.

> **Entrega A.** Publica las tareas 1 a 3 en producción con el modo en `hoja`. Andy instala la app, activa avisos y sigue trabajando en la hoja.

### 4. Estados, historial y Deshacer

- [x] Barra de acciones según la tabla de `docs/diseno.md`, dentro del detalle en pantallas grandes.
- [x] Cada cambio guarda estado e historial en la misma operación y compara `version`. Si otra persona lo cambió antes, la app muestra cómo quedó.
- [x] Deshacer durante unos segundos. Agrega un evento; nunca borra historial.
- [x] “Ya reservó” pide solo la fecha de reservación, con hoy como valor inicial. La fase 3 la necesita para calcular los 30 días de la comisión.
- [x] “Perdido” pide un motivo opcional. “Reabrir” regresa al estado anterior.
- [x] El teléfono sube al encabezado, con un ícono para copiarlo (decisión 1).

Va en dos PR, porque “Deploy staging (branch)” rechaza migraciones: primero la base y la API, que no se ven; después las pantallas, que se revisan en staging desde su rama.

Falta revisar las pantallas en staging con el iPhone.

**Aceptación:** pruebas de cada transición permitida y prohibida, de dos cambios simultáneos y de Deshacer después de un cambio ajeno. Repetir la misma petición no duplica el evento.

### 5. WhatsApp con plantillas

- [x] Plantillas por estado, guardadas en la base y editables por Andy desde su cuenta.
- [x] Vista previa con los datos del cliente; “Editar” cambia solo ese envío. Un dato faltante se resalta y no deja huecos en el texto.
- [x] Desde Nuevo, abrir WhatsApp marca Contactado y ofrece Deshacer. En los demás estados solo deja registro.
- [x] El historial guarda la plantilla y si se editó, no el texto.
- [x] Teléfono inválido: permite corregirlo ahí mismo.

Va en dos PR por la migración, igual que la tarea 4: primero la base y la API; después las pantallas, en una rama que sale de `main`.

Falta la aceptación en el iPhone: hasta entonces la tarea sigue en revisión.

**Aceptación:** en un iPhone real abre el chat correcto con acentos, saltos de línea y emojis, y al volver la app sigue en el mismo cliente con el cambio guardado.

### 6. Edición y próximo contacto

- [x] Editar datos principales, notas, prioridad y fecha de reservación (pasados los 7 s de Deshacer, es la única forma de corregirla). Las respuestas originales del formulario no cambian.
- [x] Próximo contacto con opciones rápidas: mañana, en 3 días, en una semana u otra fecha.
- [x] Categoría “Volver a escribir” en Hoy, con los de hoy y los atrasados.
- [x] Una nota sin guardar no se pierde al salir, recibir una llamada o quedarse sin red.

Va en un solo PR, porque no lleva migración. Falta la aceptación en el iPhone: nota a medias, entra una llamada, cerrar la app por completo y volver. Hasta entonces la tarea sigue en revisión.

**Aceptación:** “mañana” es correcto a las 23:30 en hora de México. Dos personas editando al mismo cliente no se pisan. Reprocesar desde Campos no cambia un dato corregido a mano.

### 7. Alta rápida y duplicados

- [x] “+” abre Cliente con nombre y teléfono; lo demás en “Agregar más detalles”. No se muestran Reservación ni Tarea.
- [x] Si el teléfono ya existe, avisa antes de guardar y ofrece abrir al cliente. Permite continuar: un cliente puede tener otro viaje.
- [x] El detalle indica si hay otros registros con el mismo teléfono. No se fusionan.

Falta medir los 20 segundos en el iPhone de Andy. Hasta entonces la tarea sigue en revisión.

**Aceptación:** Andy da de alta a alguien en menos de 20 segundos. Dos toques en Guardar o un reintento con mala señal crean un solo cliente. `55…`, `+52 55…` y `521 55…` se reconocen como el mismo teléfono.

### 8. Filtros y en espera

- [x] Filtros por destino, fecha de viaje y prioridad, combinables con estado y búsqueda.
- [x] Si la fecha de inicio está a más de un año, el cliente lleva la marca “Más de un año” y la app sugiere pasarlo a En espera. **No lo cambia sola:** un cliente nuevo debe seguir en Nuevo hasta que Andy le escriba.
- [x] La lista En espera se agrupa por destino y año de viaje, por ejemplo “Disney World 2028”. Quien no tiene fecha va en un grupo aparte.
- [x] “Ya abrió” se aplica a los grupos que Andy elija, porque Disney y Universal publican en fechas distintas. Muestra a cuántos afecta, pide confirmar y los pasa a Por cotizar.
- [x] Un grupo al que ya le falta un año o menos aparece señalado para revisarlo.
- [x] Andy les escribe uno por uno: un enlace de WhatsApp no permite el envío masivo.
- [x] Nuevo y Cotización enviada muestran primero a quien lleva más tiempo esperando; las demás listas siguen igual.

**Aceptación:** con 1,000 clientes inventados, cualquier combinación responde en menos de un segundo con 4G. “Más de un año” se calcula con la fecha de hoy en México y es correcto un día antes, el mismo día y un día después del límite. Un grupo de 60 clientes cambia completo una sola vez, aunque se corte la red.

Falta medir en staging el segundo con 4G; en local, cada consulta de la API con 1,000 clientes tarda unos milisegundos.

### 9. Campos propios

Hoy una pregunta solo puede asignarse a nueve campos fijos. Las demás se conservan en Respuestas, pero Campos las muestra “Sin campo”.

- [x] En Campos, cada pregunta puede ir a uno de los nueve campos de la app **o** a un nombre que Alex escribe, como “Edades” o “Tiene visa”. Al escribir, sugiere los nombres ya usados.
- [x] Varias preguntas pueden compartir un nombre, porque cada destino tiene las suyas.
- [x] El detalle muestra ese nombre y su respuesta. Si varias preguntas del mismo nombre tienen respuesta, se muestran todas.
- [x] Un contador indica cuántas preguntas siguen sin nombre. Una pregunta nueva no bloquea ni pierde al cliente: aparece con su texto original.
- [x] Renombrar actualiza a todos los clientes de ese formulario sin reprocesar ni cambiar sus respuestas guardadas.
- [x] Los nueve campos siguen fijos: de ellos dependen WhatsApp, filtros, fechas y duplicados.

La columna actual solo acepta los nueve valores. El nombre propio va en una columna o tabla nueva, para no rehacer la que usa producción. Los clientes importados de la hoja conservan sus encabezados, porque no traen la clave de cada pregunta.

Va en dos PR por la migración, igual que la tarea 4: primero la base y la API, que no se ven; después las pantallas, en una rama que sale de `main`.

**Aceptación:** todas las preguntas de la copia quedan con campo o nombre. Agregar una pregunta en Tally, nombrarla y renombrarla se refleja en el detalle sin cambiar código. Una prueba confirma que ningún dato guardado se modificó.

Aceptada el 2027-01-02. En staging, las 29 preguntas de la copia tienen campo (10) o nombre propio (19). Alex agregó una en Tally, la nombró y la renombró, y vio el cambio en el detalle. En el iPhone, el teclado no tapa el texto ni los botones de Campos.

### 10. Diseño y seguridad

- [ ] `/impeccable audit` de las pantallas nuevas en 390, 744, 1024, 1180 y 1440 px; corregir lo grave.
- [ ] En una sesión nueva, revisar permisos de cada escritura, modo de trabajo, avisos, service worker, enlaces de WhatsApp y textos que escribe el cliente.
- [ ] Confirmar que ningún registro ni aviso lleva nombres, teléfonos o mensajes.
- [ ] Andy hace en staging el recorrido completo con clientes inventados.

**Aceptación:** sin hallazgos críticos, altos ni medios abiertos, y Andy completa el recorrido sin ayuda.

### 11. Respaldo y cambio de la hoja

- [ ] Comando que exporta la base de producción y la cifra fuera del repositorio. Se corre cada semana.
- [ ] Comando que restaura ese respaldo en una base local y compara totales.
- [ ] Comando por terminal para exportar o eliminar a un cliente por id, para las solicitudes que lleguen a `privacidad@`.
- [ ] Al eliminar, queda un registro anónimo para reportes: destino, estado final, canal, mes de solicitud y mes de viaje. Se borran nombre, contacto, respuestas, notas, historial, envío original y cualquier id que lleve a Tally.
- [ ] Los respaldos tienen una fecha de caducidad, para que un cliente eliminado no permanezca ahí para siempre.
- [ ] Lista de los cambios hechos en la app desde una fecha, por si hay que volver a la hoja.

**Aceptación:** un respaldo restaurado tiene los mismos totales por estado. Tras eliminar a un cliente inventado, ninguna tabla permite identificarlo y su registro anónimo sigue contando en los totales.

La eliminación automática por antigüedad queda para la fase 5, junto con los reportes. Usará este mismo proceso. Falta definir cada cuánto tiempo y que coincida con el aviso de privacidad.

## Día del cambio (entrega B)

Hazlo un día tranquilo, con Andy disponible. Dura lo que tarde la comprobación, no hay que apagar nada.

- [ ] Siete días sin diferencias y tareas 4 a 11 terminadas.
- [ ] Publicar en producción, todavía en modo `hoja`.
- [ ] Andy deja de editar la hoja y anota quiénes están en azul: ese color no viaja en el CSV.
- [ ] Hacer un respaldo y guardar un punto de regreso de D1.
- [ ] Exportar los dos CSV, importar en modo de prueba, comparar totales por estado y aplicar.
- [ ] Cambiar a modo `app`.
- [ ] Andy marca como Por cotizar a los que estaban en azul y revisa a cinco clientes al azar.
- [ ] Proteger la hoja contra edición. Tally sigue enviando ahí como copia.
- [ ] Borrar los CSV de la Mac.

### Si hay que regresar

Durante la primera semana Andy puede volver a la hoja: se usa la lista de cambios para pasar a mano lo hecho en la app y se cambia a modo `hoja`. No vuelvas a importar antes de copiar esos cambios, porque se perderían.

### La fase termina cuando

- [ ] Andy trabaja siete días seguidos solo desde la app.
- [ ] Ningún cliente se perdió ni quedó duplicado por error.
- [ ] Todos los avisos llegaron o quedó explicado por qué no.
- [ ] Hay un respaldo restaurado con éxito.

Hasta la fase 3, la app no vigila el plazo de 30 días de las comisiones. **Andy debe seguir controlándolo como hoy.** Conviene empezar la fase 3 enseguida.

## Decisiones

Respondidas el 30 de diciembre de 2026 e incorporadas en las tareas. Las respuestas 4, 6 y 8 cambiaron el plan: crearon la tarea 9 y ajustaron las tareas 8 y 11.

| # | Quién | Pregunta | Propuesta | Antes de la tarea | Respuesta |
| --- | --- | --- | --- | --- | --- |
| 1 | Andy | ¿El teléfono sube al encabezado del detalle? | Sí, con botón para copiarlo | 4 | Propuesta aceptada |
| 2 | Andy | ¿Quién va primero en Nuevo y Cotización enviada? | Quien lleva más tiempo esperando | 8 | Propuesta aceptada |
| 3 | Andy | ¿El aviso puede mostrar el nombre con el teléfono bloqueado? | No, solo el destino | 3 | Propuesta aceptada |
| 4 | Alex | ¿Alex recibe avisos de clientes nuevos? | Solo Andy; Alex recibe los del sistema dentro de Campos | 3 | Propuesta aceptada; hay preguntas que actualmente no tienen campo por lo cual se debe revisar este punto para que todos tengan, ya sea con un listado o un campo de texto editable para que yo manualmente los asigne desde Campos sin depender de una lista |
| 5 | Andy | ¿Qué mensaje usa en cada estado? | Partir de los textos del prototipo | 5 | Propuesta aceptada |
| 6 | Andy | ¿Qué aperturas está esperando? | Disney 2028 y Universal 2027 | 8 | Disney y Universal publican sus calendarios en diferentes fechas, pero puede ser todas las solicitudes con fecha de inicio mayor a 1 año de manera general |
| 7 | Alex | ¿Se adelanta el respaldo de la fase 7? | Sí, la hoja deja de ser respaldo | 11 | Propuesta aceptada |
| 8 | Alex | ¿Se agrega la eliminación de un cliente por solicitud? | Sí, por terminal y sin pantalla | 11 | Si, posteriormente debe haber un proceso que elimine los datos cada x tiempo pero dejando un registro para fines de reporteo |

Las filas 7 y 8, el modo de trabajo y el próximo contacto en esta fase son propuestas nuevas; no estaban asignadas así en el plan original.

## Para empezar

Primero, una rama corta para poner los documentos de acuerdo:

> Lee docs/fase-2.md. Solo cambia documentos, no código. Registra en docs/decisiones.md las ocho decisiones respondidas. En docs/diseno.md, resuelve las dos preguntas abiertas y agrega el comportamiento de En espera (tarea 8), Campos propios (tarea 9), Volver a escribir (tarea 6) y el modo de trabajo (tarea 1). En docs/fase-1.md, quita de los pendientes lo que ya se cerró; si no hay evidencia de que se cerró, pregúntame. Muéstrame los cambios antes de confirmar.

Después, para la tarea 1, usa `/clear`, `/model opus` y `/effort high`, entra en modo plan y pega:

> Lee CLAUDE.md, docs/fase-2.md, docs/diseno.md y docs/decisiones.md. Haz solo la tarea 1 de la fase 2. Producción ya corre la fase 1 y está en monitoreo: la hoja sigue siendo la oficial y main debe poder publicarse en cualquier momento. La migración solo agrega y la versión publicada hoy debe funcionar con ella. Revisa todas las rutas y scripts que escriben en leads, incluida la importación. Presenta el plan, los riesgos y las pruebas, y espera mi aprobación. No publiques ni toques bases remotas.

Para la tarea 3a, usa `/clear`, `/model opus` y `/effort xhigh`, entra en modo plan y pega:

> Lee CLAUDE.md, docs/fase-2.md (tarea 3a) y docs/decisiones.md. Haz solo la tarea 3a: el webhook de Tally gasta de 14 a 20 ms de CPU y el límite es de 10. Es un arreglo de producción en su propia rama, desde main. Perfila con datos inventados antes de cambiar nada, separa el arranque en frío del trabajo de cada solicitud y no cambies el comportamiento del webhook ni del cron. Presenta lo que encuentres, el plan y cómo medirás en staging, y espera mi aprobación. No publiques ni toques bases remotas sin pedírmelo.

Para cada tarea siguiente, elige el modelo y esfuerzo de la tabla y pega:

> Continúa con la tarea N de docs/fase-2.md. Revisa docs/decisiones.md y la sección correspondiente de docs/diseno.md. Si algo se contradice, pregunta. Presenta el plan y espera mi aprobación.
