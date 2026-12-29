// Shared rendering and local file selection only. Each page owns its upload destination.
(function () {
  'use strict';
  var siteRoot = new URL('../', document.currentScript.src);
  var reviewedMedia = window.BLOG_REVIEWED_MEDIA || {};

  function escapeHtml(value) {
    return String(value || '').replace(/[&<>'"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c];
    });
  }

  function renderMarkdown(value) {
    var html = escapeHtml(value).replace(/`([^`]+)`/g, '<code>$1</code>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    return html.split(/\n{2,}/).map(function (block) {
      return '<p>' + block.replace(/\n/g, '<br>') + '</p>';
    }).join('');
  }

  function selectFiles(input, alert, add, imagesOnly) {
    var rejected = false;
    Array.from(input.files).forEach(function (file) {
      var type = window.Admin.publicMediaType(file);
      if (!type || imagesOnly && !type.startsWith('image/') || !file.size || file.size > 25 * 1024 * 1024) { rejected = true; return; }
      add(file, type);
    });
    if (alert) {
      alert.textContent = rejected ? '部分文件无法添加：请选择支持的图片或视频，单文件不超过 25 MiB。' : '';
      alert.hidden = !rejected;
    }
  }

  function previews(selectedMedia) {
    return selectedMedia.map(function (item, index) {
      var preview = /image\/hei[cf]/.test(item.type) ? '<span class="mc-format">HEIC / HEIF</span>' : item.type.startsWith('video')
        ? '<video src="' + escapeHtml(item.preview || item.url) + '" muted playsinline preload="metadata"></video>'
        : '<img src="' + escapeHtml(item.preview || item.url) + '" alt="">';
      return '<div class="mc-media-item">' + preview +
        '<button type="button" class="mm-remove" aria-label="移除附件" data-remove-media="' + index + '">×</button></div>';
    }).join('');
  }

  function serverAttachment(url) {
    try {
      var parsed = new URL(url);
      var origin = new URL(window.BLOG_PAGES_MEDIA_ORIGIN || 'https://blog-go3.pages.dev').origin;
      if (parsed.origin !== origin || parsed.username || parsed.password || parsed.search ||
          !/^\/media\/media\/ecs\/[0-9a-f]{64}\.(?:png|webp|mp4)$/.test(parsed.pathname)) return null;
      var poster = parsed.pathname.endsWith('.mp4') && /^#poster=([0-9a-f]{64}\.webp)$/.exec(parsed.hash);
      parsed.hash = '';
      return {full: parsed.href, reviewed:true, poster: poster ? new URL(poster[1], parsed).href : ''};
    } catch (_) { return null; }
  }

  var reviewedPagesPaths;
  function mediaForDisplay(url, isPublic) {
    if (isPublic && window.Admin?.isPublicMediaUrl?.(url)) {
      return {full:url, reviewed:true, download:/\.hei[cf]$/i.test(url)};
    }
    var attachment = serverAttachment(url);
    if (attachment) return attachment;
    try {
      var parsed = new URL(url);
      if (isPublic && !parsed.username && !parsed.password && !parsed.search) {
        var entry;
        var prefix = '/storage/v1/object/public/';
        var pagesOrigin = new URL(window.BLOG_PAGES_MEDIA_ORIGIN || 'https://blog-go3.pages.dev').origin;
        if (parsed.origin === pagesOrigin) {
          if (!reviewedPagesPaths) {
            reviewedPagesPaths = new Map(Object.values(reviewedMedia).map(function (item) {
              return [decodeURIComponent(new URL(item[0], pagesOrigin).pathname), item];
            }));
          }
          entry = reviewedPagesPaths.get(decodeURIComponent(parsed.pathname));
        } else if (parsed.origin === 'https://iyquixzprfwkglaqptxj.supabase.co' && parsed.pathname.indexOf(prefix) === 0) {
          var key = decodeURIComponent(parsed.pathname.slice(prefix.length));
          entry = Object.prototype.hasOwnProperty.call(reviewedMedia, key) && reviewedMedia[key];
        }
        if (entry) return { full: new URL(entry[0], siteRoot).href + parsed.hash,
          preview: entry[1] ? new URL(entry[1], siteRoot).href : '', w: entry[2], h: entry[3], reviewed: true };
      }
    } catch (_) { /* Keep local drafts and unrecognized media unchanged. */ }
    return { full: url };
  }

  window.MomentContent = {escapeHtml,renderMarkdown,selectFiles,previews,serverAttachment,mediaForDisplay};
})();
