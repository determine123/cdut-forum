/* 成理校内论坛 · Service Worker（离线壳缓存）
 * 只缓存同源静态资源；接口数据不缓存（保证帖子与登录状态新鲜）。 */
const CACHE = 'cdut-forum-shell-v1';
const SHELL = [
  './',
  './index.html',
  './manifest.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
    ).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 接口/认证不缓存（注意：Discourse 同构接口均以 .json 结尾，不能只靠 /api/ 过滤）
  if (
    url.pathname === '/api' ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/auth/') ||
    url.pathname.startsWith('/c/') ||
    url.pathname.startsWith('/t/') ||
    url.pathname === '/categories.json' ||
    url.pathname === '/latest.json' ||
    url.pathname === '/search.json' ||
    url.pathname === '/notifications.json'
  ) return;

  const isStaticJson = url.pathname === '/manifest.json' || url.pathname === '/version.json';

  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req).then((res) => {
        if (res.ok && (req.destination === 'document' || url.pathname.endsWith('.js') || isStaticJson || url.pathname.endsWith('.png'))) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => cached || new Response('离线中', { status: 503 }));
      return cached || network;
    }),
  );
});
