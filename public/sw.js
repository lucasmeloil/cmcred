/**
 * CM CRED — Service Worker Corporativo (PWA + Web Push na Tela Bloqueada)
 * - Compatível com Android (Chrome/Edge) e iOS 16.4+ (PWA instalado na Tela Inicial)
 * - Nunca faz cache de dados sensíveis de API/Supabase (preserva integridade e segurança)
 */

const CACHE_NAME = 'cmcred-app-shell-v3';
const STATIC_ASSETS = [
  '/manifest.webmanifest?v=3',
  '/manifest-admin.webmanifest?v=3',
  '/cmcred-logo.png',
  '/icons/icon-192.png?v=2',
  '/icons/icon-512.png?v=2',
  '/icons/apple-touch-icon-180.png?v=2',
  '/icons/badge-96.png?v=2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

// Cache apenas para ícones e manifest; todo o restante (API, HTML, JS) vai direto à rede
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const isStaticIcon =
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/icons/') ||
      url.pathname === '/manifest.webmanifest' ||
      url.pathname === '/manifest-admin.webmanifest');

  if (!isStaticIcon) return;

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((networkRes) => {
        if (networkRes && networkRes.status === 200) {
          const clone = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return networkRes;
      });
    })
  );
});

// =========================================================================
// RECEBIMENTO DE PUSH EM SEGUNDO PLANO (TELA BLOQUEADA ANDROID & iOS)
// =========================================================================
self.addEventListener('push', (event) => {
  let payload = {
    title: 'CM CRED • Atualização',
    body: 'Você possui uma nova notificação no painel CM CRED.',
    url: '/admin',
    tag: 'cmcred-general',
    requireInteraction: false,
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      try {
        payload.body = event.data.text() || payload.body;
      } catch {}
    }
  }

  const options = {
    body: payload.body,
    icon: payload.icon || '/icons/icon-192.png?v=2',
    badge: payload.badge || '/icons/badge-96.png?v=2',
    tag: payload.tag || 'cmcred-alert',
    renotify: true,
    vibrate: [180, 70, 180],
    requireInteraction: Boolean(payload.requireInteraction),
    timestamp: Date.now(),
    data: {
      url: payload.url || '/admin',
      eventType: payload.eventType || 'general',
    },
    actions: [
      { action: 'open', title: 'Abrir CM CRED' },
    ],
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

// =========================================================================
// CLIQUE NA NOTIFICAÇÃO (DEEP-LINK DIRETO PARA A ABA DO EVENTO)
// =========================================================================
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const targetUrl = (event.notification.data && event.notification.data.url) || '/admin';
  const fullUrl = new URL(targetUrl, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url && client.url.startsWith(self.location.origin)) {
          if ('navigate' in client) {
            client.navigate(fullUrl).catch(() => {});
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(fullUrl);
      }
      return undefined;
    })
  );
});

// Permite o app solicitar atualização imediata do SW
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
