const STATIC_CACHE = 'rota-mestra-static-v8';
const RUNTIME_CACHE = 'rota-mestra-runtime-v8';
const ACTIVE_CACHES = new Set([STATIC_CACHE, RUNTIME_CACHE]);
const MAX_RUNTIME_ENTRIES = 60;

// Only responses that are safe to keep on the device: successful, same-origin,
// no cookies, and not marked no-store/private by the server. API responses
// (addresses, pins, shared routes) are never cached — see the /api/ bypass in
// the fetch handler — so stale personal data cannot outlive its TTL here.
const isCacheable = (response) => {
  if (!response || !response.ok || response.type !== 'basic') return false;
  if (response.headers.has('set-cookie')) return false;
  const cacheControl = response.headers.get('cache-control') || '';
  return !/no-store|private/i.test(cacheControl);
};

const STATIC_FILE_PATTERN = /\.(?:png|jpe?g|gif|svg|ico|webp|woff2?|webmanifest)$/i;

const trimCache = async (cacheName, maxEntries) => {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  await Promise.all(keys.slice(0, keys.length - maxEntries).map((req) => cache.delete(req)));
};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) =>
      cache.addAll([
        '/',
        '/manifest.webmanifest',
        '/rotaboa-icon.svg',
        '/rotaboa-icon-192.png',
        '/rotaboa-icon-512.png'
      ])
    )
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !ACTIVE_CACHES.has(key))
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const requestUrl = new URL(event.request.url);
  if (requestUrl.origin !== self.location.origin) return;
  if (requestUrl.pathname.startsWith('/api/') || requestUrl.pathname === '/health') return;

  // Network-first with fast timeout for HTML navigation so slow networks never stall on a white screen
  if (event.request.mode === 'navigate') {
    event.respondWith((async () => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);
      try {
        const response = await fetch(event.request, { signal: controller.signal });
        clearTimeout(timeoutId);
        if (isCacheable(response)) {
          const responseClone = response.clone();
          caches.open(STATIC_CACHE).then((cache) => cache.put('/', responseClone));
        }
        return response;
      } catch {
        clearTimeout(timeoutId);
        return (await caches.match(event.request)) || (await caches.match('/'));
      }
    })());
    return;
  }

  // Immutable hashed bundles (/assets/*) stay pinned in STATIC_CACHE for reliable offline reloads
  if (requestUrl.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(event.request).then((cachedResponse) => {
        if (cachedResponse) return cachedResponse;
        return fetch(event.request).then((response) => {
          if (isCacheable(response)) {
            const responseClone = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(event.request, responseClone));
          }
          return response;
        });
      })
    );
    return;
  }

  if (!STATIC_FILE_PATTERN.test(requestUrl.pathname)) return;

  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      const networkFetch = fetch(event.request)
        .then((response) => {
          if (isCacheable(response)) {
            const responseClone = response.clone();
            caches.open(RUNTIME_CACHE).then((cache) => {
              cache.put(event.request, responseClone);
              void trimCache(RUNTIME_CACHE, MAX_RUNTIME_ENTRIES);
            });
          }
          return response;
        })
        .catch(() => cachedResponse);

      return cachedResponse || networkFetch;
    })
  );
});
