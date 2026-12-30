# Fase 1. Cimientos

**Resultado:** un envío de Tally aparece en la app en menos de 10 segundos, el detalle abre en menos de 1 segundo y cambiar el formulario no pierde ningún lead.

**Modelo:** Opus 5.6 con esfuerzo alto (`/model opus`, `/effort high`). La tarea 10 va en una sesión nueva con `/effort xhigh`.

**Fuera de esta fase:** WhatsApp, cambio de estados desde la app, alta rápida, notificaciones, instalación en el iPhone, comisiones y formulario propio. La hoja actual sigue funcionando sin cambios.

## Lo que hace Alex a mano

- [x] Crear el repositorio privado en GitHub.
- [x] Crear la cuenta de Cloudflare en el plan gratuito, con verificación en dos pasos.
- [x] Ejecutar `npx wrangler login` en la Mac.
- [x] Duplicar el formulario en Tally. Todas las pruebas se hacen con la copia.
- [x] Antes de terminar la tarea 3, crear en Cloudflare un token de API personalizado, limitado a la cuenta, con vencimiento y con permisos Workers Scripts Edit, D1 Edit y Account Settings Read.
- [x] Guardarlo en GitHub como secreto del repositorio `CLOUDFLARE_API_TOKEN`, junto con `CLOUDFLARE_ACCOUNT_ID` (Settings → Secrets and variables → Actions).
- [x] Confirmar que la cuenta tiene subdominio `workers.dev` (Workers → Settings).
- [x] Antes de la tarea 7, exportar a CSV las pestañas `Tally(ReadOnly)` y `Seguimiento` a la carpeta `private/`.

## Tareas

### 1. Esqueleto del proyecto

- [x] Workspaces, TypeScript estricto, lint, formato y pruebas.
- [x] Worker con `/api/health` y Angular con una página vacía, servidos desde el mismo origen.

**Aceptación:** un comando levanta todo en local y otro corre lint, tipos y pruebas.

### 2. Base de datos

- [x] Aplicar `migrations/0001_fase1.sql` en local y crear el esquema de Drizzle que le corresponde.
- [x] Bases separadas para pruebas y producción.

**Aceptación:** una prueba confirma que el esquema de Drizzle coincide con la migración.

### 3. Publicación

- [x] Ambientes `staging` y `production` en Cloudflare, con dirección temporal `workers.dev`.
- [x] GitHub Actions: verificar cada pull request, publicar `main` en staging y producción solo con aprobación manual.

**Aceptación:** un cambio en `main` llega solo a staging. Los secretos no aparecen en el repositorio ni en los logs.

### 4. Recepción de Tally

- [x] `POST /api/webhooks/tally`: verificar `Tally-Signature` (HMAC SHA-256 en base64) sobre el **cuerpo crudo** y en tiempo constante. Rechazar si falta el secreto.
- [x] Limitar el tamaño del cuerpo.
- [x] Guardar en `submissions` y responder 200, también si el id ya existía.
- [x] Guardar un envío real de la copia como ejemplo, con datos inventados, y sustituir `fixtures/tally-ejemplo.json`.

**Aceptación:** firma inválida da 401 y no guarda nada; el mismo envío tres veces deja una sola fila. Se confirma que el `submissionId` del webhook es igual al `Submission ID` de la hoja, porque la importación depende de eso.

### 5. Interpretación de respuestas

- [x] Función pura que convierte un envío en lead, preguntas vistas y campos faltantes.
- [x] Traducir ids de opciones a su texto. Omitir los campos booleanos por opción que Tally agrega a cada grupo de casillas.
- [x] Teléfono: conservar el original y normalizar. Diez dígitos se asumen de México (+52); `521` más diez dígitos pasa a `52`.
- [x] Destino desconocido: guardar el texto, dejar `destination_id` vacío y crear un aviso.
- [x] Crear lead, evento y avisos en un solo `batch()`. Si falla, conservar el error y permitir reprocesar.

**Aceptación:** pruebas para pregunta agregada, renombrada, borrada y rehecha; opción nueva; destino nuevo; varias preguntas para un mismo campo; y teléfono inválido. En todas, el lead se crea y sus respuestas se conservan.

### 6. Acceso

- [x] Llaves de acceso (passkeys) con una biblioteca mantenida; no escribir la criptografía a mano.
- [x] Alta solo con invitación de un uso, generada desde la terminal. No hay registro público.
- [x] Códigos de recuperación de un uso.
- [x] Sesión en cookie `HttpOnly`, `Secure` y `SameSite=Lax`; en la base solo su hash. Cierre de sesión real.
- [x] Verificar `Origin` en cada escritura y limitar los intentos de acceso.

**Aceptación:** una prueba recorre todas las rutas `/api/*` sin sesión y todas responden 401, salvo las permitidas. Andy entra como `owner` y Alex como `admin`.

> Las llaves quedan ligadas al dominio. Al pasar a ohhappytrip.com habrá que registrarlas de nuevo con otra invitación.

### 7. Importación de la hoja

- [x] Script local que lee los dos CSV y los une por `Submission ID` e `ID interno`.
- [x] Convertir estados según `docs/modelo-de-datos.md`; conservar notas y prioridad manual.
- [x] Modo de prueba que muestra totales por estado sin escribir.
- [x] Repetible: al volver a correrlo actualiza estado, notas y prioridad, sin duplicar. Se usará otra vez el día del cambio definitivo.

**Aceptación:** los totales por estado coinciden con la hoja y una segunda ejecución no crea leads.

### 8. Lista y detalle

Sigue `docs/diseno.md`: Base visual, Hoy, Clientes, Detalle, Navegación y Carga. Lo que esa guía asigna a otra fase no se construye ni se muestra: ni la barra de acciones, ni "+", ni Viajes, ni Ganancias, ni tareas.

- [x] Base visual: fuentes servidas por la app, colores por estado, texto de al menos 13 px, campos de 16 px, controles de 44 px y `prefers-reduced-motion`.
- [x] Hoy: ilustración que se encoge al desplazar y avión que entra una sola vez. Categorías Por contactar, Por cotizar, Cotización enviada y En espera, con conteo; cada una abre Clientes con ese filtro. Botón de cuenta con Cerrar sesión.
- [x] Barra inferior solo con Hoy y Clientes: íconos, `aria-label` y punto en la activa.
- [x] Clientes, pensada para el iPhone: buscador por nombre, destino o teléfono, filtros por estado y renglones con iniciales, nombre, destino, fechas, personas, estado (color y nombre) y antigüedad. Paginada desde el servidor.
- [x] Detalle: entra por la derecha y, al volver, la lista sigue donde estaba. El nombre queda en la barra superior al desplazar. Pestañas Viaje (datos clave y notas, solo lectura), Respuestas (todo `answers`) e Historial. Sin barra de acciones.
- [x] Carga con `docs/trazo-carga.svg`, solo si la espera pasa de 300 ms. El detalle usa lo que ya trae la lista y completa el resto sin pantalla de carga.
- [x] Refrescar al volver a la app y con un gesto o botón.
- [x] Contraste suficiente; el estado se lee también sin color.
- [x] Auditoría de diseño con `/impeccable audit` de Hoy, Clientes, detalle y carga, en el ancho del iPhone y con `docs/diseno.md` como brief. Corrige cada hallazgo o anota en `docs/decisiones.md` por qué se queda. **Sin esta casilla no empieza la tarea 9.**

**Aceptación:** en staging, con 1,000 leads inventados, la lista y el detalle responden en menos de 1 segundo con red 4G, y la auditoría no deja hallazgos graves abiertos.

> Medido en local con 4G lento (150 ms, 1.6 Mbps): lista, búsqueda y página siguiente en unos 165 ms; detalle completo en unos 230 ms. Falta repetirlo en staging con los 1,000 leads inventados, que requiere aprobación.

### 9. Pantalla "Campos" (solo admin)

- [x] Lista de preguntas vistas, con su texto, última vez recibida y campo asignado.
- [x] Asignar un campo y volver a procesar los envíos guardados, por lotes.
- [x] Reprocesar no debe pisar estado, notas ni datos corregidos a mano.
- [x] Avisos abiertos visibles para Alex.

**Aceptación:** se borra y rehace la pregunta del teléfono en la copia; el lead entra con aviso y, al asignar la pregunta nueva, aparece su teléfono.

> Probado con el fixture en `apps/api/test/admin/routes.test.ts`. Falta repetirlo en staging con la copia de Tally.

### 10. Revisión de seguridad y salida

- [x] Sesión nueva, sin el contexto de quien escribió el código. Revisar acceso, webhook, inyección, encabezados, dependencias, secretos y logs.
- [ ] Corregir lo grave antes de cargar datos reales.
- [ ] Aviso de privacidad agregado al formulario de Tally.
- [ ] Restaurar la base de staging a un punto anterior, para comprobar que se puede.
- [ ] Conectar el formulario real como webhook adicional. La integración con Google Sheets se queda activa.

> Revisión hecha: sin hallazgos críticos ni altos; tres medios y dos bajos, corregidos o aceptados en `docs/decisiones.md`. Los bajos: faltaban los encabezados de seguridad (CSP y los demás) y el límite de intentos deja pasar si falla, con escrituras en D1 que nadie limita (riesgo aceptado). Los medios: Workers Logs guardaba búsquedas e IP; un teléfono perdido no se podía dar de baja (`npm run revoke`, procedimiento en `README.md`); y Deploy staging (branch) podía llegar a producción. Para marcar «Corregir lo grave» falta confirmar en staging: encabezados con `curl -I` en `/`, `/clientes/x` y `/api/health`; la app sin errores de CSP en el iPhone, también al entrar con la llave; y que una búsqueda con un nombre inventado no aparezca en Workers Logs. Además, Alex activa Dependabot alerts en GitHub.
>
> Validación de la revisión: dos hallazgos más, corregidos. N1 (medio): una rama podía agregar `apps/api/wrangler.json`, que Wrangler lee antes que `wrangler.jsonc`, y publicar en otra base desde Deploy staging (branch); ahora todo comando lleva `--config wrangler.jsonc`, el flujo se detiene si la rama trae otra configuración de Wrangler y el código de la rama corre en un trabajo sin el token (`apps/api/scripts/wrangler-config.test.mts`). N2 (bajo): las páginas no enviaban HSTS. En staging falta confirmar: una rama de prueba con un `apps/api/wrangler.json` idéntico se detiene antes de `npm ci`; una que solo cambia un texto de la web se publica y `/api/health` responde; y `curl -I` muestra `strict-transport-security` en `/`, `/clientes/x` y `/api/health`.

**Aceptación:** un envío real llega a la hoja y a la app.

## Pendientes fuera de las casillas

Lo que quedó abierto en las tareas ya cerradas. Cada punto dice dónde está el detalle.

- **Aceptación de la tarea 8 en staging:** medir lista y detalle con los 1,000 leads inventados y red 4G. Cargarlos en staging requiere aprobación (nota de la tarea 8).
- **Aceptación de la tarea 9 en staging:** en la copia de Tally, borrar y rehacer la pregunta del teléfono; el lead llega con aviso y, al asignarla en Campos, aparece su teléfono (nota de la tarea 9).
- **Pantallas grandes en equipos reales:** solo se revisaron con capturas emuladas (`npm run shots`). Falta un iPad real, girado y en pantalla dividida, y la MacBook Air. También el gesto de volver de iOS con la app instalada (`docs/diseno.md`, Pantallas grandes).
- **Firma del webhook:** con envíos reales, decidir si sobra el respaldo que verifica el JSON re-serializado (`docs/decisiones.md`).
- **Producción:** el Worker y su migración siguen sin publicarse; los datos reales de la hoja se cargan después de la tarea 10 y con aprobación (`docs/decisiones.md`).
- **Preguntas abiertas de diseño:** teléfono en la cabecera del detalle y orden de las listas Nuevo y Cotización enviada (`docs/diseno.md`, Preguntas abiertas).
