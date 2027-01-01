import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import type { PushKeyResponse, PushSubscriptionRequest } from '@oht/shared';
import { firstValueFrom } from 'rxjs';

/**
 * - `unsupported`: el navegador no tiene avisos o no hay service worker (iOS solo los tiene con
 *   la app instalada).
 * - `default`: se puede activar. Incluye el permiso concedido sin suscripción, por ejemplo
 *   después de cerrar sesión.
 * - `granted`: activos en este dispositivo.
 * - `denied`: bloqueados en los ajustes del sistema.
 */
export type PushState = 'unsupported' | 'default' | 'granted' | 'denied';

/** Lo que necesita el navegador para recibir avisos. */
export function pushSupported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/** La suscripción se hizo con otra llave VAPID: ya no recibiría nada. */
function sameKey(current: ArrayBuffer | null, expected: string): boolean {
  if (!current) return false;
  const bytes = new Uint8Array(current);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const encoded = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return encoded === expected;
}

/**
 * Avisos de cliente nuevo (docs/diseno.md, Avisos). Solo para la dueña; quien llama lo revisa.
 *
 * iOS solo muestra el permiso cuando la persona toca un botón, y lo pierde si antes de pedirlo
 * la página espera algo de la red. Por eso `prepare()` deja lista la llave y el registro del
 * service worker, y `enable()` llama a `subscribe()` antes de cualquier otra espera.
 */
@Injectable({ providedIn: 'root' })
export class PushService {
  private readonly http = inject(HttpClient);

  readonly state = signal<PushState>('unsupported');
  readonly busy = signal(false);
  /** No se pudo activar (sin red, o el servidor no guardó la suscripción). */
  readonly failed = signal(false);

  private registration: ServiceWorkerRegistration | null = null;
  private publicKey: string | null = null;

  /** Lee el permiso y deja lista la llave. Al abrir la hoja de la cuenta y al entrar. */
  async prepare(): Promise<void> {
    if (!pushSupported()) {
      this.state.set('unsupported');
      return;
    }
    try {
      this.registration = (await navigator.serviceWorker.getRegistration()) ?? null;
      if (!this.registration) {
        this.state.set('unsupported');
        return;
      }
      if (Notification.permission === 'denied') {
        this.state.set('denied');
        return;
      }
      const subscription = await this.registration.pushManager.getSubscription();
      this.state.set(Notification.permission === 'granted' && subscription ? 'granted' : 'default');
      await this.loadKey();
    } catch {
      // Se queda como estaba; al tocar el botón se dice si no se pudo.
    }
  }

  /** Solo desde el toque en «Activar avisos». */
  async enable(): Promise<void> {
    const registration = this.registration;
    const applicationServerKey = this.publicKey;
    this.failed.set(false);
    if (!registration || !applicationServerKey) {
      this.failed.set(true);
      void this.prepare();
      return;
    }
    this.busy.set(true);
    try {
      // Lo primero que espera el toque: así iOS muestra el permiso.
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
      await this.save(subscription);
      this.state.set('granted');
    } catch {
      if (Notification.permission === 'denied') this.state.set('denied');
      else this.failed.set(true);
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * Al entrar: liga de nuevo el dispositivo a esta sesión (la anterior pudo vencer y, con ella,
   * su suscripción en el servidor). Si la llave del ambiente cambió, la da de baja para que se
   * vuelva a activar. Sin permiso o sin suscripción, no hace nada.
   */
  async resync(): Promise<void> {
    if (!pushSupported() || Notification.permission !== 'granted') return;
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (!subscription) return;
      const key = await this.loadKey();
      if (!key) return;
      if (!sameKey(subscription.options.applicationServerKey, key)) {
        await subscription.unsubscribe();
        this.state.set('default');
        return;
      }
      await this.save(subscription);
      this.state.set('granted');
    } catch {
      // Se intenta otra vez la próxima vez que se abra la app.
    }
  }

  /** Al cerrar sesión. El servidor ya borró la suscripción junto con la sesión. */
  async unsubscribe(): Promise<void> {
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      await (await registration?.pushManager.getSubscription())?.unsubscribe();
    } catch {
      // Sin suscripción en el servidor, el dispositivo ya no recibe nada.
    }
    if (this.state() === 'granted') this.state.set('default');
  }

  private async loadKey(): Promise<string | null> {
    if (this.publicKey) return this.publicKey;
    try {
      const { publicKey } = await firstValueFrom(this.http.get<PushKeyResponse>('/api/push/key'));
      this.publicKey = publicKey;
    } catch {
      // Sin llave no se puede activar; enable() lo dice.
    }
    return this.publicKey;
  }

  private async save(subscription: PushSubscription): Promise<void> {
    const json = subscription.toJSON();
    const body: PushSubscriptionRequest = {
      endpoint: subscription.endpoint,
      keys: { p256dh: json.keys?.['p256dh'] ?? '', auth: json.keys?.['auth'] ?? '' },
    };
    await firstValueFrom(this.http.put('/api/push/subscription', body));
  }
}
