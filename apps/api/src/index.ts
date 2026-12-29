import { Hono } from 'hono';
import type { HealthResponse } from '@oht/shared';
import { tallyWebhook } from './webhooks/tally';

const app = new Hono<{ Bindings: Env }>().basePath('/api');

// Pública por decisión (docs/decisiones.md): no revela versión ni datos internos.
app.get('/health', (c) => c.json<HealthResponse>({ status: 'ok' }));

// Público por la regla 3: lo protege la firma de Tally.
app.route('/webhooks/tally', tallyWebhook);

// Una ruta /api/* desconocida responde JSON, nunca la página de Angular.
app.notFound((c) => c.json({ error: 'not_found' }, 404));

export default app;
