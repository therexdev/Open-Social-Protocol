/* Generated with an exact static asset list. No API responses, posts, media, or keys are cached. */
const CACHE = 'osp-shell-' + __VERSION__;
const FILES = __FILES__;
const PRECACHE = __PRECACHE__;
const PATHS = new Set(FILES);
self.addEventListener('install', event => {
  // Only the reading shell is required for installation. Reuse the browser's
  // HTTP cache for fingerprinted assets instead of downloading them twice.
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(PRECACHE.map(path => new Request(new URL(path, self.location.origin), { cache: path.startsWith('/assets/') ? 'default' : 'no-cache', credentials: 'omit' })))));
});
self.addEventListener('message', event => {
  if (event.data?.type === 'ACTIVATE_UPDATE') self.skipWaiting();
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // Keep old shells while other tabs can still be running them.
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (clients.length <= 1) for (const key of await caches.keys()) {
      if (key.startsWith('osp-shell-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Explicitly exclude backend paths even if someone configures a same-origin proxy.
  if (/^\/(?:v\d+|api|rpc)\//.test(url.pathname)) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => (await caches.open(CACHE)).match('/index.html')));
    return;
  }
  // Install metadata must refresh even while an older app shell is open.
  if (url.pathname === '/manifest.webmanifest') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(request, { cache: 'no-cache' });
        if (response.ok) {
          // A storage failure must not hide a successful network response.
          try { await cache.put('/manifest.webmanifest', response.clone()); } catch {}
          return response;
        }
        return (await cache.match('/manifest.webmanifest')) || response;
      } catch (error) {
        const saved = await cache.match('/manifest.webmanifest');
        if (saved) return saved;
        throw error;
      }
    })());
    return;
  }
  if (url.search || !PATHS.has(url.pathname)) return;
  event.respondWith((async () => {
    // Storage may be unavailable or full. Static assets should still load.
    const cache = await caches.open(CACHE).catch(() => undefined);
    const saved = await cache?.match(url.pathname).catch(() => undefined);
    if (saved) return saved;
    const response = await fetch(request);
    // Save only exact build-listed assets, and only after they are requested.
    // Failed/redirected responses must never poison the offline shell.
    if (cache && response.ok && !response.redirected) {
      try { await cache.put(url.pathname, response.clone()); } catch {}
    }
    return response;
  })());
});
