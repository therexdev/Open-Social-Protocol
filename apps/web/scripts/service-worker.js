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
const activityFallback = () => new URL(asset('notifications'), self.location.origin).href;
function notificationUrl(value) {
  try {
    const candidate = new URL(typeof value === 'string' ? value : asset('notifications'), self.location.origin);
    if (candidate.origin !== self.location.origin || candidate.username || candidate.password) return activityFallback();
    const route = candidate.pathname.startsWith(BASE) ? '/' + candidate.pathname.slice(BASE.length) : candidate.pathname;
    if (!/^\/(?:chats|notifications|friends|settings|spaces)\/?$/.test(route) && !/^\/(?:post|music|u)\/[^/]+\/?$/.test(route)) return activityFallback();
    return new URL(asset(route) + candidate.search + candidate.hash, self.location.origin).href;
  } catch { return activityFallback(); }
}
function notificationText(value, fallback, limit) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, limit) || fallback : fallback;
}
async function pushAccount() {
  const saved = await (await caches.open(PUSH_PREFS)).match(asset('push-account'));
  return saved ? (await saved.json()).account : null;
}
function appWindow(client) {
  try {
    const url = new URL(client.url);
    return url.origin === self.location.origin && url.pathname.startsWith(BASE) && (BASE !== '/' || !url.pathname.startsWith('/dev/'));
  } catch { return false; }
}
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
    const account=await pushAccount();
    if(!account||value?.account!==account)return;
    const tabs=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    for(const tab of tabs)if(appWindow(tab))try{tab.postMessage?.({type:'PUSH_ACTIVITY',account});}catch{}
    const url=notificationUrl(value.url);
    const title=notificationText(value.title,'OpenSocial',120),body=notificationText(value.body,'You have new activity on OpenSocial.',240);
    const tag=account+':'+notificationText(value.tag,'opensocial-activity',250);
    await self.registration.showNotification(title, {body,icon:asset('icons/icon-192.png'),badge:asset('icons/icon-192.png'),tag,data:{url,account}});
  })());
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const data=event.notification.data;
    const account=await pushAccount().catch(()=>null);
    const url=data?.account&&data.account!==account?activityFallback():notificationUrl(data?.url);
    const windows=(await self.clients.matchAll({type:'window',includeUncontrolled:true})).filter(appWindow);
    // Prefer a window already at the destination, then the most recently focused app.
    windows.sort((a,b)=>Number(b.url===url)-Number(a.url===url));
    for(const client of windows)try{
      if(client.url===url)return await client.focus();
      const navigated=await client.navigate(url);
      if(navigated)return await navigated.focus();
    }catch{/* A closed or stale window must not swallow the tap. */}
    const opened=await self.clients.openWindow(url);
    return opened?.focus();
  })());
});
