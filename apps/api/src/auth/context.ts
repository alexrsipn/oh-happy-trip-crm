import type { UserRole } from '@oht/shared';

/** Quien tiene la sesión abierta. Solo existe después de `requireSession`. */
export interface SessionUser {
  id: string;
  name: string;
  role: UserRole;
}

export interface AppEnv {
  Bindings: Env;
  Variables: { user: SessionUser; sessionHash: string };
}
