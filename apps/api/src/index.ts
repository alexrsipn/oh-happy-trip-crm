import { Hono } from 'hono';
import { TrieRouter } from 'hono/router/trie-router';
import { secureHeaders } from 'hono/secure-headers';
import type { HealthResponse } from '@oht/shared';
import { deleteExpiredAuthRows } from './auth/cleanup';
import type { AppEnv } from './auth/context';
import { requireSameOrigin } from './auth/origin';
import { adminRoutes } from './admin/routes';
import { authRoutes } from './auth/routes';
import { requireSession } from './auth/session';
import { d1Message, logEvent } from './log';
import { consumeSubmissions, enqueuePendingSubmissions } from './leads/queue';
import { retryNotices } from './push/send';
import { pushRoutes } from './push/routes';
import { leadRoutes } from './leads/routes';
import { requireAppMode } from './mode/work-mode';
import { workModeRoutes } from './mode/routes';
import { templateRoutes } from './templates/routes';
import { tallyWebhook } from './webhooks/tally';

// Una línea por isolate nuevo, al arrancar (fase 2, tarea 3a). El primer console.log de cada
// isolate cuesta unos 2 ms de CPU (medido en local); así lo paga el arranque y no el webhook ni
// el cron, que casi siempre llegan a un isolate nuevo. De paso cuenta los arranques. Sin datos.
logEvent('isolate_start');

// TrieRouter desde el arranque (fase 2, tarea 3a). El router por omisión (SmartRouter) prueba
// RegExpRouter en la primera solicitud de cada isolate, falla con estas rutas y cae en TrieRouter:
// armar los dos costaba ~1 ms de CPU en cada envío de Tally. Con TrieRouter las rutas se insertan
// al arrancar (que, según lo medido, no cuenta en el CPU de la solicitud) y coinciden igual.
export const app = new Hono<AppEnv>({ router: new TrieRouter() }).basePath('/api');

// Encabezados de seguridad en toda respuesta de la API, también en 401, 404 y 500. Las páginas
// los reciben de apps/web/public/_headers, que Cloudflare no aplica a lo que responde el Worker.
// La API solo responde JSON: nada se carga ni se enmarca desde ella.
app.use(
  '*',
  secureHeaders({
    contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    xFrameOptions: 'DENY',
  }),
);

// Antes de cualquier ruta: escrituras solo desde la app y, salvo la lista pública, con sesión.
// Una ruta /api/* desconocida también responde 401 sin sesión (regla 3: se niega por omisión).
app.use('*', requireSameOrigin);
app.use('*', requireSession);
// En modo hoja, toda escritura fuera de SHEET_MODE_WRITES responde 409 sin llegar a su ruta.
app.use('*', requireAppMode);

// Pública por decisión (docs/decisiones.md): no revela versión ni datos internos.
app.get('/health', (c) => c.json<HealthResponse>({ status: 'ok' }));

// Público por la regla 3: lo protege la firma de Tally.
app.route('/webhooks/tally', tallyWebhook);

app.route('/auth', authRoutes);

app.route('/leads', leadRoutes);

app.route('/work-mode', workModeRoutes);

// Plantillas de WhatsApp.
app.route('/templates', templateRoutes);

// Avisos de cliente nuevo: llave pública y suscripción del dispositivo.
app.route('/push', pushRoutes);

// Solo admin: pantalla «Campos».
app.route('/admin', adminRoutes);

// Una ruta /api/* desconocida responde JSON, nunca la página de Angular.
app.notFound((c) => c.json({ error: 'not_found' }, 404));

// Un error no previsto responde JSON genérico. El log lleva solo el nombre y el mensaje de D1,
// nunca el error de Drizzle tal cual (CLAUDE.md).
app.onError((error, c) => {
  logEvent('unhandled_error', { method: c.req.method, path: c.req.path, error: d1Message(error) });
  return c.json({ error: 'internal_error' }, 500);
});

export default {
  fetch: app.fetch,
  // Cron (wrangler.jsonc): vuelve a encolar envíos sin lead, reintenta avisos de cliente nuevo y
  // limpia retos y sesiones vencidos.
  scheduled(controller, env, ctx) {
    const now = new Date(controller.scheduledTime);
    ctx.waitUntil(
      Promise.allSettled([
        enqueuePendingSubmissions(env.DB, env.SUBMISSIONS_QUEUE, now),
        retryNotices(env, now),
        deleteExpiredAuthRows(env.DB),
      ]).then(() => undefined),
    );
  },
  // Cola de envíos (wrangler.jsonc): interpreta cada envío que encolan el webhook o el cron y,
  // en un mensaje aparte, manda los avisos del lead que crea.
  async queue(batch, env) {
    await consumeSubmissions(batch, env);
  },
} satisfies ExportedHandler<Env>;
