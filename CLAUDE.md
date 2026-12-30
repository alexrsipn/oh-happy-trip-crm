# Oh Happy Trip

App para que Andy gestione los leads de su agencia de viajes desde el iPhone. Alex la construye y administra.
Estamos en la **fase 1**. El alcance y las tareas están en `docs/fase-1.md`; el modelo de datos, en `docs/modelo-de-datos.md`.

## Stack

- TypeScript estricto, npm workspaces.
- `apps/api`: Cloudflare Worker con Hono. Base D1 (SQLite) con Drizzle.
- `apps/web`: Angular, componentes standalone y signals. Será una PWA en la fase 2.
- `packages/shared`: tipos y validaciones que usan ambos.
- Un solo Worker sirve la API en `/api/*` y la web como archivos estáticos: mismo origen, sin CORS.

Antes de instalar o configurar algo, consulta la documentación vigente de Cloudflare, Angular, Hono y Drizzle. No confíes en versiones recordadas.

## Reglas que no se rompen

1. **Nunca se pierde un lead.** Primero se guarda el envío original en `submissions`; después se interpreta. Si la interpretación falla, el envío queda guardado con su error y se responde 200. Si no se pudo guardar, se responde 500 para que Tally reintente.
2. **Una pregunta nueva, renombrada o borrada en Tally no requiere código.** No busques preguntas por su texto. Usa `form_questions`.
3. **Todo `/api/*` exige sesión**, salvo el webhook de Tally, el inicio de sesión y `GET /api/health`, que solo responde `{"status":"ok"}`. Se niega por omisión.
4. **La app nunca guarda contraseñas de clientes**, ni de Disney ni de otros sitios. No agregues un campo para eso.
5. **Sin datos reales en el repositorio, las pruebas ni los logs.** Los CSV van en `private/`, que está en `.gitignore`. En logs usa ids, no nombres ni teléfonos.
6. **Cada cambio de estado deja un registro en `lead_events`**, en la misma operación `batch()`.

## Diseño

- `docs/diseno.md` manda en **comportamiento y fases**: qué hace cada pantalla, cómo se mueve y qué entra en cada fase. Lee la sección de la pantalla antes de construirla.
- `DESIGN.md` (raíz, formato de impeccable) manda en **valores visuales**: colores, tipografía, espaciado, radios, sombras, duraciones y aspecto de los componentes. Que un componente esté ahí no autoriza construirlo: su fase la decide `docs/diseno.md`.
- Si `docs/diseno.md` y `DESIGN.md` se contradicen, pregunta antes de seguir. No elijas uno.
- `docs/prototipo.html` muestra el comportamiento. Copia lo que hace, no su código. Si no coincide con `docs/diseno.md` o `DESIGN.md`, mandan ellos.
- No construyas ni muestres lo que `diseno.md` asigna a otra fase. Si una tarea pide algo distinto, pregunta.
- Con impeccable, `PRODUCT.md` guarda el producto (usuarios, propósito, restricciones). Lo visual va en `DESIGN.md` (valores) o en `docs/diseno.md` (comportamiento y fases), nunca en `PRODUCT.md`.
- Impeccable puede proponer cambios a `docs/diseno.md` y a `DESIGN.md`, pero no los aplica sin aprobación. `DESIGN.md` no se regenera a partir del código: si el código no coincide, se corrige el código.

## Convenciones

- Interfaz y textos en español de México; código, tablas y commits en inglés.
- Instantes en ISO 8601 UTC. Fechas de viaje como `YYYY-MM-DD`, sin pasar por `Date`, porque se recorren un día. Zona del negocio: `America/Mexico_City`.
- Dinero en centavos enteros y porcentajes en puntos base.
- Edición simultánea: `UPDATE ... WHERE id = ? AND version = ?`. Si no cambia ninguna fila, responde 409.
- Migraciones solo hacia adelante. No edites una ya aplicada.
- No registres en logs ni devuelvas al cliente un error de Drizzle tal cual: su mensaje incluye los parámetros de la consulta. Usa `error.cause` (el mensaje de D1) o un código propio, con ids.

## Límites del plan gratuito

- 10 ms de CPU por solicitud: nada de hash de contraseñas ni procesar listas grandes en una petición.
- D1 no tiene transacciones interactivas. Usa `db.batch()`, que aplica todo o nada.

## Forma de trabajo

- Una tarea de `docs/fase-1.md` por rama. Presenta un plan breve antes de escribir código.
- Una tarea termina cuando pasan lint, tipos, pruebas y su criterio de aceptación. Marca la casilla y anota cualquier decisión nueva en `docs/decisiones.md`.
- Pide aprobación antes de desplegar a producción, aplicar migraciones remotas, borrar datos o agregar un servicio de pago.
- Solo GitHub Actions publica. Al llegar a `main`, CI aplica las migraciones de staging y publica staging; producción solo con el flujo manual "Deploy production". Todo `wrangler deploy` o comando `--remote` lleva `--env`.
- Para revisar una rama en staging, el flujo manual "Deploy staging (branch)". No aplica migraciones, se detiene si la rama trae alguna y no habilita producción.
- `npm run demo` es solo local: la web con datos inventados y sin sesión. Nada fuera de `src/main.demo.ts` y `src/app/demo/` lo importa.
- No adelantes funciones de otras fases. Si algo hace falta, anótalo y pregunta.
