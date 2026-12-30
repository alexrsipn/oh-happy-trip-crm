// Solo admin (Alex). Va después de requireSession: sin sesión ya respondió 401.

import { defineMiddleware } from 'hono/handler';
import type { AppEnv } from './context';
import { logEvent } from '../log';

export const requireAdmin = defineMiddleware<AppEnv>(async (c, next) => {
  const user = c.get('user');
  if (user.role !== 'admin') {
    logEvent('admin_forbidden', { userId: user.id, path: c.req.path });
    return c.json({ error: 'forbidden' }, 403);
  }
  return next();
});
