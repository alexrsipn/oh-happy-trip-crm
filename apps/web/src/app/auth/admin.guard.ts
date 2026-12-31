import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { isNetworkError } from '../pwa/connection.service';
import { AuthService } from './auth.service';

/** «Campos» es solo para admin; cualquier otra persona vuelve a Hoy. La API lo exige también. */
export const adminGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  try {
    const user = auth.user() ?? (await auth.refresh());
    return user?.role === 'admin' ? true : router.createUrlTree(['/']);
  } catch (error) {
    if (!isNetworkError(error)) throw error;
    return router.createUrlTree(['/sin-conexion'], { queryParams: { volver: state.url } });
  }
};
