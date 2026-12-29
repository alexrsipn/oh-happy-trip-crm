import { HttpErrorResponse } from '@angular/common/http';
import { AuthError, authErrorMessage } from './auth-errors';
import { toAuthError } from './auth.service';

const httpError = (status: number, error: unknown) =>
  new HttpErrorResponse({ status, error, url: '/api/auth/login/verify' });

describe('toAuthError', () => {
  it('usa el código de la API cuando lo conoce', () => {
    expect(toAuthError(httpError(400, { error: 'invalid_code' })).code).toBe('invalid_code');
    expect(toAuthError(httpError(429, { error: 'too_many_attempts' })).code).toBe(
      'too_many_attempts',
    );
  });

  it('un código desconocido o sin cuerpo es un error genérico', () => {
    expect(toAuthError(httpError(500, { error: 'otra_cosa' })).code).toBe('invalid_request');
    expect(toAuthError(httpError(502, null)).code).toBe('invalid_request');
  });

  it('sin conexión', () => {
    expect(toAuthError(httpError(0, null)).code).toBe('network');
  });

  it('cancelar Face ID no es una falla de la llave', () => {
    const cancelled = new Error('cancelado');
    cancelled.name = 'NotAllowedError';
    expect(toAuthError(cancelled).code).toBe('cancelled');
  });

  it('cada error tiene su mensaje en español', () => {
    for (const code of ['invalid_code', 'cancelled', 'unsupported', 'network'] as const) {
      expect(authErrorMessage(new AuthError(code))).toMatch(/[a-záéíóúñ]/);
    }
    expect(authErrorMessage(new Error('x'))).toBe('Algo salió mal. Vuelve a intentar.');
  });
});
