# Oh Happy Trip

App de gestión de leads para la agencia de viajes de Andy.

## Empezar

1. Descomprime la carpeta, entra en ella y crea el repositorio:

   ```bash
   cd oh-happy-trip
   git init -b main
   git add .
   git commit -m "Project brief and phase 1 schema"
   ```

2. Conéctalo a tu repositorio privado de GitHub y sube `main`.
3. Abre Claude Code en la carpeta con `claude`. Después, `/model opus` y `/effort high`.
4. Entra en modo plan (Shift+Tab hasta que lo indique) y pega:

   > Lee CLAUDE.md, docs/fase-1.md y docs/modelo-de-datos.md. Haz solo la tarea 1. Consulta la documentación vigente de cada herramienta, preséntame el plan con las versiones que propones y espera mi aprobación antes de escribir código.

5. Para cada tarea siguiente, empieza una sesión limpia con `/clear` y pega:

   > Continúa con la tarea N de docs/fase-1.md. Revisa docs/decisiones.md, presenta el plan y espera mi aprobación.

## Contenido

| Archivo | Para qué sirve |
| --- | --- |
| `CLAUDE.md` | Reglas que Claude Code lee en cada sesión |
| `docs/fase-1.md` | Pasos manuales y diez tareas con criterio de aceptación |
| `docs/modelo-de-datos.md` | Tablas, uso de JSON e importación de la hoja |
| `docs/decisiones.md` | Lo ya decidido y por qué |
| `docs/borrador-fases-3-y-4.sql` | Guía futura, no se aplica todavía |
| `migrations/0001_fase1.sql` | Esquema de la fase 1 con estados y destinos |
| `fixtures/tally-ejemplo.json` | Envío inventado para las primeras pruebas |

## Comandos

Requiere Node 26 (`.nvmrc`). Instala con `npm ci` y copia `apps/api/.dev.vars.example` como `apps/api/.dev.vars`.

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | API en :8787 y web en http://localhost:4200, con `/api` por proxy hacia la API |
| `npm run demo` | Solo la web en http://localhost:4200 con 1,000 leads inventados, sin sesión, sin API y sin base. Ver «Modo demo» |
| `npm run preview` | Compila la web y sirve web y API desde el Worker en http://localhost:8787, como en producción |
| `npm run check` | Formato, lint, tipos y pruebas |
| `npm run format` | Da formato a código y configuración (no toca los `.md`) |
| `npm run types -w @oht/api` | Regenera `worker-configuration.d.ts` después de cambiar `wrangler.jsonc` |
| `npm run db:migrate:local -w @oht/api` | Aplica las migraciones pendientes a la base local (`npm run dev` lo hace solo) |
| `npm run db:reset:local -w @oht/api` | Borra la base local de desarrollo y la vuelve a crear desde las migraciones |
| `npm run fake-leads -w @oht/api -- --count 1000 --out <archivo.sql>` | Escribe leads inventados (ids `fake_`) en un archivo SQL; no toca ninguna base |

### Modo demo

`npm run demo` arranca la web con `src/main.demo.ts`, que responde todo `/api/*` en el navegador con los mismos leads inventados que `fake-leads` (`packages/shared/src/fake-leads.ts`). Entra como «Andy Demo», sin passkey. Sirve para revisar el diseño y tomar capturas sin la base local, que tiene datos reales. El título de cada pantalla empieza con «Demo · ».

No llega a staging ni a producción: esas compilaciones arrancan con `src/main.ts`, ESLint impide importar el demo desde la app, y `npm run test:no-demo -w @oht/web` (después de `npm run build`) revisa la compilación que se publica; corre en CI y antes de cada publicación en staging.

| Carpeta | Contenido |
| --- | --- |
| `apps/api` | Worker con Hono: API en `/api/*` y la web como archivos estáticos |
| `apps/web` | Angular |
| `packages/shared` | Tipos y validaciones comunes |

## Publicación

| Ambiente | Cuándo se publica | Dirección | Base D1 |
| --- | --- | --- | --- |
| staging | Solo, con cada push a `main`, después de aplicar sus migraciones. También a mano con una rama: Actions → Deploy staging (branch) → Run workflow, sin migraciones | `oh-happy-trip-staging.<subdominio>.workers.dev` | `oh-happy-trip-staging` |
| production | A mano: Actions → Deploy production → Run workflow sobre `main`, escribiendo `production` | `https://app.ohhappytrip.com` (sin `workers.dev`) | `oh-happy-trip-production` |

- Cada pull request corre el flujo CI: formato, secretos, lint, tipos, pruebas, compilación, que la compilación cumpla su CSP (`npm run test:csp -w @oht/web`) y un armado del Worker sin publicar. Los flujos de publicación repiten las pruebas de la compilación que suben.
- Los encabezados de seguridad de las páginas (CSP, `X-Frame-Options`, `Referrer-Policy`, HSTS) están en `apps/web/public/_headers`; los de `/api/*`, en `apps/api/src/index.ts`, porque Cloudflare no aplica `_headers` a lo que responde el Worker.
- Producción solo acepta un commit de `main` que ya se publicó con éxito en staging con Deploy staging; una rama publicada a mano no cuenta.
- Producción usa el dominio propio `app.ohhappytrip.com` (`routes` con `custom_domain` y `workers_dev: false`, solo en `env.production`). Al publicar, Cloudflare crea el registro DNS y el certificado; no crees un registro `app` a mano. Antes del primer Deploy production: la zona `ohhappytrip.com` activa en Cloudflare, el permiso **Zone → Workers Routes → Edit** para esa zona en el token de GitHub y el secreto `TALLY_SIGNING_SECRET` de producción cargado (ver Webhook de Tally).
- Deploy production revisa, antes de migrar, que los servidores de nombres de `ohhappytrip.com` sean de Cloudflare y que el Worker de producción tenga `TALLY_SIGNING_SECRET`, `VAPID_PRIVATE_JWK` y `VAPID_SUBJECT`; si falta algo, se detiene sin tocar la base. Deploy staging hace la misma revisión de secretos en staging. La lista de cada flujo debe coincidir con `secrets.required` de `wrangler.jsonc` (lo comprueba `wrangler-config.test.mts`). Después de publicar prueba `https://app.ohhappytrip.com/api/health`, con reintentos mientras se emite el certificado.
- Deploy staging (branch) no aplica migraciones: la rama debe traer las mismas de `main` y staging no debe tener pendientes. Una rama atrasada primero trae `main`. Staging corre la rama hasta el próximo push a `main`.
- Deploy staging (branch) se corre desde `main` (Use workflow from: main) y se detiene, antes de instalar nada, si la rama difiere de `main` en `apps/api/wrangler.jsonc`, `migrations/`, algún `package.json`, el lockfile, `.nvmrc`, `.npmrc` o `.github/`, o si trae otra configuración de Wrangler (`wrangler.json`, `wrangler.toml`, `.wrangler/`): esos cambios llegan por `main`, porque el token de Cloudflare también sirve para producción.
- Deploy staging (branch) tiene dos trabajos. `build` corre el código de la rama (pruebas, compilación y armado del Worker) sin el token. `deploy`, en otra máquina, hace checkout de `main`, instala con su lockfile y sube con `--no-bundle` lo que `build` dejó compilado. `apps/api/scripts/wrangler-config.test.mts` vigila esa separación.
- Los secretos `CLOUDFLARE_API_TOKEN` y `CLOUDFLARE_ACCOUNT_ID` viven en GitHub; no se guardan en el repositorio.
- No publiques desde tu máquina. Si alguna vez hace falta, usa siempre `--env staging` o `--env production`.
- Todo comando de Wrangler lleva `--config wrangler.jsonc` (los scripts lo toman de `apps/api/scripts/wrangler-cli.ts`). Sin él, un `wrangler.json` en esa carpeta o en una de arriba, o la redirección `.wrangler/deploy/config.json`, decidiría a qué Worker y a qué base va el comando.

## Webhook de Tally

`POST /api/webhooks/tally` guarda cada envío en `submissions`, sin sesión: lo protege la firma `Tally-Signature`.

- El secreto de cada ambiente se carga a mano, sin que pase por el repositorio: `npx wrangler secret put TALLY_SIGNING_SECRET --env staging --config wrangler.jsonc` (o `--env production`), desde `apps/api`. Debe ser el mismo valor que el "Signing secret" del webhook en Tally. El de producción va antes del primer Deploy production: si el Worker aún no existe, Wrangler ofrece crearlo.
- Prueba local con `npm run dev` corriendo, desde `apps/api`:

  ```bash
  secret=$(sed -n 's/^TALLY_SIGNING_SECRET=//p' .dev.vars)
  body=$(node -e 'process.stdout.write(JSON.stringify(require("../../fixtures/tally-ejemplo.json")))')
  sig=$(printf '%s' "$body" | openssl dgst -sha256 -hmac "$secret" -binary | base64)
  curl -X POST localhost:8787/api/webhooks/tally -H "tally-signature: $sig" --data-binary "$body"
  ```

## Interpretación de envíos

Cada envío guardado se convierte en lead al momento; un cron cada 10 minutos reintenta los que quedaron sin lead. Qué pregunta alimenta cada campo lo dice `form_questions.field`, nunca el texto de la pregunta.

- Asignación inicial de la copia en staging: `apps/api/seeds/staging-form-questions.sql` (se aplica con `npx wrangler d1 execute DB --env staging --config wrangler.jsonc --remote --file seeds/staging-form-questions.sql`, con aprobación).
- Probar el cron en local: `npx wrangler dev --config wrangler.jsonc --test-scheduled` y luego `curl "localhost:8787/cdn-cgi/local/scheduled?cron=*/10+*+*+*+*"`.

## Acceso

No hay registro público: cada persona entra con una invitación de un uso que Alex genera desde la terminal.

```sh
npm run invite -w @oht/api -- --env staging --name "Nombre" --email persona@dominio --role owner --url https://<dirección de staging>
```

- `--env local` escribe en la base local y arma el enlace con `http://localhost:4200`.
- El enlace vence en 72 horas. Al abrirlo, la persona registra la llave de acceso de su teléfono y recibe 8 códigos de recuperación, que se muestran una sola vez.
- Para otro dispositivo de la misma persona, otra invitación con el mismo correo.
- Las llaves quedan ligadas al dominio donde se registraron.
- En local, usar Chrome o Edge: la cookie `Secure` en `http://localhost` no está garantizada en Safari.

### Teléfono perdido o robado

Una sesión dura 30 días y se renueva con el uso, así que un teléfono perdido sigue entrando hasta que se cierre.

1. Si la persona entra con un código de recuperación en otro teléfono, todas sus demás sesiones se cierran solas. La llave del teléfono perdido sigue valiendo, así que hay que borrarla igual (paso 3).
2. Ver sus llaves y elegir cuál borrar por la fecha de creación y de último uso:

   ```sh
   npm run revoke -w @oht/api -- --env production --email persona@dominio --list
   ```

3. Borrar esa llave. Esto también cierra todas sus sesiones; con la llave que le quede vuelve a entrar con Face ID:

   ```sh
   npm run revoke -w @oht/api -- --env production --email persona@dominio --passkey <id>
   ```

- `--all-passkeys --codes` borra todas sus llaves, invitaciones y códigos sin usar. Después solo entra con una invitación nueva (`npm run invite`), que le entrega códigos nuevos.
- `--disable` la deja fuera por completo. Para reactivarla hay que poner `users.disabled_at` en `NULL` a mano, con aprobación.
- En producción pide escribir `production`. La salida solo lleva ids y conteos. Todas las opciones se pueden repetir sin cambiar el resultado.
- Las llaves de iCloud se sincronizan: si se borra una llave, deja de servir en todos los equipos Apple de esa persona.

## Importar la hoja

Une las pestañas `Tally(ReadOnly)` y `Seguimiento` exportadas a CSV en `private/` y crea un lead por fila. Es repetible: en la segunda corrida solo cambian estado, notas y prioridad.

```sh
npm run import:sheet -w @oht/api -- --env local            # modo de prueba: muestra totales, no escribe
npm run import:sheet -w @oht/api -- --env local --apply    # escribe y comprueba los totales por estado
```

- `--tally` y `--seguimiento` cambian las rutas de los CSV. Con `--env local`, `--persist-to <carpeta>` usa otra base local en lugar de la de `npm run dev`.
- Con `--env production` pide escribir `production` antes de seguir. Se usa después de la tarea 10, con aprobación.
- Solo corre en modo hoja. En modo app se niega, también en modo de prueba, y cada sentencia lleva además la condición del modo.
- La salida solo lleva totales: nunca nombres, teléfonos ni correos.
- `npm run db:reset:local -w @oht/api` borra de tu Mac la base local con los datos importados.

## Avisos de cliente nuevo

Cada cliente que llega de Tally avisa a los dispositivos de la dueña (`docs/diseno.md`, Avisos). El consumidor de la cola crea el cliente y encola sus avisos en un mensaje aparte, que los manda en otra invocación; si el aviso falla, el cron lo reintenta hasta 5 veces en un día y, si no sale, abre el aviso `push_failed` en Campos. Lo que se mandó y lo que no queda en `push_deliveries`, 30 días.

- Las llaves VAPID son secretos distintos en cada ambiente y se cargan **antes** de integrar código que los exija. Desde `apps/api`:

  ```sh
  npm run vapid -w @oht/api -- --env staging --subject mailto:<correo>
  npm run vapid -w @oht/api -- --env production --subject mailto:<correo>   # pide escribir production
  npm run vapid -w @oht/api -- --env local --subject mailto:<correo>        # agrega a .dev.vars
  ```

- El script genera la llave, la carga con `wrangler secret bulk` por stdin y no la muestra. Si el ambiente ya tiene llave, se detiene: cambiarla deja sin avisos a cada dispositivo hasta que los vuelva a activar (`--replace` para hacerlo de todos modos).
- La suscripción de un dispositivo está ligada a su sesión: cerrar sesión, `npm run revoke`, recuperar el acceso o que la sesión venza la borra. `revoke` muestra cuántos dispositivos con avisos le quedan a la persona.
- Solo se aceptan los servicios de avisos de Apple, Google, Mozilla y Microsoft (`apps/api/src/push/endpoint.ts`).

## Modo de trabajo

Cada ambiente dice quién manda (`docs/fase-2.md`). En modo `hoja`, la hoja es la oficial y la API rechaza con 409 `sheet_mode` todo lo que edita clientes. En modo `app`, Andy trabaja en la app y la importación queda bloqueada. Los dos reciben clientes de Tally, y Campos funciona igual. La migración 0002 deja todo ambiente en `hoja`.

```sh
npm run mode -w @oht/api -- --env staging              # muestra el modo y desde cuándo; no escribe
npm run mode -w @oht/api -- --env staging --set app    # lo cambia; se puede repetir
```

- Con `--env production` pide escribir `production`. Cambiarlo no requiere publicar.
- Antes de volver a `hoja` en producción, pasa a la hoja los cambios hechos en la app: importar después los pisaría.
- Con `--env local`, `--persist-to <carpeta>` usa otra base local.
