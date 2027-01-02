// /api/templates: las plantillas de WhatsApp (fase 2, tarea 5). Exige sesión; las editan los dos
// roles. En modo hoja se leen pero no se editan (requireAppMode).

import {
  isTemplateId,
  TEMPLATE_MAX_BODY,
  TEMPLATE_MAX_NAME,
  unknownVariables,
  type MessageTemplate,
  type TemplateConflictResponse,
  type TemplateErrorCode,
  type TemplatesResponse,
  type TemplateUpdateRequest,
  type TemplateUpdateResponse,
} from '@oht/shared';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../auth/context';
import { logEvent } from '../log';

export const templateRoutes = new Hono<AppEnv>();

templateRoutes.use('*', async (c, next) => {
  await next();
  c.header('cache-control', 'private, no-store');
});

function fail(c: Context, error: TemplateErrorCode, status: 400 | 404) {
  return c.json({ error }, status);
}

const SELECT = 'SELECT id, name, body, version FROM message_templates';

templateRoutes.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(`${SELECT} ORDER BY sort`).all<MessageTemplate>();
  return c.json<TemplatesResponse>({ templates: results });
});

function parseUpdate(value: unknown): TemplateUpdateRequest | null {
  if (typeof value !== 'object' || value === null) return null;
  const { version, name, body } = value as Record<string, unknown>;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return null;
  if (typeof name !== 'string' || typeof body !== 'string') return null;
  const clean = {
    version,
    name: name.replace(/\s+/g, ' ').trim(),
    body: body.replace(/\r\n?/g, '\n').trim(),
  };
  if (!clean.name || clean.name.length > TEMPLATE_MAX_NAME) return null;
  if (!clean.body || clean.body.length > TEMPLATE_MAX_BODY) return null;
  return clean;
}

templateRoutes.put('/:id', async (c) => {
  const id = c.req.param('id');
  if (!isTemplateId(id)) return fail(c, 'not_found', 404);
  const change = parseUpdate(await c.req.json().catch(() => null));
  if (!change) return fail(c, 'invalid_request', 400);
  if (unknownVariables(change.body).length > 0) return fail(c, 'unknown_variable', 400);

  const userId = c.get('user').id;
  const { meta } = await c.env.DB.prepare(
    `UPDATE message_templates
        SET name = ?, body = ?, version = version + 1, updated_at = ?, updated_by = ?
      WHERE id = ? AND version = ?`,
  )
    .bind(change.name, change.body, new Date().toISOString(), userId, id, change.version)
    .run();
  if (meta.changes > 0) logEvent('template_updated', { templateId: id, userId });

  const template = await c.env.DB.prepare(`${SELECT} WHERE id = ?`)
    .bind(id)
    .first<MessageTemplate>();
  if (!template) return fail(c, 'not_found', 404);
  // Si ya dice lo mismo, es un reintento cuya primera respuesta se perdió, no un conflicto.
  const saved =
    meta.changes > 0 || (template.name === change.name && template.body === change.body);
  return saved
    ? c.json<TemplateUpdateResponse>({ template })
    : c.json<TemplateConflictResponse>({ error: 'conflict', template }, 409);
});
