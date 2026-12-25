// 화면 파일만 저장해 두어 인터넷이 약해도 열리게 (기록은 앱이 따로 보관)
const CACHE = 'tmw-v10';
const FILES = ['./', 'index.html', 'app.css', 'app.js', 'config.js', 'sync-merge.js', 'i18n/i18n.js', 'i18n/en.js', 'i18n/ja.js', 'i18n/zh.js', 'i18n/es.js', 'i18n/de.js', 'i18n/ru.js', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== 'GET') return;
  // 새 버전이 있으면 받아 오고, 안 되면 저장해 둔 것
  e.respondWith(fetch(e.request).then((r) => { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
