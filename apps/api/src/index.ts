import { Hono } from 'hono';
import type { HealthResponse } from '@oht/shared';

const app = new Hono<{ Bindings: Env }>().basePath('/api');

// Pública por decisión (docs/decisiones.md): no revela versión ni datos internos.
app.get('/health', (c) => c.json<HealthResponse>({ status: 'ok' }));

// Una ruta /api/* desconocida responde JSON, nunca la página de Angular.
app.notFound((c) => c.json({ error: 'not_found' }, 404));

export default app;
