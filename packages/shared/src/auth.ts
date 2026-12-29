// Contrato de /api/auth/* entre la API y la web.

export type UserRole = 'owner' | 'admin';

/** `GET /api/auth/me`. */
export interface CurrentUser {
  name: string;
  role: UserRole;
}

/** Respuesta de `POST /api/auth/{login,invite,recovery}/options`. */
export interface AuthOptionsResponse<Options> {
  challengeId: string;
  options: Options;
}

/** Respuesta de `POST /api/auth/{login,invite,recovery}/verify`. */
export interface AuthVerifyResponse {
  user: CurrentUser;
  /** Solo cuando se acaban de crear; se muestran una vez y no se pueden volver a consultar. */
  recoveryCodes?: string[];
}

/** Errores de acceso. Siempre genéricos: no dicen si un código existe o ya se usó. */
export type AuthErrorCode =
  | 'unauthorized'
  | 'forbidden_origin'
  | 'too_many_attempts'
  | 'invalid_request'
  | 'invalid_code'
  | 'invalid_challenge'
  | 'verification_failed';
