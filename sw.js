// Service worker: guarda a app (shell) para funcionar offline e recebe notificações push.
// Os dados pessoais não passam por aqui: a app guarda-os localmente por utilizador (IndexedDB).
const VERSION = 'v2';
const SHELL = `shell-${VERSION}`;
const VIDEOS = 'videos-v1';
const FILES = [
  './', './index.html', './manifest.webmanifest', './assets/app.css?v=2', './js/main.js?v=2',
  './js/config.js', './js/api.js', './js/store.js', './js/ui.js', './js/patient.js', './js/physio.js', './js/auth.js',
  './js/vendor/supabase-2.45.4.js', './js/vendor/591.supabase.js', './assets/logo-mark.png',
  './assets/icons/icon-192.png', './assets/icons/icon-512.png',
  './assets/fonts/atkinson-hyperlegible-next-latin.woff2', './assets/fonts/albert-sans-latin.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('shell-') && k !== SHELL).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin === self.location.origin) {
    // Ficheiros da app: cache primeiro, rede a seguir (e atualiza a cache).
    e.respondWith(caches.match(e.request, { ignoreSearch: false }).then((hit) => {
      const net = fetch(e.request).then((res) => {
        if (res.ok) caches.open(SHELL).then((c) => c.put(e.request, res.clone()));
        return res;
      }).catch(() => hit || caches.match('./index.html'));
      return hit || net;
    }));
  }
  // Pedidos ao Supabase não são guardados aqui (dados pessoais ficam no IndexedDB do utilizador).
});

self.addEventListener('push', (e) => {
  let d = { title: 'FisioStudio', body: 'Tem uma novidade na app.', url: './#/' , tag: 'fisio' };
  try { d = { ...d, ...e.data.json() }; } catch { /* mensagem simples */ }
  e.waitUntil(self.registration.showNotification(d.title, {
    body: d.body, tag: d.tag, icon: 'assets/icons/icon-192.png', badge: 'assets/icons/icon-192.png', data: { url: d.url },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || './#/', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    for (const c of cs) { if ('focus' in c) { c.navigate(target); return c.focus(); } }
    return self.clients.openWindow(target);
  }));
});
