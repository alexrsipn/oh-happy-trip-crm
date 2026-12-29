# Decisiones

| Fecha | Decisión | Motivo |
| --- | --- | --- |
| 2026-12-28 | Cloudflare Workers y D1 en lugar de OCI | Sin servidor que mantener; Oracle puede reclamar instancias inactivas |
| 2026-12-28 | Base relacional con JSON para las respuestas | Los datos del negocio se cruzan y se suman; el formulario cambia de forma |
| 2026-12-28 | PWA, sin app nativa ni widget | Cubre ícono y notificaciones sin App Store |
| 2026-12-28 | Tally se conserva en el primer rollout | Funciona y casi no cambia |
| 2026-12-28 | La hoja y su script no se modifican | El esfuerzo va a la app |
| 2026-12-28 | El plazo de la comisión es de 30 días desde la reservación | Confirmado por Andy |
| 2026-12-28 | ohhappytrip.com, por comprar al empezar la fase 2 | Mientras tanto se usa `workers.dev` |
| 2026-12-28 | TypeScript 6.0 y no 7 | Angular 22 y typescript-eslint exigen `>=6.0 <6.1` |
| 2026-12-28 | Hono 5 | Versión vigente; la 4.x solo recibe parches de seguridad hasta abril de 2027 |
| 2026-12-28 | Vitest 5 en todo el repositorio, con `@cloudflare/vitest-plugin` para el Worker | Una sola versión mayor; Cloudflare da por obsoleto `vitest-pool-workers`, que no admite Vitest 5 |
| 2026-12-28 | `GET /api/health` es pública y responde solo `{"status":"ok"}` | Sirve para comprobar la publicación (tarea 3) sin revelar nada |
| 2026-12-28 | En desarrollo, `ng serve` con proxy de `/api` hacia `wrangler dev`; `npm run preview` sirve todo desde el Worker | Recarga en caliente sin perder el mismo origen; preview reproduce producción |
| 2026-12-28 | Tipos del Worker con `wrangler types`, versionados y revisados con `--check` | Recomendación vigente de Cloudflare en lugar de `@cloudflare/workers-types` |
| 2026-12-28 | `@oht/shared` se publica como código TS sin compilar | Angular, Wrangler y Vitest lo compilan directamente; no hay paso de build |
| 2026-12-28 | Drizzle ORM 0.45 y no la 1.0 candidata | Es la versión `latest` en npm; se migra cuando la 1.0 sea estable |
| 2026-12-28 | La migración SQL es la fuente de verdad; el esquema de Drizzle la describe y no se usa drizzle-kit | Las migraciones se escriben a mano y las aplica Wrangler; `test/schema.test.ts` comprueba que coinciden |
| 2026-12-28 | `users.email` tiene `COLLATE NOCASE` solo en la migración | Drizzle no puede declararlo; la prueba de esquema lo acepta como única diferencia |
| 2026-12-28 | Bases separadas: local en `apps/api/.wrangler/state`, pruebas en memoria por archivo, sin bindings remotos | Las pruebas no pueden tocar la base de desarrollo ni una remota |
| 2026-12-28 | Sin `database_id` en `wrangler.jsonc` hasta la tarea 3 | Wrangler no lo exige en local; staging y producción se crean con sus ambientes |
| 2026-12-28 | `passkeys.public_key` se lee como `Uint8Array` | El tipo `blob` de Drizzle usa `Buffer` de Node, que el Worker no tiene sin `nodejs_compat` |
| 2026-12-28 | No registrar en logs el error de Drizzle tal cual | Su mensaje incluye los parámetros de la consulta, que pueden ser nombres o teléfonos; usar `error.cause` o un código propio |
| 2026-12-28 | Producción se publica solo con el flujo manual `Deploy production`, sobre `main` y con el mismo commit ya publicado en staging | En un repositorio privado con GitHub Free no hay revisores obligatorios, secretos por ambiente ni protección de ramas |
| 2026-12-28 | Secretos de Cloudflare como secretos del repositorio; los flujos de pull request no los usan | GitHub Free no ofrece secretos por ambiente en repositorios privados; solo Alex escribe en el repositorio |
| 2026-12-28 | CI aplica solo las migraciones de staging al llegar a `main`; las de producción, dentro del flujo manual | Staging siempre tiene el esquema de `main`; la aprobación queda donde hay datos reales |
| 2026-12-28 | Workers `oh-happy-trip-staging` y `oh-happy-trip-production`, con bases D1 del mismo nombre en WNAM | Nombres que da Wrangler a cada ambiente; la ubicación la eligió D1 según dónde se crearon |
| 2026-12-28 | Publicar con `npx wrangler` del lockfile, no con `cloudflare/wrangler-action`; acciones de GitHub fijadas a un commit | Ninguna acción de terceros recibe el token, y una etiqueta movida no cambia lo que corre |
| 2026-12-28 | `secretlint` 15.0.1 dentro de `npm run check` | Detecta secretos antes de subirlos; se eligió la última versión con una semana publicada |
| 2026-12-28 | Workers Logs activado | En el plan gratuito incluye 0.5 GB diarios sin cobro; si se pasa, deja de registrar hasta el día siguiente |
| 2026-12-29 | Aceptación de la tarea 3 verificada | El merge del PR #3 publicó solo staging, con su migración aplicada; el Worker de producción no existe y su migración sigue pendiente. El token y el id de cuenta no aparecen en el repositorio ni en los registros de Actions |
| 2026-12-29 | El webhook verifica la firma sobre el cuerpo crudo y, si no coincide, sobre `JSON.stringify(JSON.parse(cuerpo))`; el log anota el modo | El ejemplo de Tally firma el JSON re-serializado; con envíos reales se decide si el respaldo sobra |
| 2026-12-29 | Límite de 512 KiB para el cuerpo del webhook (413) | Un envío pesa unos KB y los archivos llegan como URL; D1 admite hasta 2 MB por fila |
| 2026-12-29 | Sin `TALLY_SIGNING_SECRET` el webhook responde 500 y no guarda | Es un error de configuración: Tally reintenta hasta un día y el envío llega cuando se corrige |
| 2026-12-29 | JSON firmado sin `submissionId` o `createdAt` responde 422; otro `eventType` responde 200 sin guardar | Sin id no hay llave para `submissions`; Tally solo documenta `FORM_RESPONSE` |
| 2026-12-29 | `submissions.payload` guarda el cuerpo crudo exacto | Permite volver a verificar la firma y reinterpretar sin pérdidas |
| 2026-12-29 | `TALLY_SIGNING_SECRET` declarado en `secrets.required` de cada ambiente; en local va en `.dev.vars` | `wrangler types` lo tipa y `wrangler dev` avisa si falta; el valor real nunca entra al repositorio |
| 2026-12-29 | La URL del webhook en Tally debe incluir `/api` | Sin ese prefijo la petición la atienden los archivos estáticos y Tally recibe 405 |
| 2026-12-29 | Tally firma el cuerpo tal como lo envía: el primer envío real (14 KB, con acentos) era idéntico a su `JSON.stringify(JSON.parse())` y coincidió en modo `raw` | Confirma que verificar el cuerpo crudo basta |
| 2026-12-29 | `fixtures/tally-ejemplo.json` es el envío real de la copia con nombre, teléfono, correo, textos libres, ids del envío y tokens de los enlaces sustituidos | Conserva la forma real del formulario (52 campos, ids de preguntas y opciones) sin datos personales |
| 2026-12-29 | Se quita el respaldo de firma: solo se verifica el cuerpo crudo | Tally envía exactamente el texto que firma; el respaldo no podía dar un resultado distinto y la tarea pide el cuerpo crudo |
| 2026-12-29 | Aceptación de la tarea 4 verificada: el `submissionId` del webhook (`vX7l4Md`) es igual al `Submission ID` de la hoja de prueba | La importación de la tarea 7 une la hoja y los envíos por ese id |
| 2026-12-29 | Campos clave: `name`, `phone`, `destination` y `start_date` | Lo mínimo para contactar y cotizar; el resto se llena si llega |
| 2026-12-29 | Sin respuesta en una pregunta asignada: el campo va a `missing_fields`, sin aviso. Sin pregunta asignada en el envío: aviso `unmapped_field:<form>:<campo>` | Distingue a quien no contestó de un formulario que cambió (pregunta borrada o rehecha) |
| 2026-12-29 | Destino fuera del catálogo: aviso `unknown_destination:<texto>`; teléfono inválido: sin aviso, el lead muestra el original | El destino nuevo pide agregar el catálogo; el teléfono es un dato para Andy, no un problema del sistema |
| 2026-12-29 | Las opciones se traducen con la lista `options` del propio envío; las respuestas vacías no entran a `answers` | Una opción nueva no requiere código; el envío completo sigue en `submissions.payload` |
| 2026-12-29 | Varias preguntas para un campo: gana la primera con respuesta, en el orden del formulario | Regla simple y predecible; las demás quedan en `answers` |
| 2026-12-29 | Id del lead `tally_<submissionId>` | Dos procesos simultáneos chocan con la llave primaria y no duplican; la importación también une por Submission ID |
| 2026-12-29 | `created_at` y `status_changed_at` del lead = `submitted_at` del envío | La antigüedad cuenta desde que la persona envió el formulario |
| 2026-12-29 | El webhook interpreta al momento; un cron `*/10 * * * *` reprocesa hasta 5 envíos sin lead (los sin error primero) | Fallos pasajeros se corrigen solos; uno persistente deja `submissions.error` y el aviso `processing_failed`. Usa 1 de los 5 Cron Triggers de la cuenta |
| 2026-12-29 | Preguntas vistas en sentencias de 16 filas | D1 admite 100 parámetros por sentencia; un `batch()` cuenta como una sola consulta |
| 2026-12-29 | Asignación inicial de preguntas de la copia en `apps/api/seeds/staging-form-questions.sql`, aplicada a mano con aprobación | La pantalla «Campos» llega en la tarea 9; las pruebas usan el mismo archivo |
| 2026-12-29 | `@simplewebauthn/server` 14.2.1 y `@simplewebauthn/browser` 14.2.0 | Biblioteca mantenida; solo usa WebCrypto, así que el Worker no necesita `nodejs_compat`. El Worker pasa de 52 a 188 KiB comprimidos, lejos del límite de 3 MB del plan gratuito |
| 2026-12-29 | Llaves residentes con verificación obligatoria (Face ID, huella o código del equipo) y sin attestation | Se entra sin escribir correo; no hace falta saber la marca del autenticador |
| 2026-12-29 | RP ID y origen esperados salen del host de la propia petición | Funciona igual en local, staging y el dominio futuro sin configuración; `workers.dev` está en la Public Suffix List, así que el RP ID es el host completo |
| 2026-12-29 | Sesión en `__Host-oht_session` (`HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`), token de 32 bytes y SHA-256 en `sessions`; 30 días, se renueva al usarse si le quedan menos de 15 | Andy no vuelve a entrar mientras use la app; un token aleatorio largo no necesita un hash lento |
| 2026-12-29 | Middleware que niega por omisión: la lista `PUBLIC_ROUTES` se revisa antes de buscar la ruta; sin sesión, una ruta desconocida responde 401 | Regla 3; una ruta nueva queda protegida aunque nadie lo recuerde. `test/auth/access.test.ts` recorre `app.routes` |
| 2026-12-29 | `Origin` propio en toda escritura salvo el webhook, con middleware propio y no el `csrf` de Hono | El de Hono solo revisa formularios, no JSON |
| 2026-12-29 | Invitaciones y recuperación con códigos de 100 bits (base32 de Crockford, `XXXXX-XXXXX-XXXXX-XXXXX`), guardados como SHA-256 | No se adivinan, se escriben sin confundir letras y caben en el límite de CPU |
| 2026-12-29 | Invitación de 72 horas desde `npm run invite -w @oht/api`, que escribe con `wrangler d1 execute --env … --remote`; el enlace lleva el código después del `#` | No hay registro público; el código no llega a ningún servidor ni log. Con un correo existente sirve para otro dispositivo y no cambia nombre ni rol |
| 2026-12-29 | 8 códigos de recuperación al registrar la primera llave; cada uno registra la llave de un teléfono nuevo y se gasta. Al gastar el último se entregan 8 nuevos | Recuperar exige registrar una llave; nunca hay sesión sin llave |
| 2026-12-29 | Gastar el código, guardar la llave, abrir la sesión y crear códigos en un solo `batch()`, cada inserción condicionada a que el código siga sin usar | Dos registros simultáneos con el mismo código dejan uno solo |
| 2026-12-29 | Límite de intentos con el binding Rate Limiting: 10 por minuto por IP en las rutas públicas de acceso, `namespace_id` distinto por ambiente; si el binding falla, se deja pasar | Frena abusos sin tabla nueva. La documentación oficial no dice si el plan gratuito lo incluye ni si se cobra; se confirma al publicar en staging |
| 2026-12-29 | El cron también borra retos y sesiones vencidos | Las tablas no crecen sin límite |
| 2026-12-29 | Un error no previsto en `/api/*` responde `{"error":"internal_error"}` | Nunca texto de Hono ni detalles de D1 al cliente |
| 2026-12-29 | Fuentes Poppins y Figtree desde `@fontsource` 6.0.0, solo latín | `docs/diseno.md` pide servirlas desde la propia app |
| 2026-12-29 | El binding Rate Limiting funciona en el plan gratuito | La publicación de staging con `AUTH_LIMITER` terminó sin error; Cloudflare no muestra cobro por él |
| 2026-12-29 | «Cerrar sesión» solo lleva a la pantalla de entrada cuando el servidor confirma que borró la sesión; un 401 cuenta como cerrada. Si falla, la app se queda en el inicio y lo dice | En staging, un cierre que no llegó al servidor dejó la cookie vigente mientras la app mostraba la pantalla de entrada |
| 2026-12-29 | Aceptación de la tarea 6 verificada en staging | La dueña entró como `owner` y el admin como `admin`, cada quien con la llave de su iPhone después de cerrar sesión; las dos invitaciones quedaron gastadas. La ruta de cada `/api/*` sin sesión la cubre `test/auth/access.test.ts` |
| 2026-12-29 | La importación une `Tally(ReadOnly)` y `Seguimiento` por Submission ID = ID interno; el lead se llama `tally_<SubmissionID>`, igual que el del webhook | Un envío nunca da dos leads, venga por la hoja o por Tally |
| 2026-12-29 | Cuando Seguimiento repite un dato (cliente, teléfono, destino, personas, presupuesto) y lo tiene lleno, gana Seguimiento | Es la copia de trabajo de Andy; en una fila el presupuesto solo estaba ahí |
| 2026-12-29 | De Seguimiento se importan estado, notas internas y prioridad manual; no las columnas que calcula la hoja (prioridad sugerida o efectiva, puntuación, motivos, país, «Ver detalle») | La app calculará lo suyo; importar valores derivados los congelaría |
| 2026-12-29 | Respuestas importadas con `key: null`, el encabezado de la hoja como texto y `type: 'SHEET'`; sin columnas vacías ni casillas por opción | Mismo formato que `docs/modelo-de-datos.md`; las casillas repiten la columna del grupo |
| 2026-12-29 | Cada fila de la hoja se guarda en `submissions` con `source = 'sheet'`; si ese Submission ID ya llegó por webhook, se respeta el de Tally | Regla 1: el original queda guardado; un envío real no se reemplaza por su copia |
| 2026-12-29 | Repetible: un lead que ya existe solo cambia estado (con su evento `status_changed`), notas y prioridad; nada más | El día del cambio se vuelve a correr sin pisar datos del webhook ni correcciones |
| 2026-12-29 | Estado o prioridad desconocidos, filas sin pareja, ids repetidos o columnas faltantes detienen la importación antes de escribir | No se adivina; los mensajes llevan fila e id, no nombres |
| 2026-12-29 | `Submitted at` de la hoja está en UTC | El envío más reciente del CSV (16:59:11) sería posterior a la exportación (17:41 UTC) si fuera hora de México |
| 2026-12-29 | `wrangler d1 execute --file` en local aplica todo o nada: un archivo que falla a la mitad no deja filas | Comprobado con una tabla desechable; en remoto no se probó, y por eso cada sentencia es repetible |
| 2026-12-29 | Los datos reales de la hoja se cargan solo en la base local por ahora; producción, después de la tarea 10 y con aprobación | Staging lleva datos inventados; la revisión de seguridad va antes de cargar datos reales |
| 2026-12-29 | `.gitignore` sigue excluyendo todo `*.csv`, con excepción explícita de `fixtures/sheet-tally-ejemplo.csv` y `fixtures/sheet-seguimiento-ejemplo.csv` | Un CSV real nunca entra por descuido; los de ejemplo, con datos inventados, los necesitan las pruebas en CI |
| 2026-12-29 | `docs/diseno.md` es la referencia de diseño; si `docs/prototipo.html` no coincide, manda `diseno.md` | Andy aprobó la dirección; así el código, el prototipo y las tareas no se contradicen |
| 2026-12-29 | En la fase 1 la barra inferior lleva solo Hoy y Clientes; Ganancias entra en la fase 3 y Viajes en la 4 | `diseno.md` pide no mostrar botones que todavía no funcionan |
| 2026-12-29 | El buscador de Clientes (nombre, destino o teléfono) entra en la tarea 8 y busca en el servidor | Con 1,000 leads no basta el filtro por estado |
| 2026-12-29 | Botón de cuenta con las iniciales en el encabezado de Hoy: Cerrar sesión y, para admin, Campos | Cerrar sesión ya existe y la tarea 9 necesita una entrada; la barra no tiene lugar para ellos |
| 2026-12-29 | En la fase 1 las notas del detalle son de solo lectura | Editar leads no entra en la fase 1; el prototipo sí permite editarlas |
| 2026-12-29 | La tarea 9 empieza solo cuando la auditoría de diseño con impeccable de la tarea 8 no deja hallazgos graves abiertos | Corregir la base visual antes de que la usen más pantallas |
| 2026-12-29 | `GET /api/leads` pagina por cursor (`created_at` y `id` del último renglón), 50 por omisión y 200 como tope; parámetros `status`, `q`, `cursor` y `limit`. La web usa `?estado=` en su dirección | Con `OFFSET`, un lead que llega mientras se recorre la lista repetiría un renglón |
| 2026-12-29 | La búsqueda no agrega columna: SQL compara nombre y destino sin acentos ni mayúsculas con `replace()` encadenados, y el teléfono solo con dígitos | Evita una migración y mantenerla al día; con menos de unos miles de leads el recorrido completo lo hace D1, no el CPU del Worker. Revisar si la tabla pasa de 10,000 |
| 2026-12-29 | `/api/leads/*` responde con `Cache-Control: private, no-store` | Datos personales: ni el navegador ni un intermediario guardan copia |
| 2026-12-29 | El detalle es una ruta hija de Clientes: la lista sigue montada debajo y conserva su posición. Volver con el botón o Escape invierte la transición; con el gesto o el botón atrás de Safari no se agrega animación propia | `diseno.md` pide no duplicar el gesto de iOS; se prueba en un iPhone real |
| 2026-12-29 | Con el detalle abierto, la lista y la barra inferior quedan `inert` (`DetailState` en la raíz) | La auditoría encontró que Tab llegaba a la barra tapada (WCAG 2.4.11) |
| 2026-12-29 | Al volver a la app (`visibilitychange`) se actualizan conteos, lista y detalle sin pantalla de carga; Actualizar vuelve a pedir tantos renglones como ya había, hasta 200 | Datos nuevos sin perder el lugar en la lista |
| 2026-12-29 | La animación de carga cuenta cada espera de la app ya arrancada (navegación, primera lista, detalle sin renglón previo) y aparece si una pasa de 300 ms | Mientras baja el JavaScript inicial (unos 100 KB comprimidos) todavía no hay app que la dibuje |
| 2026-12-29 | La ilustración de Hoy, los íconos y los trazos de carga se toman del prototipo como arte; el código es nuevo. `ui/loading-trace.ts` lleva los números de `docs/trazo-carga.svg` | `diseno.md`: copiar el comportamiento, no el código del prototipo |
| 2026-12-29 | `npm run fake-leads -w @oht/api` genera leads inventados con ids `fake_` en un archivo SQL; no toca ninguna base | Para la aceptación en staging y para revisar la app sin la base local, que tiene datos reales |
| 2026-12-29 | Auditoría de impeccable de la tarea 8: 17/20, sin P0 ni P1. Se corrigieron los dos P2 (foco en la barra tapada, contraste del texto de ejemplo) y cuatro P3. Se queda el corte de los filtros en el borde derecho | El corte avisa que la fila se desplaza, como en el prototipo aprobado. El informe completo queda en `apps/web/.impeccable/audit/`, que impeccable excluye de git |
| 2026-12-29 | En la fase 1, Hoy casi no se desplaza: con cuatro categorías el encabezado rara vez se encoge | El encogimiento ya funciona; se nota cuando lleguen pendientes y próximos 10 días (fase 4) |
| 2026-12-29 | `PRODUCT.md` en la raíz guarda el producto para impeccable; `docs/diseno.md` sigue siendo la única referencia de diseño y no se crea `DESIGN.md` | impeccable necesita el contexto del producto para proponer y revisar diseño; lo visual se mantiene en un solo lugar |
