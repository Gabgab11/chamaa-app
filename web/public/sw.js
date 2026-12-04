// MyChamaa service worker: app shell offline, assets cache-first, never caches API or money calls.
const VERSION = 'mychamaa-v11';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/icon.svg', '/theme-boot.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    // Network first so updates show at once; fall back to the cached shell offline.
    e.respondWith(fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(VERSION).then((c) => c.put('/index.html', copy));
      return res;
    }).catch(() => caches.match('/index.html')));
    return;
  }

  if (url.pathname.startsWith('/assets/') || SHELL.includes(url.pathname) || url.pathname.endsWith('.png')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    })));
  }
});

// Phone notifications: the push carries no data; ask the server what kind of update it is.
self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let info = {};
    try {
      const sub = await self.registration.pushManager.getSubscription();
      if (sub) {
        const r = await fetch('/api/push/latest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) });
        if (r.ok) info = await r.json();
      }
    } catch (err) { /* show the plain version */ }
    await self.registration.showNotification(info.title || 'MyChamaa', {
      body: info.body || 'You have a new update.',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: 'mychamaa-update',
      renotify: true,
      data: { url: info.url && info.url.startsWith('/') ? info.url : '/?open=bell' },
    });
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/?open=bell';
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === location.origin) {
        await c.focus();
        c.postMessage({ type: 'open-bell' });
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
