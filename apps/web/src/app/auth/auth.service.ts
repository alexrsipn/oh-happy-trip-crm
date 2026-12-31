import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import type {
  AuthErrorCode,
  AuthOptionsResponse,
  AuthVerifyResponse,
  CurrentUser,
} from '@oht/shared';
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { isNetworkError } from '../pwa/connection.service';
import { firstValueFrom } from 'rxjs';
import { AuthError } from './auth-errors';

const KNOWN_ERRORS = new Set<string>([
  'unauthorized',
  'forbidden_origin',
  'too_many_attempts',
  'invalid_request',
  'invalid_code',
  'invalid_challenge',
  'verification_failed',
]);

/** Convierte la respuesta de la API o del navegador en un AuthError. */
export function toAuthError(error: unknown): AuthError {
  if (error instanceof AuthError) return error;
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) return new AuthError('network');
    const code = (error.error as { error?: unknown } | null)?.error;
    return new AuthError(
      typeof code === 'string' && KNOWN_ERRORS.has(code)
        ? (code as AuthErrorCode)
        : 'invalid_request',
    );
  }
  // El navegador lanza NotAllowedError si se cancela Face ID o vence el tiempo.
  if (error instanceof Error && (error.name === 'NotAllowedError' || error.name === 'AbortError')) {
    return new AuthError('cancelled');
  }
  return new AuthError('verification_failed');
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);

  /** undefined: todavía no se sabe; null: sin sesión. */
  readonly user = signal<CurrentUser | null | undefined>(undefined);

  /**
   * Pregunta a la API quién tiene la sesión. Sin red no se sabe: lanza el error de red y deja
   * `user` como estaba, en lugar de tratarlo como sesión cerrada (docs/diseno.md, App instalada).
   */
  async refresh(): Promise<CurrentUser | null> {
    try {
      const user = await firstValueFrom(this.http.get<CurrentUser>('/api/auth/me'));
      this.user.set(user);
      return user;
    } catch (error) {
      if (isNetworkError(error)) throw error;
      this.user.set(null);
      return null;
    }
  }

  async login(): Promise<CurrentUser> {
    if (!browserSupportsWebAuthn()) throw new AuthError('unsupported');
    try {
      const { challengeId, options } = await firstValueFrom(
        this.http.post<AuthOptionsResponse<PublicKeyCredentialRequestOptionsJSON>>(
          '/api/auth/login/options',
          {},
        ),
      );
      const response = await startAuthentication({ optionsJSON: options });
      const result = await firstValueFrom(
        this.http.post<AuthVerifyResponse>('/api/auth/login/verify', { challengeId, response }),
      );
      this.user.set(result.user);
      return result.user;
    } catch (error) {
      throw toAuthError(error);
    }
  }

  /** Invitación o recuperación: registra la llave de este teléfono y abre sesión. */
  async register(kind: 'invite' | 'recovery', code: string): Promise<AuthVerifyResponse> {
    if (!browserSupportsWebAuthn()) throw new AuthError('unsupported');
    try {
      const { challengeId, options } = await firstValueFrom(
        this.http.post<AuthOptionsResponse<PublicKeyCredentialCreationOptionsJSON>>(
          `/api/auth/${kind}/options`,
          { code },
        ),
      );
      const response = await startRegistration({ optionsJSON: options });
      const result = await firstValueFrom(
        this.http.post<AuthVerifyResponse>(`/api/auth/${kind}/verify`, {
          code,
          challengeId,
          response,
        }),
      );
      this.user.set(result.user);
      return result;
    } catch (error) {
      throw toAuthError(error);
    }
  }

  /**
   * Cierre real: solo se da por cerrada cuando el servidor borró la sesión. Si la petición
   * falla (sin señal, por ejemplo), la cookie sigue vigente y la app no debe fingir lo contrario.
   * Un 401 significa que la sesión ya no existe: también cuenta como cerrada.
   */
  async logout(): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/auth/logout', {}));
    } catch (error) {
      if (!(error instanceof HttpErrorResponse && error.status === 401)) throw error;
    }
    this.user.set(null);
  }
}
