/* Levia blog PWA: public reading shell only; never cache account or API traffic. */
'use strict';

const VERSION = 'levia-pwa-v16';
const CORE_CACHE = `${VERSION}-core`;
const PAGE_CACHE = `${VERSION}-pages`;
const ASSET_CACHE = `${VERSION}-assets`;
const MAX_ASSETS = 80;

self.addEventListener('install', (event) => {
  const scope = self.registration.scope;
  event.waitUntil(
    caches.open(CORE_CACHE)
      .then((cache) => cache.add(new Request(new URL('offline.html', scope), { cache: 'reload' })).catch(() => null))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys
      .filter((key) => key.startsWith('levia-pwa-') && ![CORE_CACHE, PAGE_CACHE, ASSET_CACHE].includes(key))
      .map((key) => caches.delete(key))))
      .then(async () => {
        if (self.registration.navigationPreload) {
          try { await self.registration.navigationPreload.disable(); } catch (_) { /* Optional browser optimization. */ }
        }
        await self.clients.claim();
      })
  );
});

function isPrivatePath(pathname) {
  const scopePath = new URL(self.registration.scope).pathname;
  const localPath = pathname.startsWith(scopePath) ? `/${pathname.slice(scopePath.length)}` : pathname;
  return /^\/(?:admin|admin-cms|login|profile|habits)(?:\/|$)/i.test(localPath) || /^\/api(?:\/|$)/i.test(localPath);
}

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - maxEntries)).map((key) => cache.delete(key)));
}

async function pageStyles(request, response) {
  const cssPath = `${new URL(self.registration.scope).pathname}css/`;
  const head = (await response.clone().text()).split('</head>', 1)[0];
  // Hugo emits both quoted and unquoted href attributes in the generated head.
  return Array.from(head.matchAll(/<link\s+[^>]*\bhref=(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi), (match) =>
    new URL(match[1] || match[2] || match[3], request.url))
    .filter((url) => url.origin === self.location.origin && url.pathname.startsWith(cssPath) && /\.min\.[a-f0-9]{64}\.css$/i.test(url.pathname));
}

function isStylesheet(response) {
  return /^text\/css\b/i.test(response?.headers.get('Content-Type') || '');
}

async function savePage(request, response) {
  if (response.status !== 200 || response.type !== 'basic' || !/^text\/html\b/i.test(response.headers.get('Content-Type') || '') || /no-store|private/i.test(response.headers.get('Cache-Control') || '')) return;
  const cache = await caches.open(PAGE_CACHE);
  await cache.put(request, response);
  await trimCache(PAGE_CACHE, 40).catch(() => {});
}

async function cachedPage(request) {
  const page = await caches.match(request, { cacheName: PAGE_CACHE });
  if (!page) return;
  const assets = await caches.open(ASSET_CACHE);
  const styles = await pageStyles(request, page);
  // An offline HTML page is only useful if its own version of the layout CSS is still cached.
  if ((await Promise.all(styles.map(async (url) => isStylesheet(await assets.match(url.href))))).every(Boolean)) return page;
}

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'PREFETCH_URLS' || !Array.isArray(data.urls)) return;
  const urls = data.urls.slice(0, 10);
  event.waitUntil((async () => {
    for (const rawURL of urls) {
      try {
        const url = new URL(rawURL, self.registration.scope);
        if (url.origin !== self.location.origin || url.search || isPrivatePath(url.pathname) || url.pathname.endsWith('/sw.js') || /\.(?:mp4|webm|mov|mp3|m4a|m4v|avi|pdf)$/i.test(url.pathname)) continue;
        const request = new Request(url.href, { credentials: 'same-origin', headers: { Accept: 'text/html' }, cache: 'no-cache' });
        if (await cachedPage(request)) continue;
        const response = await fetch(request);
        if (!response.ok || !/^text\/html\b/i.test(response.headers.get('Content-Type') || '')) continue;
        const assets = await caches.open(ASSET_CACHE);
        await Promise.all((await pageStyles(request, response)).map(async (style) => {
          if (isStylesheet(await assets.match(style.href))) return;
          const stylesheet = await fetch(style.href);
          if (stylesheet.ok && isStylesheet(stylesheet)) await assets.put(style.href, stylesheet);
        }));
        await trimCache(ASSET_CACHE, MAX_ASSETS).catch(() => {});
        await savePage(request, response);
      } catch (_) { /* Prefetch must never interfere with the foreground page. */ }
    }
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || request.headers.has('range')) return;
  if (isPrivatePath(url.pathname) || url.pathname.endsWith('/sw.js') || url.pathname.endsWith('/published-music.json')) return;

  if (request.mode === 'navigate') {
    if (url.search) return;
    // Revalidate HTML before using it: a new deployment can remove the previous CSS fingerprint.
    const network = fetch(request, { cache: 'no-cache' });
    event.waitUntil(network.then((response) => savePage(request, response.clone())).catch(() => {}));
    event.respondWith(network.catch(async () => {
      const page = await cachedPage(request).catch(() => undefined);
      const offlineURL = new URL('offline.html', self.registration.scope).href;
      return page || (await caches.match(offlineURL, { cacheName: CORE_CACHE })) || Response.error();
    }));
    return;
  }

  const isStaticAsset = /\.(?:css|js|mjs|json|woff2?|ttf|otf|svg|png|jpe?g|webp|ico)$/i.test(url.pathname);
  if (!isStaticAsset || /\.(?:mp4|webm|mov|mp3|m4a)$/i.test(url.pathname)) return;
  const refresh = fetch(request).then(async (response) => {
    const lengthHeader = response.headers.get('Content-Length');
    const isMedia = /\.(?:svg|png|jpe?g|webp|ico)$/i.test(url.pathname);
    const mediaIsSmall = lengthHeader && Number(lengthHeader) <= 5 * 1024 * 1024;
    if (response.status === 200 && response.type === 'basic' && (!isMedia || mediaIsSmall) && (!url.pathname.endsWith('.css') || isStylesheet(response))) {
      const cache = await caches.open(ASSET_CACHE);
      await cache.put(request, response.clone());
      trimCache(ASSET_CACHE, MAX_ASSETS).catch(() => {});
    }
    return response;
  });
  event.waitUntil(refresh.catch(() => {}));
  event.respondWith((async () => {
    const cache = await caches.open(ASSET_CACHE);
    const cached = await cache.match(request);
    if (cached && (!url.pathname.endsWith('.css') || isStylesheet(cached))) return cached;
    try { return await refresh; } catch (_) { return Response.error(); }
  })());
});
