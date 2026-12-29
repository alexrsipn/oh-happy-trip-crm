import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

const migrations = await readD1Migrations(
  decodeURIComponent(new URL('../../migrations', import.meta.url).pathname),
);

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc' },
      // Base propia de las pruebas, en memoria; no es la de `wrangler dev` ni una remota.
      miniflare: { bindings: { TEST_MIGRATIONS: migrations } },
    }),
  ],
  test: {
    setupFiles: ['./test/apply-migrations.ts'],
  },
});
