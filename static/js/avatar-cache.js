(function () {
  'use strict';

  // Only the confirmed account's public avatar is saved, never a session or profile.
  var cacheName = 'blog-public-avatars-v1';
  var maxAge = 7 * 24 * 60 * 60 * 1000;
  var maxBytes = 1024 * 1024;
  var pending = new Map();
  var states = new WeakMap();

  function publicAvatar(source) {
    try {
      var url = new URL(source, location.origin);
      if (url.protocol !== 'https:' || url.hash || url.username || url.password) return '';
      if (url.host === 'avatars.githubusercontent.com' && /^\/u\/\d+$/.test(url.pathname) &&
          /^(?:\?(?:[sv]=\d+)(?:&[sv]=\d+)?)?$/.test(url.search)) return url.href;
      if (!/^(?:\?v=[a-z0-9_-]{1,80})?$/i.test(url.search)) return '';
      if (((url.origin === location.origin || url.origin === window.BLOG_PAGES_MEDIA_ORIGIN) && /^\/media\/avatars\/[^/]+\//.test(url.pathname)) ||
          (typeof SUPABASE_URL !== 'undefined' && url.origin === SUPABASE_URL && /^\/storage\/v1\/object\/public\/avatars\//.test(url.pathname)) ||
          (url.origin === window.BLOG_MEDIA_ORIGIN && /^\/object\/public\/avatars\//.test(url.pathname))) return url.href;
    } catch (_) {}
    return '';
  }

  async function resolveAvatar(userId, source, url) {
    var cache, key;
    try {
      cache = await caches.open(cacheName);
      key = new URL('/.well-known/blog-avatar-cache/' + encodeURIComponent(userId), location.origin).href;
      var saved = await cache.match(key);
      if (saved && Date.now() - Number(saved.headers.get('x-avatar-saved-at')) < maxAge) {
        var savedURL = publicAvatar(saved.headers.get('x-avatar-source') || '');
        if (savedURL && (source === undefined || savedURL === url)) {
          return { source: savedURL, blob: await saved.blob() };
        }
      }
    } catch (_) { return { source: source }; }
    if (source === undefined) return { source: '' }; // Restore never sends a network request.
    if (!url) {
      await cache.delete(key).catch(function () {});
      return { source: source };
    }
    try {
      var response = await fetch(url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(4000) });
      var type = response.headers.get('content-type') || '';
      if (response.ok && /^image\/(?:avif|bmp|gif|jpeg|png|webp)\b/i.test(type) &&
          !/\b(?:no-store|private)\b/i.test(response.headers.get('cache-control') || '')) {
        var blob = await response.blob();
        if (blob.size > 0 && blob.size <= maxBytes) {
          var entry = new Response(blob, { headers: {
            'content-type': type, 'x-avatar-source': url, 'x-avatar-saved-at': String(Date.now())
          } });
          await cache.put(key, entry).catch(function () {});
          var keys = await cache.keys().catch(function () { return []; });
          await Promise.all(keys.slice(0, Math.max(0, keys.length - 8)).map(function (oldKey) {
            return cache.delete(oldKey).catch(function () {});
          }));
          return { source: url, blob: blob };
        }
      }
    } catch (_) { /* CORS, storage and network failures fall back to the normal image URL. */ }
    return { source: source };
  }

  function set(images, userId, source) {
    var url = source ? publicAvatar(source) : '';
    var key = JSON.stringify([userId, url || source, source === undefined]);
    var request;
    return Promise.all(images.filter(Boolean).map(function (img) {
      var state = states.get(img);
      if (!state) {
        state = { fallback: img.getAttribute('src') || '' };
        states.set(img, state);
      }
      function apply(result) {
        var next = result.source || state.fallback;
        if (state.source === next && state.rendered === img.getAttribute('src')) return;
        var previousBlob = state.blob;
        state.blob = result.blob ? URL.createObjectURL(result.blob) : '';
        state.source = next;
        state.rendered = state.blob || next || null;
        if (state.rendered) img.setAttribute('src', state.rendered);
        else img.removeAttribute('src');
        if (previousBlob) URL.revokeObjectURL(previousBlob);
      }
      if (state.userId !== userId) apply({ source: '' });
      state.userId = userId;
      var ticket = state.ticket = {};
      if (!userId || (source && !url)) {
        apply({ source: source });
        if (!userId || source.startsWith('blob:')) return;
      }
      if (url && state.source === url && state.rendered === img.getAttribute('src')) return;
      request = request || pending.get(key);
      if (!request) {
        request = resolveAvatar(userId, source, url).finally(function () { pending.delete(key); });
        pending.set(key, request);
      }
      return request.then(function (result) { if (state.ticket === ticket) apply(result); });
    }));
  }

  window.BlogAvatar = { set: set };
})();
