// Shared by Moments and the Perception editor. Keep the text offsets for Markdown.
(function () {
  'use strict';

  function parse(value) {
    let url;
    try { url = new URL(value); } catch (_) { return; }
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port) return;
    if (/^(?:www\.)?163cn\.tv$/.test(url.hostname)) {
      if (/^\/[A-Za-z0-9_-]{1,64}\/?$/.test(url.pathname)) return {kind:'short', url:'https://163cn.tv'+url.pathname};
      return;
    }
    if (!/^(?:(?:www|y)\.)?music\.163\.com$/.test(url.hostname)) return;
    const link = url.pathname === '/' && url.hash.startsWith('#/') ? new URL(url.origin + url.hash.slice(1)) : url;
    const match = link.pathname.match(/^\/(?:m\/)?(song|album)(?:\/(\d{1,16}))?\/?$/);
    const embed = link.pathname === '/outchain/player' && link.searchParams.get('type');
    const kind = match?.[1] || (embed === '2' ? 'song' : embed === '1' ? 'album' : '');
    const id = match?.[2] || link.searchParams.get('id');
    if (kind && /^\d{1,16}$/.test(id || '')) return {kind, id, url:'https://music.163.com/'+kind+'?id='+id};
  }

  function* find(text) {
    const links = text.matchAll(/(^|[^\w@./%?&=#-])((?:https?:\/\/|\/\/)?(?:(?:www\.|y\.)?music\.163\.com|(?:www\.)?163cn\.tv)\/[-A-Za-z0-9_~./:?#@!$&*+,;=%]+)/gi);
    for (const match of links) {
      const raw = match[2];
      if (match[1] === ':' && raw.startsWith('//')) continue;
      const clean = raw.replace(/[.,!?;:]+$/, '');
      const url = /^https?:\/\//i.test(clean) ? clean : 'https:' + (clean.startsWith('//') ? '' : '//') + clean;
      const result = parse(url);
      if (result) yield {...result, start:match.index+match[1].length, length:clean.length};
    }
  }

  window.NeteaseLinks = {find};
})();
