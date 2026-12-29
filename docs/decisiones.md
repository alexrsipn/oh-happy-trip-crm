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
