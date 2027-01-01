import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  type ApplicationConfig,
  isDevMode,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { routes } from './app.routes';
import { workModeInterceptor } from './mode/work-mode.service';
import { connectionInterceptor } from './pwa/connection.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(withInterceptors([connectionInterceptor, workModeInterceptor])),
    // Solo guarda los archivos de la app (ngsw-config.json): /api/ nunca, son datos personales.
    // public/sw.js carga el de Angular y agrega el número del ícono de los avisos (fase 2, tarea 3).
    // Con `ng serve` y el demo no se registra.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- Angular documenta este objeto literal; SwRegistrationOptions solo declara las opciones.
    provideServiceWorker('sw.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
