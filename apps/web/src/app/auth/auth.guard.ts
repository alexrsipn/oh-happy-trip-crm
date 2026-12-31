import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { isNetworkError } from '../pwa/connection.service';
import { AuthService } from './auth.service';

/**
 * Sin sesión, a la pantalla de entrada. La API lo exige de todos modos; esto solo orienta.
 * Sin red no se sabe si hay sesión: a «Sin conexión», que sigue a donde iba al volver la red.
 */
export const authGuard: CanActivateFn = async (_route, state) => {
  // inject() antes de cualquier await: después ya no hay contexto de inyección.
  const auth = inject(AuthService);
  const router = inject(Router);
  try {
    const user = auth.user() ?? (await auth.refresh());
    return user ? true : router.createUrlTree(['/entrar']);
  } catch (error) {
    if (!isNetworkError(error)) throw error;
    return router.createUrlTree(['/sin-conexion'], { queryParams: { volver: state.url } });
  }
};
