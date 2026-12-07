/**
 * sw.js — Service Worker：离线缓存静态资源
 *
 * 策略（v5 起）：
 *   - 静态资源一律「缓存优先」，命中即返回，不再每次打开都等网络
 *   - 更新靠 CACHE 版本号：改这里 → 浏览器装新 SW → 预缓存新文件 → 下次打开用新缓存
 *   - install 时用 cache:'reload' 绕过 HTTP 缓存，保证装进缓存的是刚发布的文件
 *   - 预缓存逐个容错，单个文件 404 不会导致整个 SW 装不上
 *
 * 不拦截 api.github.com（跨域数据请求）与 data/ 目录。
 */

const CACHE = 'ledger-cache-v10';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './js/app.js',
  './js/main.js',
  './js/version.js',
  './js/models.js',
  './js/categories.js',
  './js/storage.js',
  './js/charts.js',
  './js/views/home.js',
  './js/views/accounts.js',
  './js/views/entry.js',
  './js/views/allocate.js',
  './js/views/edit.js',
  './js/views/txlist.js',
  './js/views/reports.js',
  './js/views/settings.js',
  './assets/icon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(
      ASSETS.map(async (url) => {
        try {
          // reload：绕过 HTTP 缓存，拿到的是当前线上最新文件
          await cache.add(new Request(url, { cache: 'reload' }));
        } catch (err) {
          console.warn('[sw] 预缓存失败，跳过：', url);
        }
      })
    );
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // GitHub API 等跨域请求直连
  if (url.pathname.includes('/data/')) return;      // 数据文件不缓存

  // 页面导航：缓存优先，保证 HTML 与 JS 同版本；缓存缺失时才走网络
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit =
        (await cache.match(req)) ||
        (await cache.match('./index.html')) ||
        (await cache.match('./'));
      if (hit) return hit;
      return fetch(req);
    })());
    return;
  }

  // 其余同源静态资源：缓存优先，未命中再网络并回填
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req);
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res && res.ok && res.type === 'basic') {
        cache.put(req, res.clone()).catch(() => {});
      }
      return res;
    } catch (err) {
      return (await cache.match(req)) || Response.error();
    }
  })());
});
