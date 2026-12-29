import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { AuthService } from './auth.service';

/** Sin sesión, a la pantalla de entrada. La API lo exige de todos modos; esto solo orienta. */
export const authGuard: CanActivateFn = async () => {
  // inject() antes de cualquier await: después ya no hay contexto de inyección.
  const auth = inject(AuthService);
  const router = inject(Router);
  const user = auth.user() ?? (await auth.refresh());
  return user ? true : router.createUrlTree(['/entrar']);
};
