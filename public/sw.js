/* global self, URL, Request, Response, caches, fetch */
/* PLAY YOUR LIFE 2.0 — сервис-воркер уведомлений.
 * Показывает системные уведомления и по нажатию открывает игру на нужном разделе.
 * Хранит оболочку сайта и ассеты, а пользовательские ответы остаются вне кэша. */
const shellVersion = /* @shell-version */ null;
const shellFiles = /* @shell-files */ [];
const scope = new URL(self.registration.scope);
const prefix = `pyl-shell:${scope.pathname}:`;
const shellName = prefix + shellVersion;
const entry = new URL('index.html', scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    if (shellVersion) {
      const shell = await caches.open(shellName);
      await shell.addAll(shellFiles.map(file => new Request(new URL(file, scope), { cache: 'reload', credentials: 'omit' })));
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== shellName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  if (!shellVersion || event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  if (event.request.mode === 'navigate') {
    if (url.pathname !== scope.pathname && url.pathname !== new URL(entry).pathname) return;
    event.respondWith(fetch(new Request(event.request, { cache: 'no-store' })).catch(async () => (await caches.match(entry, { cacheName: shellName })) || Response.error()));
    return;
  }
  if (!url.pathname.startsWith(`${scope.pathname}assets/`) || url.search) return;
  event.respondWith((async () => {
    const shell = await caches.open(shellName);
    // Vite может добавлять Vary: Origin. Хешированные публичные файлы
    // одинаковы для предварительной загрузки и запроса modulepreload.
    const cached = await shell.match(url.href, { ignoreVary: true });
    if (cached) return cached;
    const response = await fetch(event.request);
    if (response.ok && response.type === 'basic') await shell.put(event.request, response.clone()).catch(() => undefined);
    return response;
  })());
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || self.registration.scope;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const client of list) {
      if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
        client.postMessage({ type: 'pyl-open', url, tag: event.notification.tag });
        return client.focus();
      }
    }
    const target = new URL(url);
    if (event.notification.data?.taskAlarm && event.notification.tag) {
      target.hash += '~pyl-ack=' + encodeURIComponent(event.notification.tag);
    }
    return self.clients.openWindow(target.href);
  }));
});
