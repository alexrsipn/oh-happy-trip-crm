import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { AuthService } from './auth.service';

/** «Campos» es solo para admin; cualquier otra persona vuelve a Hoy. La API lo exige también. */
export const adminGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const user = auth.user() ?? (await auth.refresh());
  return user?.role === 'admin' ? true : router.createUrlTree(['/']);
};
