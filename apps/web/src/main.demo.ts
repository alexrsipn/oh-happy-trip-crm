// Arranque del modo demo (`npm run demo`): la misma app, con /api/* respondido en el navegador
// por datos inventados. Solo local: la compilación que se publica arranca con main.ts.
import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { appConfig } from './app/app.config';
import { provideDemo } from './app/demo/demo';

// Los teléfonos son inventados, pero podrían ser de alguien: el demo no abre WhatsApp.
document.addEventListener(
  'click',
  (event) => {
    const link = event.target instanceof Element ? event.target.closest('a') : null;
    if (link?.hostname === 'wa.me') event.preventDefault();
  },
  { capture: true },
);

bootstrapApplication(App, { providers: [...appConfig.providers, ...provideDemo()] }).catch(
  (err: unknown) => {
    console.error(err);
  },
);
