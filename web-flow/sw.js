/* 成理校内论坛 · 轻量网页端 Flow Service Worker
 * 策略：只缓存同源静态外壳资源；所有论坛数据接口与写接口强制走网络。 */
const CACHE = 'cdut-flow-shell-v9';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './icons.js',
  './markdown.js',
  './media.js',
  './assets/mascot-512.png',
  './app.js',
  './sections.js',
  './tools.js',
  './admin.js',
  './manifest.json',
  './assets/icon-192.png',
];

const API_PATHS = new Set([
  '/categories.json',
  '/latest.json',
  '/search.json',
  '/notifications.json',
  '/topics',
  '/reports',
]);

function isDynamicRequest(pathname) {
  if (pathname.startsWith('/api/') || pathname === '/api') return true;
  if (pathname.startsWith('/auth/')) return true;
  if (pathname.startsWith('/c/') || pathname.startsWith('/t/') || pathname.startsWith('/posts/') || pathname.startsWith('/notifications/')) return true;
  if (API_PATHS.has(pathname)) return true;
  return false;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL.map(path => new Request(path, { cache: 'reload' })))).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (isDynamicRequest(url.pathname)) return;
  if (req.mode !== 'navigate' && !SHELL.some(path => url.href === new URL(path, self.location.href).href)) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put('./index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('./index.html')),
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const net = fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => cached || new Response('离线中', { status: 503 }));
      return cached || net;
    }),
  );
});
