// Cómo llaman los scripts a Wrangler. Siempre con --config: sin él, Wrangler busca `wrangler.json`
// antes que `wrangler.jsonc`, también en las carpetas de arriba, y obedece la redirección
// `.wrangler/deploy/config.json`. Un archivo así cambiaría la base en la que escribe el script
// (hallazgo N1 de la tarea 10). `test/` no lo usa: vitest.config.ts ya fija `configPath`.

/** `npx` con estos argumentos y después el comando, desde `apps/api`. */
export const WRANGLER = ['wrangler', '--config', 'wrangler.jsonc'] as const;
