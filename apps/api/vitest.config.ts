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
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: migrations,
          // Secreto exclusivo de las pruebas; nunca el de staging ni el de producción.
          TALLY_SIGNING_SECRET: 'secreto-solo-para-pruebas',
        },
        // El webhook y el cron encolan en una cola sin consumidor: ningún mensaje se procesa por
        // su cuenta a media prueba. Las pruebas corren el consumidor a mano (createMessageBatch).
        queueProducers: { SUBMISSIONS_QUEUE: { queueName: 'oh-happy-trip-submissions-pruebas' } },
      },
    }),
  ],
  test: {
    // scripts/*.test.mts corre con node --test (npm run test:config), fuera del Worker.
    include: ['test/**/*.test.ts'],
    setupFiles: ['./test/apply-migrations.ts'],
  },
});
