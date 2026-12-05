/* Generated with an exact static asset list. No API responses, posts, media, or keys are cached. */
const BASE = __BASE__;
const asset = path => BASE + path.replace(/^\/+/, '');
const PREFIX = BASE === '/' ? 'osp-shell-' : 'osp-preview-shell-' + BASE + '-';
const CACHE = PREFIX + __VERSION__;
const FILES = __FILES__;
const PRECACHE = __PRECACHE__;
const PATHS = new Set(FILES);
self.addEventListener('install', event => {
  // Only the reading shell is required for installation. Reuse the browser's
  // HTTP cache for fingerprinted assets instead of downloading them twice.
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(PRECACHE.map(path => new Request(new URL(path, self.location.origin), { cache: path.startsWith(asset('assets/')) ? 'default' : 'no-cache', credentials: 'omit' })))));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // Keep old shells while other tabs can still be running them.
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (clients.length <= 1) for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return;
  // Explicitly exclude backend paths even if someone configures a same-origin proxy.
  if (/^\/(?:v\d+|api|rpc)\//.test('/' + url.pathname.slice(BASE.length))) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => (await caches.open(CACHE)).match(asset('index.html'))));
    return;
  }
  // Install metadata must refresh even while an older app shell is open.
  if (url.pathname === asset('manifest.webmanifest')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(request, { cache: 'no-cache' });
        if (response.ok) {
          // A storage failure must not hide a successful network response.
          try { await cache.put(asset('manifest.webmanifest'), response.clone()); } catch {}
          return response;
        }
        return (await cache.match(asset('manifest.webmanifest'))) || response;
      } catch (error) {
        const saved = await cache.match(asset('manifest.webmanifest'));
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

// Keep notification preferences separate from versioned shell caches.
const PUSH_PREFS = BASE === '/' ? 'osp-push-preferences' : 'osp-preview-push-' + BASE;
self.addEventListener('message', event => {
  if (event.data?.type === 'ACTIVATE_UPDATE') { self.skipWaiting(); return; }
  if (event.data?.type === 'PUSH_CURRENT_ACCOUNT') {
    event.waitUntil(caches.open(PUSH_PREFS).then(async cache => {const saved=await cache.match(asset('push-account'));if(saved&&(await saved.json()).account!==event.data.account)await cache.delete(asset('push-account'));}));return;
  }
  if (event.data?.type !== 'PUSH_ACCOUNT') return;
  event.waitUntil(caches.open(PUSH_PREFS).then(cache => cache.put(asset('push-account'), new Response(JSON.stringify({account:event.data.account ?? null})))));
});
self.addEventListener('push', event => {
  event.waitUntil((async () => {
    let value;try { value=event.data?.json(); } catch { return; }
    const saved=await (await caches.open(PUSH_PREFS)).match(asset('push-account'));
    const account=saved?(await saved.json()).account:null;
    if(!account||value?.account!==account)return;
    const tabs=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    for(const tab of tabs)if(BASE === '/' || new URL(tab.url).pathname.startsWith(BASE))tab.postMessage?.({type:'PUSH_ACTIVITY',account});
    const candidate=new URL(value.url || '/notifications',self.location.origin);
    const route = candidate.pathname.startsWith(BASE) ? '/' + candidate.pathname.slice(BASE.length) : candidate.pathname;
    const url=candidate.origin===self.location.origin&&/^\/(chats|notifications)(?:[/?]|$)/.test(route)?new URL(asset(route) + candidate.search,self.location.origin).href:new URL(asset('notifications'),self.location.origin).href;
    await self.registration.showNotification('OpenSocial', {body:value.body==='You have a new chat message.'?value.body:'You have new activity on OpenSocial.',icon:asset('icons/icon-192.png'),badge:asset('icons/icon-192.png'),tag:'opensocial-activity',data:{url}});
  })());
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const url=new URL(event.notification.data?.url||asset('notifications'),self.location.origin);
    if(url.origin!==self.location.origin||!url.pathname.startsWith(BASE))return;
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    for(const client of windows)if(new URL(client.url).origin===url.origin && new URL(client.url).pathname.startsWith(BASE)){await client.navigate(url.href);return client.focus();}
    return self.clients.openWindow(url.href);
  })());
});
