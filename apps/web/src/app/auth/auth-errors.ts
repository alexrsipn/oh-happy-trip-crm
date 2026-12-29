import type { AuthErrorCode } from '@oht/shared';

/** Mensajes para Andy. Nunca dicen si un código existe o ya se usó. */
const MESSAGES: Record<AuthErrorCode, string> = {
  unauthorized: 'Tu sesión terminó. Entra de nuevo.',
  forbidden_origin: 'No se pudo completar desde esta página. Abre la app de nuevo.',
  too_many_attempts: 'Demasiados intentos. Espera un minuto y vuelve a intentar.',
  invalid_request: 'Algo salió mal. Vuelve a intentar.',
  invalid_code: 'El código no es válido o ya se usó. Revisa que esté completo.',
  invalid_challenge: 'Pasó demasiado tiempo. Vuelve a intentar.',
  verification_failed: 'No se pudo comprobar tu llave de acceso. Vuelve a intentar.',
};

export class AuthError extends Error {
  constructor(readonly code: AuthErrorCode | 'cancelled' | 'unsupported' | 'network') {
    super(code);
    this.name = 'AuthError';
  }
}

export function authErrorMessage(error: unknown): string {
  if (!(error instanceof AuthError)) return MESSAGES.invalid_request;
  switch (error.code) {
    case 'cancelled':
      return 'Se canceló antes de terminar. Vuelve a intentar cuando quieras.';
    case 'unsupported':
      return 'Este navegador no admite llaves de acceso. Abre la app en Safari o Chrome actualizados.';
    case 'network':
      return 'No hay conexión. Revisa tu internet y vuelve a intentar.';
    default:
      return MESSAGES[error.code];
  }
}
