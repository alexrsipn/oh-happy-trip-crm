// Avisos de cliente nuevo (fase 2, tarea 3): lo que comparten la API y la web.

/** `GET /api/push/key`: la `applicationServerKey` de VAPID, en base64url. */
export interface PushKeyResponse {
  publicKey: string;
}

/** `PUT /api/push/subscription`: lo que da `PushSubscription.toJSON()` en el navegador. */
export interface PushSubscriptionRequest {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export type PushErrorCode = 'invalid_subscription' | 'forbidden' | 'not_configured';

/** `GET /api/leads/unread-count`: clientes sin abrir de quien pregunta, para el número del ícono. */
export interface UnreadCountResponse {
  unread: number;
}

/**
 * Contenido de un aviso. Sirve a la vez como Declarative Web Push de WebKit (`web_push: 8030`,
 * `title` y `navigate`) y como aviso del service worker de Angular, que muestra
 * `notification` y, al tocarlo, sigue `data.onActionClick`. Así sale un solo aviso.
 * Nunca lleva nombre ni teléfono: la pantalla bloqueada la ve cualquiera.
 */
export interface NewLeadNotice {
  web_push: 8030;
  notification: {
    title: string;
    lang: 'es-MX';
    dir: 'ltr';
    /** Dirección absoluta del detalle, para el aviso declarativo. */
    navigate: string;
    /** Un aviso por cliente: otro con el mismo tag lo reemplaza. */
    tag: string;
    data: {
      leadId: string;
      /** Clientes sin abrir de la dueña al enviar; el service worker lo pone en el ícono. */
      badge: number;
      onActionClick: { default: { operation: 'focusLastFocusedOrOpen'; url: string } };
    };
  };
}
