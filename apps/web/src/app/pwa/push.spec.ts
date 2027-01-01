import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { PushSubscriptionRequest } from '@oht/shared';
import { AuthService } from '../auth/auth.service';
import { AccountSheet } from '../shell/account-sheet';
import { AppBadge } from './app-badge.service';
import { PushService } from './push.service';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Llave VAPID inventada (base64url de 4, 1, 2, 3) y la misma en bytes. */
const KEY = 'BAECAw';
const KEY_BYTES = new Uint8Array([4, 1, 2, 3]).buffer;
const OTHER_KEY_BYTES = new Uint8Array([4, 9, 9, 9]).buffer;

interface FakeSubscription {
  endpoint: string;
  options: { applicationServerKey: ArrayBuffer | null };
  toJSON: () => PushSubscriptionJSON;
  unsubscribe: ReturnType<typeof vi.fn>;
}

function fakeSubscription(key: ArrayBuffer = KEY_BYTES): FakeSubscription {
  const endpoint = 'https://web.push.apple.com/dispositivo-inventado';
  return {
    endpoint,
    options: { applicationServerKey: key },
    toJSON: () => ({ endpoint, keys: { p256dh: 'llave-del-dispositivo', auth: 'secreto' } }),
    unsubscribe: vi.fn(() => Promise.resolve(true)),
  };
}

/** Un navegador con avisos: permiso, suscripción actual y lo que hace `subscribe()`. */
function fakeBrowser(
  options: {
    permission?: NotificationPermission;
    current?: FakeSubscription | null;
    subscribe?: () => Promise<FakeSubscription>;
    standalone?: boolean;
  } = {},
) {
  let permission = options.permission ?? 'default';
  let current = options.current ?? null;
  const subscribe = vi.fn(
    options.subscribe ??
      (() => {
        permission = 'granted';
        current = fakeSubscription();
        return Promise.resolve(current);
      }),
  );
  const registration = {
    pushManager: { getSubscription: () => Promise.resolve(current), subscribe },
  };
  Object.defineProperty(navigator, 'serviceWorker', {
    value: { getRegistration: () => Promise.resolve(registration) },
    configurable: true,
  });
  // Solo importa que exista: pushSupported() pregunta por el nombre.
  Object.defineProperty(window, 'PushManager', { value: 'PushManager', configurable: true });
  Object.defineProperty(window, 'Notification', {
    value: {
      get permission() {
        return permission;
      },
    },
    configurable: true,
  });
  if (options.standalone ?? true)
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
  return {
    subscribe,
    deny: () => {
      permission = 'denied';
    },
  };
}

function resetBrowser() {
  for (const name of ['serviceWorker', 'standalone', 'setAppBadge', 'clearAppBadge'])
    Reflect.deleteProperty(navigator, name);
  for (const name of ['PushManager', 'Notification']) Reflect.deleteProperty(window, name);
}

let http: HttpTestingController;

beforeEach(() => {
  TestBed.configureTestingModule({
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
  });
  http = TestBed.inject(HttpTestingController);
});

afterEach(() => {
  http.verify();
  resetBrowser();
  vi.restoreAllMocks();
});

/** Responde la llave pública cuando el servicio la pide. */
function flushKey() {
  http.expectOne('/api/push/key').flush({ publicKey: KEY });
}

describe('servicio de avisos', () => {
  it('sin PushManager (Safari en una pestaña del iPhone) no hay avisos', async () => {
    const push = TestBed.inject(PushService);
    await push.prepare();
    expect(push.state()).toBe('unsupported');
  });

  it('sin permiso todavía: se puede activar y la llave queda lista', async () => {
    fakeBrowser();
    const push = TestBed.inject(PushService);
    const ready = push.prepare();
    await settle();
    flushKey();
    await ready;
    expect(push.state()).toBe('default');
  });

  it('con permiso y suscripción: activos', async () => {
    fakeBrowser({ permission: 'granted', current: fakeSubscription() });
    const push = TestBed.inject(PushService);
    const ready = push.prepare();
    await settle();
    flushKey();
    await ready;
    expect(push.state()).toBe('granted');
  });

  it('bloqueados en Ajustes: no pide la llave', async () => {
    fakeBrowser({ permission: 'denied' });
    const push = TestBed.inject(PushService);
    await push.prepare();
    expect(push.state()).toBe('denied');
  });

  it('activar se suscribe en el mismo toque, sin esperar la red, y guarda la suscripción', async () => {
    const browser = fakeBrowser();
    const push = TestBed.inject(PushService);
    const ready = push.prepare();
    await settle();
    flushKey();
    await ready;

    const done = push.enable();
    // Sin ninguna espera antes: iOS solo pide el permiso dentro del toque.
    expect(browser.subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: KEY,
    });
    await settle();
    const put = http.expectOne('/api/push/subscription');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual<PushSubscriptionRequest>({
      endpoint: 'https://web.push.apple.com/dispositivo-inventado',
      keys: { p256dh: 'llave-del-dispositivo', auth: 'secreto' },
    });
    put.flush(null, { status: 204, statusText: 'No Content' });
    await done;
    expect(push.state()).toBe('granted');
    expect(push.failed()).toBe(false);
  });

  it('si la persona dice que no, queda bloqueado', async () => {
    let browser: ReturnType<typeof fakeBrowser> | undefined = undefined;
    browser = fakeBrowser({
      subscribe: () => {
        browser?.deny();
        return Promise.reject(new DOMException('denegado', 'NotAllowedError'));
      },
    });
    const push = TestBed.inject(PushService);
    const ready = push.prepare();
    await settle();
    flushKey();
    await ready;
    await push.enable();
    expect(push.state()).toBe('denied');
    expect(push.failed()).toBe(false);
  });

  it('si el servidor no guarda la suscripción, lo dice', async () => {
    fakeBrowser();
    const push = TestBed.inject(PushService);
    const ready = push.prepare();
    await settle();
    flushKey();
    await ready;
    const done = push.enable();
    await settle();
    http.expectOne('/api/push/subscription').error(new ProgressEvent('error'));
    await done;
    expect(push.failed()).toBe(true);
    expect(push.busy()).toBe(false);
  });

  it('sin la llave (se abrió sin red), no se suscribe y lo dice', async () => {
    const browser = fakeBrowser();
    const push = TestBed.inject(PushService);
    const ready = push.prepare();
    await settle();
    http.expectOne('/api/push/key').error(new ProgressEvent('error'));
    await ready;
    await push.enable();
    expect(browser.subscribe).not.toHaveBeenCalled();
    expect(push.failed()).toBe(true);
    // Lo vuelve a preparar para el siguiente toque.
    await settle();
    flushKey();
  });

  it('al entrar liga de nuevo el dispositivo a esta sesión', async () => {
    fakeBrowser({ permission: 'granted', current: fakeSubscription() });
    const push = TestBed.inject(PushService);
    const done = push.resync();
    await settle();
    flushKey();
    await settle();
    http
      .expectOne((r) => r.url === '/api/push/subscription' && r.method === 'PUT')
      .flush(null, { status: 204, statusText: 'No Content' });
    await done;
    expect(push.state()).toBe('granted');
  });

  it('si la llave del ambiente cambió, suelta la suscripción vieja para activarla otra vez', async () => {
    const old = fakeSubscription(OTHER_KEY_BYTES);
    fakeBrowser({ permission: 'granted', current: old });
    const push = TestBed.inject(PushService);
    const done = push.resync();
    await settle();
    flushKey();
    await done;
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(push.state()).toBe('default');
  });

  it('sin permiso, entrar no hace nada', async () => {
    fakeBrowser();
    await TestBed.inject(PushService).resync();
  });

  it('al cerrar sesión, el dispositivo suelta la suscripción', async () => {
    const current = fakeSubscription();
    fakeBrowser({ permission: 'granted', current });
    await TestBed.inject(PushService).unsubscribe();
    expect(current.unsubscribe).toHaveBeenCalled();
  });
});

describe('renglón de avisos en la cuenta', () => {
  function sheet(role: 'owner' | 'admin' = 'owner') {
    TestBed.inject(AuthService).user.set({ name: 'Persona de Prueba', role });
    const fixture = TestBed.createComponent(AccountSheet);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const open = async (key = true) => {
      host.querySelector<HTMLButtonElement>('button.cuenta')?.click();
      await settle();
      if (key) flushKey();
      await settle();
      fixture.detectChanges();
    };
    const enableButton = () =>
      [...host.querySelectorAll('button')].find((b) => b.textContent.includes('Activar avisos'));
    return { fixture, host, open, enableButton };
  }

  it('la dueña con la app instalada activa los avisos desde la cuenta', async () => {
    const browser = fakeBrowser();
    const { fixture, host, open, enableButton } = sheet();
    await open();
    expect(enableButton()).toBeDefined();

    enableButton()?.click();
    expect(browser.subscribe).toHaveBeenCalled();
    await settle();
    http.expectOne('/api/push/subscription').flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    fixture.detectChanges();
    expect(enableButton()).toBeUndefined();
    expect(host.textContent).toContain('Avisos activados');
  });

  it('si están bloqueados, dice dónde activarlos', async () => {
    fakeBrowser({ permission: 'denied' });
    const { host, open, enableButton } = sheet();
    await open(false);
    expect(enableButton()).toBeUndefined();
    expect(host.textContent).toContain(
      'Los avisos están bloqueados. Actívalos en Ajustes › Notificaciones › Oh Happy Trip.',
    );
  });

  it('admin no lo ve', async () => {
    fakeBrowser();
    const { host, open } = sheet('admin');
    await open(false);
    expect(host.textContent).not.toContain('avisos');
  });

  it('en el navegador, sin instalar, no aparece', async () => {
    fakeBrowser({ standalone: false });
    const { host, open } = sheet();
    await open(false);
    expect(host.textContent).not.toContain('Activar avisos');
  });

  it('sin avisos en el navegador, no aparece', async () => {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
    const { host, open } = sheet();
    await open(false);
    expect(host.textContent).not.toContain('avisos');
  });
});

describe('número del ícono', () => {
  function badgeApi() {
    const setAppBadge = vi.fn(() => Promise.resolve());
    const clearAppBadge = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'setAppBadge', { value: setAppBadge, configurable: true });
    Object.defineProperty(navigator, 'clearAppBadge', { value: clearAppBadge, configurable: true });
    return { setAppBadge, clearAppBadge };
  }

  it('con la app instalada pone los clientes sin abrir, y lo quita en cero', async () => {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
    const { setAppBadge, clearAppBadge } = badgeApi();
    const badge = TestBed.inject(AppBadge);

    let done = badge.refresh();
    http.expectOne('/api/leads/unread-count').flush({ unread: 3 });
    await done;
    expect(setAppBadge).toHaveBeenCalledWith(3);

    done = badge.refresh();
    http.expectOne('/api/leads/unread-count').flush({ unread: 0 });
    await done;
    expect(clearAppBadge).toHaveBeenCalled();

    badge.clear();
    expect(clearAppBadge).toHaveBeenCalledTimes(2);
  });

  it('en una pestaña del navegador no pide nada', async () => {
    badgeApi();
    await TestBed.inject(AppBadge).refresh();
    http.expectNone('/api/leads/unread-count');
  });

  it('sin red se queda el número anterior', async () => {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
    const { setAppBadge } = badgeApi();
    const done = TestBed.inject(AppBadge).refresh();
    http.expectOne('/api/leads/unread-count').error(new ProgressEvent('error'));
    await done;
    expect(setAppBadge).not.toHaveBeenCalled();
  });
});
