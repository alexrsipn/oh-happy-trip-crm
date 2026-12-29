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
- [ ] Antes de la tarea 7, exportar a CSV las pestañas `Tally(ReadOnly)` y `Seguimiento` a la carpeta `private/`.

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

- [ ] Llaves de acceso (passkeys) con una biblioteca mantenida; no escribir la criptografía a mano.
- [ ] Alta solo con invitación de un uso, generada desde la terminal. No hay registro público.
- [ ] Códigos de recuperación de un uso.
- [ ] Sesión en cookie `HttpOnly`, `Secure` y `SameSite=Lax`; en la base solo su hash. Cierre de sesión real.
- [ ] Verificar `Origin` en cada escritura y limitar los intentos de acceso.

**Aceptación:** una prueba recorre todas las rutas `/api/*` sin sesión y todas responden 401, salvo las permitidas. Andy entra como `owner` y Alex como `admin`.

> Las llaves quedan ligadas al dominio. Al pasar a ohhappytrip.com habrá que registrarlas de nuevo con otra invitación.

### 7. Importación de la hoja

- [ ] Script local que lee los dos CSV y los une por `Submission ID` e `ID interno`.
- [ ] Convertir estados según `docs/modelo-de-datos.md`; conservar notas y prioridad manual.
- [ ] Modo de prueba que muestra totales por estado sin escribir.
- [ ] Repetible: al volver a correrlo actualiza estado, notas y prioridad, sin duplicar. Se usará otra vez el día del cambio definitivo.

**Aceptación:** los totales por estado coinciden con la hoja y una segunda ejecución no crea leads.

### 8. Lista y detalle

- [ ] Lista pensada para el iPhone: nombre, destino, fechas, personas, estado con color y antigüedad. Paginada, con filtro por estado.
- [ ] Detalle con datos clave, "Otras respuestas" e historial.
- [ ] Refrescar al volver a la app y con un gesto o botón.
- [ ] Contraste suficiente; el estado se lee también sin color.

**Aceptación:** en staging con 1,000 leads inventados, la lista y el detalle responden en menos de 1 segundo con red 4G.

### 9. Pantalla "Campos" (solo admin)

- [ ] Lista de preguntas vistas, con su texto, última vez recibida y campo asignado.
- [ ] Asignar un campo y volver a procesar los envíos guardados, por lotes.
- [ ] Reprocesar no debe pisar estado, notas ni datos corregidos a mano.
- [ ] Avisos abiertos visibles para Alex.

**Aceptación:** se borra y rehace la pregunta del teléfono en la copia; el lead entra con aviso y, al asignar la pregunta nueva, aparece su teléfono.

### 10. Revisión de seguridad y salida

- [ ] Sesión nueva, sin el contexto de quien escribió el código. Revisar acceso, webhook, inyección, encabezados, dependencias, secretos y logs.
- [ ] Corregir lo grave antes de cargar datos reales.
- [ ] Aviso de privacidad agregado al formulario de Tally.
- [ ] Restaurar la base de staging a un punto anterior, para comprobar que se puede.
- [ ] Conectar el formulario real como webhook adicional. La integración con Google Sheets se queda activa.

**Aceptación:** un envío real llega a la hoja y a la app.
