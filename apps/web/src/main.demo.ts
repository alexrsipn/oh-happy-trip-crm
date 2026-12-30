// Arranque del modo demo (`npm run demo`): la misma app, con /api/* respondido en el navegador
// por datos inventados. Solo local: la compilación que se publica arranca con main.ts.
import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { appConfig } from './app/app.config';
import { provideDemo } from './app/demo/demo';

bootstrapApplication(App, { providers: [...appConfig.providers, ...provideDemo()] }).catch(
  (err: unknown) => {
    console.error(err);
  },
);
