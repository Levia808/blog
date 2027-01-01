(function () {
  'use strict';

  var root = document.querySelector('.moments-wrap');
  if (!root) return;
  var momentsScriptURL = document.currentScript && document.currentScript.src;
  var siteRoot = new URL('../', momentsScriptURL || window.location.href);
  var {escapeHtml,renderMarkdown,selectFiles:publicFileSelection,serverAttachment,mediaForDisplay} = window.MomentContent;
  var activityAnimationURL = new URL('../vendor/lottie-icons/activity.json', momentsScriptURL || window.location.href).href;
  var visibilityAnimationURL = new URL('../vendor/lottie-icons/visibility.json', momentsScriptURL || window.location.href).href;

  var composer = document.getElementById('momentsComposer');
  var loginWall = document.getElementById('momentsLoginWall');
  var listEl = document.getElementById('momentsList');
  var hintEl = document.getElementById('momentsHint');
  var feedStatus = document.getElementById('momentsFeedStatus');
  var feedRetry = feedStatus.querySelector('button');
  var readOnlyFeed = document.getElementById('momentsReadOnly');
  var publicArchive = document.getElementById('momentsPublicArchive');
  var feedRestricted = false;
  var mcInput = document.getElementById('mcInput');
  var mcMediaList = document.getElementById('mcMediaList');
  var mcFileInput = document.getElementById('mcFileInput');
  var mcChooseFiles = document.getElementById('mcChooseFiles');
  var publicMediaAccept = mcChooseFiles && mcFileInput.accept;
  if (mcChooseFiles) mcChooseFiles.addEventListener('click', function () { mcFileInput.click(); });
  var mcPublishBtn = document.getElementById('mcPublishBtn');
  var mcCancelBtn = document.getElementById('mcCancelBtn');
  var mcError = document.getElementById('mcError');
  /* 发布地点 */
  var mcLocAdd = document.getElementById('mcLocAdd');
  var mcLocChip = document.getElementById('mcLocChip');
  var mcLocName = document.getElementById('mcLocName');
  var mcLocAddress = document.getElementById('mcLocAddress');
  var mcLocRemove = document.getElementById('mcLocRemove');
  var mcLocPanel = document.getElementById('mcLocPanel');
  var mcLocateBtn = document.getElementById('mcLocateBtn');
  var mcLocStatus = document.getElementById('mcLocStatus');
  var mcLocSearch = document.getElementById('mcLocSearch');
  var mcLocList = document.getElementById('mcLocList');
  var selectedLocation = null;
  var selectedMedia = [];
  var currentUser = null;
  var currentProfile = null;
  var authSyncGeneration = 0;
  var loadedMoments = [];
  var momentsLoadGeneration = 0;
  var momentsPageSize = 50;
  var momentsLoadingMore = false;
  var momentsHasMore = true;
  var historyLoadFailed = false;
  var historySentinel = document.getElementById('momentsHistorySentinel');
  var historyObserver = null;

  /* ── Threads 串文转发: 正文链接识别 → 读静态 JSON 资源 → 复刻官方 embed 卡片 (降级为链接) ──
     卡片 UI 复刻 Threads 官方 text-post-media embed: 白底 / 16px 圆角 / 头像+名字+时间 /
     正文 / 互动数 / 底部 Threads logo + 「在 Threads 查看」 */
  var threadsStorageBase = null;

  /* Threads 官方 logo (blockquote embed 同款) */
  var THREADS_LOGO = '<svg aria-label="Threads" height="32px" role="img" viewBox="0 0 192 192" width="32px" xmlns="http://www.w3.org/2000/svg"><path d="M141.537 88.9883C140.71 88.5919 139.87 88.2104 139.019 87.8451C137.537 60.5382 122.616 44.905 97.5619 44.745C97.4484 44.7443 97.3355 44.7443 97.222 44.7443C82.2364 44.7443 69.7731 51.1409 62.102 62.7807L75.881 72.2328C81.6116 63.5383 90.6052 61.6848 97.2286 61.6848C97.3051 61.6848 97.3819 61.6848 97.4576 61.6855C105.707 61.7381 111.932 64.1366 115.961 68.814C118.893 72.2193 120.854 76.925 121.825 82.8638C114.511 81.6207 106.601 81.2385 98.145 81.7233C74.3247 83.0954 59.0111 96.9879 60.0396 116.292C60.5615 126.084 65.4397 134.508 73.775 140.011C80.8224 144.663 89.899 146.938 99.3323 146.423C111.79 145.74 121.563 140.987 128.381 132.296C133.559 125.696 136.834 117.143 138.28 106.366C144.217 109.949 148.617 114.664 151.047 120.332C155.179 129.967 155.42 145.8 142.501 158.708C131.182 170.016 117.576 174.908 97.0135 175.059C74.2042 174.89 56.9538 167.575 45.7381 153.317C35.2355 139.966 29.8077 120.682 29.6052 96C29.8077 71.3178 35.2355 52.0336 45.7381 38.6827C56.9538 24.4249 74.2039 17.11 97.0132 16.9405C119.988 17.1113 137.539 24.4614 149.184 38.788C154.894 45.8136 159.199 54.6488 162.037 64.9503L178.184 60.6422C174.744 47.9622 169.331 37.0357 161.965 27.974C147.036 9.60668 125.202 0.195148 97.0695 0H96.9569C68.8816 0.19447 47.2921 9.6418 32.7883 28.0793C19.8819 44.4864 13.2244 67.3157 13.0007 95.9325L13 96L13.0007 96.0675C13.2244 124.684 19.8819 147.514 32.7883 163.921C47.2921 182.358 68.8816 191.806 96.9569 192H97.0695C122.03 191.827 139.624 185.292 154.118 170.811C173.081 151.866 172.51 128.119 166.26 113.541C161.776 103.087 153.227 94.5962 141.537 88.9883ZM98.4405 129.507C88.0005 130.095 77.1544 125.409 76.6196 115.372C76.2232 107.93 81.9158 99.626 99.0812 98.6368C101.047 98.5234 102.976 98.468 104.871 98.468C111.106 98.468 116.939 99.0737 122.242 100.233C120.264 124.935 108.662 128.946 98.4405 129.507Z"/></svg>';

  function threadsInfo(url) {
    var u = String(url || '').replace(/[.。]$/, '').trim();
    var m = u.match(/threads\.(?:net|com)\/@([^/]+)\/post\/([A-Za-z0-9_-]+)/i);
    return m ? { url: u, handle: m[1], id: m[2] } : null;
  }

  function createThreadsCard(url) {
    var info = threadsInfo(url);
    if (!info) return null;
    var card = document.createElement('a');
    card.className = 'threads-card th-embed';
    card.href = info.url;
    card.target = '_blank';
    card.rel = 'noopener noreferrer';
    /* 加载态: 复刻官方 embed 未渲染时的外观 (logo + 在 Threads 查看) */
    card.innerHTML =
      '<span class="th-foot th-loading">' +
      THREADS_LOGO +
      '<span class="th-foot-text">在 Threads 查看</span></span>';
    loadThreadsData(card, info);
    return card;
  }

  function loadThreadsData(card, info) {
    var base = threadsStorageBase;
    if (!base) {
      try {
        base = window.BlogStorage.from('threads-reposts').getPublicUrl('x.json').data.publicUrl.replace('/x.json', '');
      } catch (e) { base = ''; }
      threadsStorageBase = base;
    }
    var jsonUrl = (base ? base + '/' : '') + info.id + '.json';
    var attempts = 0;
    function fetchJson() {
      return fetch(jsonUrl).then(function (r) {
        if (!r.ok) throw new Error('no resource');
        return r.json();
      });
    }
    function finish(data) { renderThreadsCard(card, data); }
    function fallback() {
      /* 降级: 保留链接文本 */
      var fb = document.createElement('span');
      fb.className = 'th-fallback mono';
      fb.textContent = 'Threads 串文 · ' + info.handle;
      card.replaceWith(fb);
    }
    fetchJson().then(finish).catch(function () {
      if (window.BLOG_PRIVATE_MEDIA_ONLY) { fallback(); return; }
      /* 资源缺失: 本机 Cookie 桥可达时自动爬取 (无需手动), 完成后轮询渲染 */
      fetch('http://localhost:8788/api/status', { cache: 'no-store' })
        .then(function (r) { return r.json(); })
        .catch(function () { return null; })
        .then(function (s) {
          if (!s || !s.chrome) { fallback(); return; }
          return fetch('http://localhost:8788/api/fetch?url=' + encodeURIComponent(info.url), { cache: 'no-store' })
            .then(function (r) { return r.json(); })
            .then(function (d) {
              if (!d || !d.ok) throw new Error((d && d.error) || '抓取失败');
              return window.blogSupabase.functions.invoke('threads-fetch', { body: { json: d.data } });
            })
            .then(function (res) {
              if (res && res.error) throw res.error;
              /* 爬取完成: 轮询资源直到可读 */
              return new Promise(function (resolve, reject) {
                (function poll() {
                  fetchJson().then(finish).then(resolve).catch(function () {
                    attempts++;
                    if (attempts < 10) setTimeout(poll, 2000);
                    else reject(new Error('timeout'));
                  });
                })();
              });
            });
        })
        .catch(function () { fallback(); });
    });
  }

  /* 悬停串文卡片: 禁用浏览器历史手势 (双指左右滑) — 但保留轮播图片的左右浏览手势 */
  document.addEventListener('wheel', function (e) {
    if (e.target.closest('.threads-card')) {
      var wrap = e.target.closest('.th-media-wrap');
      if (wrap) {
        var mediaEl = wrap.querySelector('.th-media');
        if (mediaEl && threadsPageCount(mediaEl) > 1 && Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
          e.preventDefault();
          var now = Date.now();
          if (now - (Number(mediaEl.dataset.wheelAt) || 0) > 320) {
            mediaEl.dataset.wheelAt = String(now);
            scrollThreadsMedia(wrap, e.deltaX > 0 ? 1 : -1);
          }
          return;
        }
      }
      /* 卡片其他区域: 横向手势是浏览器历史手势 → 禁用 */
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) e.preventDefault();
    }
  }, { passive: false });

  /* Threads CDN 缩略参数 → 原图: 移除 width/height 尺寸限制 (保留编码参数, 避免 403) */
  function originalImageUrl(url) {
    var u = String(url || '');
    if (u.indexOf('width=') < 0 && u.indexOf('height=') < 0) return u;
    return u.replace(/&?(?:width|height|_nc_?[a-z]*|resize)[^&]*/gi, '');
  }

  // Decode a Threads preview only when its video approaches the viewport.
  var threadsVideoObserver = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries, observer) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      observer.unobserve(entry.target);
      if (entry.target.isConnected) entry.target.preload = 'auto';
    });
  }, { rootMargin: '240px 0px' }) : null;

  function unobserveThreadsVideos(card) {
    if (threadsVideoObserver) card.querySelectorAll('.th-media-item video').forEach(function (video) {
      threadsVideoObserver.unobserve(video);
    });
  }

  function renderThreadsCard(card, d) {
    if (!card.isConnected) return;
    var author = d.display_name || d.author || 'unknown';
    var handle = d.handle || ('@' + String(d.author || ''));
    var timeHtml = d.time
      ? '<span class="th-time">' + escapeHtml(d.time) + '</span>'
      : '';
    var avatarHtml = d.avatar
      ? '<img class="th-avatar-img" src="' + escapeHtml(d.avatar) + '" alt="" loading="lazy" decoding="async" onerror="this.remove()">'
      : '';
    var mediaList = d.media || [];
    /* 分页: 图片/视频统一两两一页 (一视窗两张) */
    var pages = [];
    var cur = [];
    mediaList.forEach(function (m) {
      cur.push(m);
      if (cur.length === 2) { pages.push(cur); cur = []; }
    });
    if (cur.length) pages.push(cur);
    var media = pages.map(function (pg) {
      return '<span class="th-pair">' + pg.map(function (m) {
        if (m.type === 'video') {
          /* 视频: 与图片卡片保持同一预览视觉; 悬停静音预览, 点击可播放/暂停 */
          return '<span class="th-media-item is-video">' +
            '<video src="' + escapeHtml(m.url) + '" muted playsinline preload="none" data-orig="' + escapeHtml(m.url) + '" data-ratio-w="' + (Number(m.width) || 0) + '" data-ratio-h="' + (Number(m.height) || 0) + '"></video>' +
            '<button type="button" class="th-video-play" aria-label="播放"><span class="th-video-icon"></span></button>' +
            '</span>';
        }
        /* 图片: 优先预览图 (低分辨率, 载入快), data-orig 存原图供放大查看; 宽高比备用数据 */
        var orig = originalImageUrl(m.url);
        var disp = m.preview || orig;
        return '<span class="th-media-item"><img src="' + escapeHtml(disp) + '" data-orig="' + escapeHtml(orig) + '" alt="" loading="lazy" decoding="async" data-ratio-w="' + (Number(m.width) || 0) + '" data-ratio-h="' + (Number(m.height) || 0) + '"></span>';
      }).join('') + '</span>';
    }).join('');
    var multi = mediaList.length > 1;
    var mediaHtml = '';
    if (media) {
      mediaHtml =
        '<span class="th-media-wrap">' +
          '<span class="th-media' + (multi ? ' is-carousel' : '') + '">' + media + '</span>' +
          (multi
            ? '<button type="button" class="th-prev" aria-label="上一张">‹</button>' +
              '<button type="button" class="th-next" aria-label="下一张">›</button>' +
              '<span class="th-dots">' + pages.map(function (_, i) {
                return '<i class="' + (i === 0 ? 'on' : '') + '" data-i="' + i + '"></i>';
              }).join('') + '</span>'
            : '') +
        '</span>';
    }
    card.innerHTML =
      '<span class="th-body">' +
        '<span class="th-author">' +
          '<span class="th-avatar">' + avatarHtml + '<span class="th-avatar-fb">' + escapeHtml(String(author).slice(0, 1).toUpperCase()) + '</span></span>' +
          '<span class="th-author-meta">' +
            '<span class="th-aname">' + escapeHtml(author) + '</span>' +
            '<span class="th-meta-line">' + escapeHtml(handle) + (timeHtml ? ' · ' + timeHtml : '') + '</span>' +
          '</span>' +
        '</span>' +
        '<span class="th-post">' + escapeHtml(d.text || '') + '</span>' +
        (d.text ? '<button type="button" class="th-translate">翻译</button>' : '') +
        mediaHtml +
      '</span>' +
      '<span class="th-foot">' +
        THREADS_LOGO +
        '<span class="th-foot-text">在 Threads 查看</span>' +
      '</span>';
    card.style.opacity = '0';
    card.style.transform = 'translateY(8px)';
    card.style.transition = 'opacity 0.4s cubic-bezier(.16,1,.3,1), transform 0.4s cubic-bezier(.16,1,.3,1)';
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        card.style.opacity = '1';
        card.style.transform = 'none';
        layoutThreadsMedia(card);
        if (threadsVideoObserver && card.isConnected) card.querySelectorAll('.th-media-item video').forEach(function (video) {
          threadsVideoObserver.observe(video);
        });
        var thWrap = card.querySelector('.th-media-wrap');
        if (thWrap) syncThreadsNav(thWrap);
        /* 容器宽度可能未稳定 (动画/懒布局): 延迟再排一次 */
        setTimeout(function () { layoutThreadsMedia(card); syncThreadsNav(thWrap); }, 300);
      });
    });
  }

  /* 串文卡片媒体: 统一高度布局 (Google Photos 同款)
     多图分页 (一页两张并排), 全部图片统一一个合适高度:
     按最宽的一页计算 h = (W - gap) / max(页内宽高比之和), 限幅 [180, 520],
     比例不一致时大图自动缩小, 页内居中, 不裁切无灰边 */
  var threadsMediaGap = 8;
  var threadsResizeTimer = null;

  function layoutThreadsMedia(card) {
    var media = card && card.querySelector('.th-media');
    if (!media || !media.classList.contains('is-carousel')) return;
    var W = media.clientWidth;
    if (!W) return;
    var pages = Array.prototype.slice.call(media.children);
    var maxSum = 0;
    pages.forEach(function (page) {
      var imgs = page.querySelectorAll('.th-media-item img, .th-media-item video');
      if (!imgs.length) return;
      var sum = 0;
      Array.prototype.forEach.call(imgs, function (img) { sum += threadsImageRatio(img); });
      maxSum = Math.max(maxSum, sum);
    });
    if (!maxSum) return;
    var h = Math.round((W - threadsMediaGap) / maxSum);
    h = Math.max(180, Math.min(520, h));
    media.style.setProperty('--th-media-h', h + 'px');
    pages.forEach(function (page) {
      var items = Array.prototype.slice.call(page.querySelectorAll('.th-media-item'));
      items.forEach(function (item) {
        var child = item.querySelector('img, video');
        var ratio = threadsImageRatio(child);
        var width = Math.max(1, Math.round(h * ratio));
        item.style.width = width + 'px';
        item.style.height = h + 'px';
      });
    });
  }

  function threadsImageRatio(img) {
    if (img && img.naturalWidth > 0) return img.naturalWidth / img.naturalHeight;
    if (img && img.videoWidth > 0) return img.videoWidth / img.videoHeight;
    var w = parseFloat(img && img.dataset ? (img.dataset.ratioW || '') : '') || 0;
    var h = parseFloat(img && img.dataset ? (img.dataset.ratioH || '') : '') || 0;
    if (w && h) return w / h;
    return 1;
  }

  function layoutAllThreadsMedia() {
    listEl.querySelectorAll('.threads-card').forEach(function (card) { layoutThreadsMedia(card); });
  }

  window.addEventListener('resize', function () {
    if (threadsResizeTimer) clearTimeout(threadsResizeTimer);
    threadsResizeTimer = setTimeout(layoutAllThreadsMedia, 150);
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stopThreadsPreviewVideos();
  });

  /* 串文卡片交互: 仅页脚「在 Threads 查看」跳转, 其余点击不跳转 (图片放大/翻译/轮播) */
  document.addEventListener('click', function (e) {
    var card = e.target.closest('.threads-card');
    if (card && !e.target.closest('.th-foot')) e.preventDefault();
  }, true);

  var threadsViewer = null;
  var threadsViewerItems = [];
  var threadsViewerIndex = 0;

  function closeThreadsViewer() {
    if (!threadsViewer) return;
    var oldVideo = threadsViewer.querySelector('.thv-video');
    if (oldVideo) { oldVideo.pause(); oldVideo.removeAttribute('src'); oldVideo.load(); }
    threadsViewer.remove();
    threadsViewer = null;
    threadsViewerItems = [];
    threadsViewerIndex = 0;
    document.documentElement.classList.remove('th-viewer-open');
  }

  function stopThreadsPreviewVideos(except) {
    listEl.querySelectorAll('.threads-card .th-media-item.is-video video').forEach(function (video) {
      if (video === except) return;
      video.pause();
      video.muted = true;
      video.dataset.hoverPreview = '';
      var item = video.closest('.th-media-item');
      if (item) item.classList.remove('is-previewing');
      var button = item && item.querySelector('.th-video-play');
      if (button) button.classList.remove('is-playing');
    });
  }

  function renderThreadsViewer() {
    if (!threadsViewer) return;
    var stage = threadsViewer.querySelector('.thv-stage');
    var count = threadsViewer.querySelector('.thv-count');
    var prev = threadsViewer.querySelector('.thv-prev');
    var next = threadsViewer.querySelector('.thv-next');
    var item = threadsViewerItems[threadsViewerIndex];
    if (!stage || !item) return;
    if (item.type === 'video') {
      stage.innerHTML = '<video class="thv-video" src="' + escapeHtml(item.url) + '" controls autoplay muted playsinline></video>';
      var v = stage.querySelector('video');
      if (v && typeof v.play === 'function') v.play().catch(function () {});
    } else {
      stage.innerHTML = '<img class="thv-img" src="' + escapeHtml(item.url) + '" alt="">';
    }
    if (count) count.textContent = (threadsViewerIndex + 1) + ' / ' + threadsViewerItems.length;
    if (prev) prev.disabled = threadsViewerIndex <= 0;
    if (next) next.disabled = threadsViewerIndex >= threadsViewerItems.length - 1;
  }

  function moveThreadsViewer(dir) {
    if (!threadsViewerItems.length) return;
    var next = Math.max(0, Math.min(threadsViewerItems.length - 1, threadsViewerIndex + dir));
    if (next === threadsViewerIndex) return;
    threadsViewerIndex = next;
    renderThreadsViewer();
  }

  function ensureThreadsViewer() {
    if (threadsViewer) return threadsViewer;
    threadsViewer = document.createElement('div');
    threadsViewer.className = 'th-viewer';
    threadsViewer.innerHTML =
      '<button type="button" class="thv-close" aria-label="关闭">×</button>' +
      '<button type="button" class="thv-prev" aria-label="上一个">‹</button>' +
      '<div class="thv-stage"></div>' +
      '<button type="button" class="thv-next" aria-label="下一个">›</button>' +
      '<div class="thv-count"></div>';
    threadsViewer.addEventListener('click', function (e) {
      if (e.target === threadsViewer || e.target.closest('.thv-close')) { closeThreadsViewer(); return; }
      if (e.target.closest('.thv-prev')) { moveThreadsViewer(-1); return; }
      if (e.target.closest('.thv-next')) { moveThreadsViewer(1); return; }
    });
    var sx = 0;
    var sy = 0;
    threadsViewer.addEventListener('touchstart', function (e) {
      if (!e.touches || !e.touches.length) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
    }, { passive: true });
    threadsViewer.addEventListener('touchend', function (e) {
      var t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      var dx = t.clientX - sx;
      var dy = t.clientY - sy;
      if (Math.abs(dx) < 42 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      moveThreadsViewer(dx < 0 ? 1 : -1);
    }, { passive: true });
    document.body.appendChild(threadsViewer);
    document.documentElement.classList.add('th-viewer-open');
    return threadsViewer;
  }

  document.addEventListener('keydown', function (e) {
    if (!threadsViewer) return;
    if (e.key === 'Escape') { e.preventDefault(); closeThreadsViewer(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); moveThreadsViewer(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); moveThreadsViewer(1); }
  });

  /* 串文卡片媒体: 点击放大查看原图/视频 (独立查看器, 避免 GLightbox 本地视频兼容问题) */
  function openThreadsLightbox(mediaEl) {
    var card = mediaEl.closest('.threads-card');
    if (!card) return;
    var nodes = Array.prototype.slice.call(card.querySelectorAll('.th-media-item img, .th-media-item video'));
    threadsViewerItems = nodes.map(function (node) {
      var url = node.dataset.orig || node.currentSrc || node.src;
      return { url: url, type: node.tagName === 'VIDEO' ? 'video' : 'image' };
    });
    if (!threadsViewerItems.length) return;
    stopThreadsPreviewVideos();
    threadsViewerIndex = Math.max(0, nodes.indexOf(mediaEl));
    ensureThreadsViewer();
    renderThreadsViewer();
  }

  /* 串文卡片翻译: 点「翻译」→ 正文译成中文, 再点切回原文 (复用免费翻译端点) */
  var TRANS_API = 'https://translate.googleapis.com/translate_a/single?client=gtx&dt=t';
  var transCache = {};
  var transPending = {};

  function translateTo(text, target) {
    if (!text || transCache[text] === target + ':' || transPending[text + target]) {
      return Promise.resolve(transCache[text] === target + ':' ? transCache[text] : text);
    }
    if (transCache[text] === target + ':' + text) return Promise.resolve(text);
    transPending[text + target] = true;
    var ctrl = window.AbortController ? new window.AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 6000) : null;
    return fetch(TRANS_API + '&sl=auto&tl=' + target + '&q=' + encodeURIComponent(text), ctrl ? { signal: ctrl.signal } : {})
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (d) {
        var out = '';
        var segs = d && d[0];
        if (segs) segs.forEach(function (s) { if (s && s[0]) out += s[0]; });
        out = (out || text).trim();
        if (!out) out = text;
        transCache[text] = target + ':' + out;
        return out;
      })
      .catch(function () { return text; })
      .finally(function () {
        delete transPending[text + target];
        if (timer) clearTimeout(timer);
      });
  }

  document.addEventListener('click', function (e) {
    var trBtn = e.target.closest('.th-translate');
    if (!trBtn) return;
    e.preventDefault();
    e.stopPropagation();
    var card = trBtn.closest('.threads-card');
    var postEl = card && card.querySelector('.th-post');
    if (!card || !postEl) return;
    if (card.dataset.thOrig !== undefined) {
      postEl.textContent = card.dataset.thOrig;
      delete card.dataset.thOrig;
      trBtn.textContent = '翻译';
      return;
    }
    var text = postEl.textContent;
    if (!text) return;
    trBtn.textContent = '翻译中…';
    trBtn.disabled = true;
    translateTo(text, 'zh-CN').then(function (zh) {
      if (zh && zh !== text) {
        card.dataset.thOrig = text;
        postEl.textContent = zh;
        trBtn.textContent = '原文';
      } else {
        trBtn.textContent = '翻译';
      }
    }).finally(function () { trBtn.disabled = false; });
  });

  /* 串文卡片轮播: 左右箭头 + 可点圆点 + 键盘方向键 (Threads 官网同款滑动交互)
     边界状态: 首/末页禁用对应箭头 (视觉反馈 + 不可点), 圆点可点跳转对应页 */
  function threadsPageCount(mediaEl) {
    return mediaEl ? mediaEl.children.length : 0;
  }

  function threadsCurrentPage(mediaEl) {
    if (!mediaEl) return 0;
    var page = parseInt(mediaEl.dataset.page || '0', 10);
    if (!isFinite(page)) page = 0;
    return Math.max(0, Math.min(threadsPageCount(mediaEl) - 1, page));
  }

  function scrollThreadsMediaTo(wrap, index) {
    var mediaEl = wrap && wrap.querySelector('.th-media');
    if (!mediaEl) return;
    var count = threadsPageCount(mediaEl);
    if (index < 0) index = 0;
    if (index > count - 1) index = count - 1;
    stopThreadsPreviewVideos();
    mediaEl.dataset.page = String(index);
    mediaEl.style.setProperty('--th-page-x', (-index * 100) + '%');
    syncThreadsNav(wrap);
  }

  function scrollThreadsMedia(wrap, dir) {
    var mediaEl = wrap && wrap.querySelector('.th-media');
    if (!mediaEl) return;
    scrollThreadsMediaTo(wrap, threadsCurrentPage(mediaEl) + dir);
  }

  function syncThreadsNav(wrap) {
    var mediaEl = wrap && wrap.querySelector('.th-media');
    if (!mediaEl) return;
    var idx = threadsCurrentPage(mediaEl);
    var last = Math.max(0, threadsPageCount(mediaEl) - 1);
    var dots = wrap.querySelector('.th-dots');
    if (dots) {
      Array.prototype.forEach.call(dots.children, function (dot, i) {
        dot.classList.toggle('on', i === idx);
      });
    }
    var prev = wrap.querySelector('.th-prev');
    var next = wrap.querySelector('.th-next');
    if (prev) prev.disabled = idx <= 0;
    if (next) next.disabled = idx >= last;
  }

  function setThreadsVideoPosterState(video) {
    if (!video) return;
    video.pause();
    video.loop = false;
    video.muted = true;
    video.dataset.hoverPreview = '';
    video.dataset.manualPlaying = '';
    try { video.currentTime = 0.001; } catch (_) {}
    var item = video.closest('.th-media-item');
    var btn = item && item.querySelector('.th-video-play');
    if (item) item.classList.remove('is-previewing', 'is-manual-playing');
    if (btn) { btn.classList.remove('is-playing'); btn.setAttribute('aria-label', '播放'); }
  }

  function startThreadsVideoHoverPreview(video) {
    if (!video || video.dataset.manualPlaying === '1') return;
    var item = video.closest('.th-media-item');
    var btn = item && item.querySelector('.th-video-play');
    var hoverToken = String((Number(video.dataset.hoverToken) || 0) + 1);
    video.dataset.hoverToken = hoverToken;
    video.dataset.hoverPreview = '1';
    video.muted = true;
    video.loop = true;
    video.play().then(function () {
      if (video.dataset.hoverToken !== hoverToken || video.dataset.hoverPreview !== '1') {
        setThreadsVideoPosterState(video);
        return;
      }
      if (item) item.classList.add('is-previewing');
      if (btn) { btn.classList.add('is-playing'); btn.setAttribute('aria-label', '暂停'); }
    }).catch(function () {
      setThreadsVideoPosterState(video);
    });
  }

  listEl.addEventListener('mouseover', function (e) {
    var item = e.target.closest && e.target.closest('.threads-card .th-media-item.is-video');
    if (!item || (e.relatedTarget && item.contains(e.relatedTarget))) return;
    startThreadsVideoHoverPreview(item.querySelector('video'));
  });

  listEl.addEventListener('mouseout', function (e) {
    var item = e.target.closest && e.target.closest('.threads-card .th-media-item.is-video');
    if (!item || (e.relatedTarget && item.contains(e.relatedTarget))) return;
    setThreadsVideoPosterState(item.querySelector('video'));
  });

  document.addEventListener('click', function (e) {
    var wrap = e.target.closest && e.target.closest('.th-media-wrap');
    if (!wrap) return;
    var prevBtn = e.target.closest('.th-prev');
    if (prevBtn) { e.preventDefault(); e.stopPropagation(); scrollThreadsMedia(wrap, -1); return; }
    var nextBtn = e.target.closest('.th-next');
    if (nextBtn) { e.preventDefault(); e.stopPropagation(); scrollThreadsMedia(wrap, 1); return; }
    var dot = e.target.closest('.th-dots i');
    if (dot) {
      e.preventDefault(); e.stopPropagation();
      scrollThreadsMediaTo(wrap, Array.prototype.indexOf.call(dot.parentNode.children, dot));
      return;
    }
    /* 图片/视频统一点击放大查看; 视频播放仅作为 hover 静音预览存在 */
    var mediaItem = e.target.closest('.threads-card .th-media-item');
    if (mediaItem) {
      e.preventDefault(); e.stopPropagation();
      var node = mediaItem.querySelector('img, video');
      if (node && node.tagName === 'VIDEO') setThreadsVideoPosterState(node);
      if (node) openThreadsLightbox(node);
      return;
    }
  });

  /* 视频加载失败兜底: 显示提示并移除播放按钮 */
  listEl.addEventListener('error', function (e) {
    var v = e.target;
    if (v && v.tagName === 'VIDEO' && v.closest('.th-media-item.is-video')) {
      var item = v.closest('.th-media-item');
      var btn = item && item.querySelector('.th-video-play');
      if (btn) btn.remove();
      var fb = document.createElement('div');
      fb.className = 'th-video-fallback';
      fb.textContent = '视频暂不可用';
      if (item) item.appendChild(fb);
    }
  }, true);

  document.addEventListener('scroll', function (e) {
    var wrap = e.target && e.target.closest && e.target.closest('.th-media-wrap');
    if (wrap) syncThreadsNav(wrap);
  }, true);

  var threadsTouch = null;
  document.addEventListener('touchstart', function (e) {
    var wrap = e.target.closest && e.target.closest('.threads-card .th-media-wrap');
    if (!wrap) return;
    var mediaEl = wrap.querySelector('.th-media');
    if (!mediaEl || threadsPageCount(mediaEl) <= 1 || !e.touches || e.touches.length !== 1) return;
    threadsTouch = { wrap: wrap, x: e.touches[0].clientX, y: e.touches[0].clientY };
  }, { passive: true });

  document.addEventListener('touchend', function (e) {
    if (!threadsTouch) return;
    var changed = e.changedTouches && e.changedTouches[0];
    if (!changed || (e.touches && e.touches.length)) { threadsTouch = null; return; }
    var dx = changed.clientX - threadsTouch.x;
    var dy = changed.clientY - threadsTouch.y;
    var wrap = threadsTouch.wrap;
    threadsTouch = null;
    if (Math.abs(dx) < 36 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    scrollThreadsMedia(wrap, dx < 0 ? 1 : -1);
  }, { passive: true });

  /* 键盘: 焦点在串文卡片上时, 左右方向键翻页 (与箭头一致, 提升可访问性) */
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    var card = e.target.closest && e.target.closest('.threads-card');
    if (!card) return;
    var wrap = card.querySelector('.th-media-wrap');
    var mediaEl = wrap && wrap.querySelector('.th-media');
    if (!mediaEl || threadsPageCount(mediaEl) <= 1) return;
    e.preventDefault();
    scrollThreadsMedia(wrap, e.key === 'ArrowRight' ? 1 : -1);
  });

  /* ── 发布地点: Photon / OpenStreetMap (开源地理编码, 支持联想与中文地点) ── */
  var LOC_API = 'https://photon.komoot.io';
  var locSearchRequestId = 0;
  function locRequest(url, timeout) {
    var ctrl = window.AbortController ? new window.AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeout || 8000) : null;
    var options = ctrl ? { signal: ctrl.signal } : {};
    return fetch(url, options).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).catch(function (e) {
      if (ctrl && e && e.name === 'AbortError') throw new Error('timeout');
      throw e;
    }).finally(function () { if (timer) clearTimeout(timer); });
  }

  function hasHan(text) { return /[\u3400-\u9fff]/.test(text); }

  function placeLabel(p) {
    var parts = [];
    var street = [p.housenumber, p.street].filter(Boolean).join(' ');
    [p.name || street, p.suburb, p.district, p.city, p.county, p.state, p.country].forEach(function (part) {
      if (part && parts.indexOf(part) < 0) parts.push(part);
    });
    return parts.join(' · ');
  }

  function locFromFeature(f) {
    var g = f && f.geometry && f.geometry.coordinates;
    var props = (f && f.properties) || {};
    if (!g || g.length < 2 || !Number.isFinite(Number(g[0])) || !Number.isFinite(Number(g[1]))) return null;
    return { name: placeLabel(props), lat: Number(g[1]), lng: Number(g[0]) };
  }

  function dedupeLocations(items) {
    var seen = new Map();
    return (items || []).filter(function (it) {
      if (!it || !it.name || !Number.isFinite(Number(it.lat)) || !Number.isFinite(Number(it.lng))) return false;
      var key = [it.name,it.address].join('|').normalize('NFKC').toLowerCase().replace(/\s+/g, '');
      var matches = seen.get(key) || [];
      if (matches.some(function (place) { return distanceFrom(it,place) < (it.address ? 50 : 12); })) return false;
      matches.push(it);
      seen.set(key,matches);
      return true;
    });
  }

  function photonSearch(q, restrictChina, locGps) {
    var params = new URLSearchParams();
    params.set('q', q);
    params.set('limit', '10');
    params.set('lang', 'zh');
    if (restrictChina) {
      ['CN', 'HK', 'MO'].forEach(function (code) { params.append('countrycode', code); });
    }
    /* GPS 会提升附近结果，但不限制用户搜索其他城市的能力。 */
    var gpsIsChina = locGps && locGps.lng >= 73 && locGps.lng <= 135.5 && locGps.lat >= 17 && locGps.lat <= 54.5;
    if (locGps && Number.isFinite(locGps.lat) && Number.isFinite(locGps.lng) && (!restrictChina || gpsIsChina)) {
      params.set('lat', String(locGps.lat));
      params.set('lon', String(locGps.lng));
      params.set('zoom', '12');
      params.set('location_bias_scale', '0.2');
    }
    return locRequest(LOC_API + '/api/?' + params.toString()).then(function (data) {
      return dedupeLocations(((data && data.features) || []).map(locFromFeature).filter(Boolean));
    });
  }

  function locSearch(q, gps) {
    var chinaQuery = hasHan(q);
    return photonSearch(q, chinaQuery, gps).then(function (items) {
      if (items.length || !chinaQuery) return items;
      /* 中国范围内 OSM POI 覆盖有限时，放宽国家过滤，保留可用的匹配项。 */
      return photonSearch(q, false, gps);
    });
  }

  function locFeatureCollection(data) {
    return { features: dedupeLocations(((data && data.features) || []).map(locFromFeature).filter(Boolean)) };
  }

  function distanceFrom(point, origin) {
    var rad = Math.PI / 180;
    var x = (point.lng - origin.lng) * Math.cos(origin.lat * rad);
    return Math.round(Math.hypot(x, point.lat - origin.lat) * 111195);
  }

  function siteContains(site, point) {
    // OSM campuses may have a named outline and buildings labelled only “A楼”.
    var ring = site.geometry;
    var box = site.bounds;
    if (!box || point.lat < box.minlat || point.lat > box.maxlat ||
        point.lon < box.minlon || point.lon > box.maxlon) return false;
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var a = ring[i], b = ring[j];
      if ((a.lat > point.lat) !== (b.lat > point.lat) &&
          point.lon < (b.lon - a.lon) * (point.lat - a.lat) / (b.lat - a.lat) + a.lon) inside = !inside;
    }
    return inside;
  }

  function osmName(tags) {
    return tags['official_name:zh'] || tags['name:zh-Hans'] || tags['name:zh'] || tags.official_name || tags.name;
  }

  function osmAddress(tags) {
    var number = tags['addr:housenumber'] || '';
    var street = tags['addr:street'] || '';
    if (hasHan(street) && /^\d+$/.test(number)) number += '号';
    var parts = [tags['addr:province'], tags['addr:city'], tags['addr:district'], tags['addr:suburb'], street, number].filter(Boolean);
    return tags['addr:full'] || Array.from(new Set(parts)).join(parts.some(hasHan) ? '' : ' ');
  }

  function nearbyItems(elements, origin) {
    var sites = elements.filter(function (el) {
      return el.geometry && el.nodes && el.nodes[0] === el.nodes[el.nodes.length - 1];
    });
    var items = elements.map(function (entry) {
      var box = entry.bounds;
      var point = entry.center || (box ? {lat:(box.minlat + box.maxlat)/2, lon:(box.minlon + box.maxlon)/2} : entry);
      var props = entry.tags || {};
      var site = sites.find(function (s) { return s !== entry && siteContains(s,point); });
      var parent = site ? osmName(site.tags) : props['addr:housename'];
      var name = osmName(props);
      if (parent && name && !name.includes(parent) && !parent.includes(name)) name = parent + ' · ' + name;
      var item = {
        name:name, lat:point.lat, lng:point.lon,
        address:osmAddress(props) || (site && osmAddress(site.tags)),
        aliases:[props.name, props['name:en'], props.alt_name].filter(Boolean).join(' ')
      };
      item.distance = distanceFrom(item,origin);
      return item;
    }).filter(function (item) { return item.distance <= 1200; });
    items.sort(function (a,b) { return a.distance - b.distance; });
    return dedupeLocations(items);
  }

  function locNearby(lat, lng) {
    var tags = 'building|amenity|shop|tourism|office|leisure|public_transport|railway|historic|place|healthcare|sport|craft|landuse|man_made';
    var query = '[out:json][timeout:10];nwr(around:1200,' + lat.toFixed(4) + ',' + lng.toFixed(4) +
      ')["name"][~"^(' + tags + ')$"~"."]->.poi;' +
      'way.poi["amenity"~"^(school|college|university|hospital|kindergarten)$"]->.sites;' +
      '(.poi; - .sites;);out tags center 1200;.sites out geom 60;';
    return locRequest('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(query), 14000).then(function (data) {
      if (!Array.isArray(data.elements) || (data.remark && !data.elements.length)) throw new Error('Nearby unavailable');
      return {features:nearbyItems(data.elements,{lat:lat,lng:lng})};
    });
  }

  // Only explicit submissions contact Nominatim. Never send keystrokes or GPS here.
  var placeQueries = new Map();
  var lastPlaceRequest = 0;
  function searchMap(query) {
    if (placeQueries.has(query)) return placeQueries.get(query);
    if (Date.now() - lastPlaceRequest < 1100) return Promise.reject(new Error('rate'));
    lastPlaceRequest = Date.now();
    var params = new URLSearchParams({format:'jsonv2',limit:'10','accept-language':'zh-CN',q:query});
    var pending = locRequest('https://nominatim.openstreetmap.org/search?' + params).then(function (data) {
      return dedupeLocations(data.map(function (item) {
        var address = item.display_name || '';
        if (item.name && address.startsWith(item.name + ', ')) address = address.slice(item.name.length + 2);
        return {name:item.name || item.display_name, address:address, lat:Number(item.lat), lng:Number(item.lon)};
      }));
    }).catch(function (error) {
      placeQueries.delete(query);
      throw error;
    });
    if (placeQueries.size >= 24) placeQueries.delete(placeQueries.keys().next().value);
    placeQueries.set(query, pending);
    return pending;
  }

  function locReverse(lat, lng) {
    return locRequest(LOC_API + '/reverse?lat=' + encodeURIComponent(lat) + '&lon=' + encodeURIComponent(lng) + '&lang=zh')
      .then(locFeatureCollection);
  }

  function locationListHtml(items, note, query) {
    var rows = (items || []).map(function (it) {
      return '<button type="button" class="mlp-item" data-loc-lat="' + it.lat + '" data-loc-lng="' + it.lng + '" data-loc-name="' + escapeHtml(it.name) + '">' +
        '<span class="mlp-item-ico" aria-hidden="true">📍</span>' +
        '<span class="mlp-item-main">' + escapeHtml(it.name) + '</span>' +
        '</button>';
    });
    if (!items || !items.length) rows.push('<div class="mlp-empty">' + escapeHtml(note || '未找到相关地点') + '</div>');
    if (query) rows.push('<button type="button" class="mlp-item mlp-custom" data-loc-custom="1" data-loc-name="' + escapeHtml(query) + '">' +
      '<span class="mlp-item-ico" aria-hidden="true">✎</span>' +
      '<span class="mlp-item-main">没找到？使用自定义文本「' + escapeHtml(query) + '」</span></button>');
    return rows.join('');
  }

  var nearbyPlaces = [];
  var nearbyStatus = '';
  var nearbyRequest = 0;
  var nearbyUpdated = 0;
  var mapQuery = '';
  var mcLocSubmit = document.getElementById('mcLocSubmit');
  var placeContent = mcLocPanel.querySelector('.mc-place-content');

  function measureLocations() {
    if (!mcLocPanel.inert) mcLocPanel.style.setProperty('--places-height', placeContent.offsetHeight + 'px');
  }
  new ResizeObserver(measureLocations).observe(placeContent);
  var selection = mcLocName.parentElement;
  function measureSelection() {
    mcLocChip.style.setProperty('--selection-height', Math.max(44,selection.offsetHeight) + 'px');
  }
  new ResizeObserver(measureSelection).observe(selection);

  // When the keyboard leaves little room, keep the search and first matches in view.
  function revealPlaces() {
    if (mcLocPanel.inert) return;
    var bottom = mcLocList.getBoundingClientRect().top + Math.min(mcLocList.clientHeight, 96);
    var overflow = bottom - composer.getBoundingClientRect().bottom + 12;
    if (overflow > 0) composer.scrollBy({top:overflow,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
  }
  mcLocPanel.addEventListener('transitionend', function (event) {
    if (event.target === mcLocPanel && event.propertyName === 'height') revealPlaces();
  });
  window.visualViewport?.addEventListener('resize', function () {
    if (!mcLocPanel.inert) requestAnimationFrame(revealPlaces);
  });

  function renderPlaces(items, status, query) {
    mcLocStatus.textContent = status;
    mcLocSubmit.disabled = !query;
    mcLocList.replaceChildren();
    var results = items.slice(0, 40);
    if (query) results.push({name:query,custom:true});
    results.forEach(function (item) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'mlp-item' + (item.custom ? ' mlp-custom' : '');
      var title = document.createElement('span');
      title.className = 'mlp-item-main';
      title.textContent = item.custom ? '使用自定义地点「' + item.name + '」' : item.name;
      button.append(title);
      if (item.address && item.address !== item.name) {
        var address = document.createElement('small');
        address.textContent = item.address;
        title.append(address);
      }
      if (Number.isFinite(item.distance)) {
        var distance = document.createElement('small');
        distance.textContent = item.distance + ' m';
        button.append(distance);
      }
      button.onclick = function () {
        selectedLocation = {name:item.name, lat:item.lat ?? null, lng:item.lng ?? null};
        mcLocName.textContent = item.name;
        mcLocAddress.textContent = item.address || '';
        measureSelection();
        mcLocChip.inert = false;
        closeLocPanel();
      };
      if (!item.custom && !Number.isFinite(item.distance)) {
        var row = document.createElement('div');
        row.className = 'mc-place-match';
        var around = document.createElement('button');
        around.type = 'button';
        around.append(mcLocateBtn.querySelector('svg').cloneNode(true));
        around.setAttribute('aria-label','查找' + item.name + '附近的地点');
        around.onclick = function () {
          startNearby();
          fetchNearby(item.lat, item.lng);
        };
        row.append(button,around);
        mcLocList.append(row);
      } else mcLocList.append(button);
    });
    mcLocList.scrollTop = 0;
    measureLocations();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) requestAnimationFrame(revealPlaces);
  }

  function matchingPlaces(query) {
    var key = query.normalize('NFKC').toLowerCase();
    return query ? nearbyPlaces.filter(function (item) {
      return [item.name,item.aliases,item.address].join(' ').normalize('NFKC').toLowerCase().includes(key);
    }) : nearbyPlaces;
  }

  function filterNearby() {
    var query = mcLocSearch.value.trim();
    var results = matchingPlaces(query);
    renderPlaces(results, query ? '' : nearbyStatus, query);
  }

  function showNearby(message) {
    nearbyStatus = message;
    if (!mapQuery) filterNearby();
  }

  function startNearby() {
    ++locSearchRequestId;
    ++nearbyRequest;
    mapQuery = '';
    nearbyPlaces = [];
    nearbyUpdated = 0;
    mcLocSearch.value = '';
  }

  async function fetchNearby(lat, lng) {
    var id = nearbyRequest;
    showNearby('正在查找地点…');
    try {
      var data = await locNearby(lat,lng);
      if (id !== nearbyRequest) return;
      nearbyPlaces = data.features;
      nearbyUpdated = Date.now();
      showNearby(nearbyPlaces.length ? '' : '未找到已标注的地点');
    } catch (error) {
      if (id === nearbyRequest) showNearby('地点加载失败，可手动搜索');
    }
  }

  function gpsLocate() {
    startNearby();
    var id = nearbyRequest;
    if (!navigator.geolocation) return showNearby('浏览器不支持定位');
    showNearby('正在定位…');
    navigator.geolocation.getCurrentPosition(function (pos) {
      if (id === nearbyRequest) fetchNearby(pos.coords.latitude, pos.coords.longitude);
    }, function (error) {
      if (id === nearbyRequest) showNearby(error.code === 1 ? '未授权，可手动搜索' : '定位失败，可手动搜索');
    }, {enableHighAccuracy:true, timeout:10000, maximumAge:60000});
  }

  function openLocPanel() {
    mcLocPanel.inert = false;
    mcLocAdd.setAttribute('aria-expanded','true');
    mcLocSearch.value = '';
    mapQuery = '';
    if (Date.now() - nearbyUpdated < 300000) filterNearby();
    else gpsLocate();
    measureLocations();
    if (window.matchMedia('(pointer:fine)').matches) mcLocSearch.focus({preventScroll:true});
    else mcLocAdd.focus({preventScroll:true});
  }

  function closeLocPanel() {
    if (mcLocPanel.inert) return;
    ++nearbyRequest;
    ++locSearchRequestId;
    if (mcLocPanel.contains(document.activeElement)) mcLocAdd.focus({preventScroll:true});
    mcLocPanel.inert = true;
    mcLocAdd.setAttribute('aria-expanded','false');
  }

  function clearLocation() {
    selectedLocation = null;
    mcLocChip.inert = true;
  }

  function resetLocState() {
    closeLocPanel();
    clearLocation();
    mcLocName.textContent = '';
    mcLocAddress.textContent = '';
    nearbyStatus = '';
    nearbyPlaces = [];
    nearbyUpdated = 0;
    placeQueries.clear();
    mcLocSearch.value = '';
    mcLocList.replaceChildren();
    mcLocStatus.textContent = '';
  }

  mcLocAdd.addEventListener('click', function () { if (mcLocPanel.inert) openLocPanel(); else closeLocPanel(); });
  mcLocRemove.addEventListener('click', clearLocation);
  mcLocateBtn.addEventListener('click', gpsLocate);
  mcLocSearch.addEventListener('input', function () {
    ++locSearchRequestId;
    mapQuery = '';
    filterNearby();
  });
  mcLocSearch.form.addEventListener('submit', async function (event) {
    event.preventDefault();
    var query = mcLocSearch.value.trim();
    if (!query) return;
    var id = ++locSearchRequestId;
    mapQuery = query;
    mcLocStatus.textContent = '正在搜索…';
    mcLocSubmit.disabled = true;
    try {
      var results = await searchMap(query);
      if (id !== locSearchRequestId) return;
      var places = dedupeLocations(matchingPlaces(query).slice(0, 10).concat(results));
      renderPlaces(places, places.length ? '' : '未找到相关地点', query);
    } catch (error) {
      if (id !== locSearchRequestId) return;
      mapQuery = '';
      renderPlaces(matchingPlaces(query), error.message === 'rate' ? '请稍后再试' : '地图搜索暂不可用', query);
    }
  });
  composer.addEventListener('click', function (event) {
    if (!event.composedPath().includes(mcLocPanel) && !event.target.closest('#mcLocAdd, #mcLocChip')) closeLocPanel();
  });

  /* ── 滚轮隔离 (document 捕获, 覆盖发布器+编辑面板所有地点面板):
     ① data-lenis-prevent-wheel 属性 → Lenis 官方放行该区域
     ② 捕获阶段 preventDefault + stopPropagation → 彻底阻断传播到 Lenis/页面
     ③ 手动驱动列表滚动 (scrollTop += deltaY, 边界自动 clamp, 无滚动链外溢) */
  document.addEventListener('wheel', function (e) {
    var panel = e.target.closest('.mc-loc-panel');
    if (!panel) return;
    e.preventDefault();
    e.stopPropagation();
    var list = panel.querySelector('.mlp-list');
    if (!list || list.scrollHeight <= list.clientHeight) return;
    var dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    else if (e.deltaMode === 2) dy *= list.clientHeight;
    list.scrollTop += dy;
  }, { capture: true, passive: false });

  /* ── 编辑面板地点 (每卡独立状态):
     规则: 自定义地点选择完全使用所选条目的 {name,lat,lng}, 不混入 GPS 定位数据;
     GPS 仅用于反向编码显示当前位置 + 生成附近列表 */
  var editLocState = {};
  var editLocTimer = null;

  /* 编辑面板地点栏 (复用发布器 mlp-* 结构; 不混用定位数据) */
  function editLocSetStatus(panel, text, tone) {
    var s = panel && panel.querySelector('[data-edit-loc-status]');
    if (!s) return;
    s.textContent = text || '';
    s.className = 'mlp-status mono' + (tone === 'ok' ? ' ok' : tone === 'err' ? ' err' : '');
  }

  function editLocRenderList(panel, items, note, query) {
    var list = panel && panel.querySelector('[data-edit-loc-list]');
    if (list) list.innerHTML = locationListHtml(items, note, query);
  }

  function editLocLoadNearby(panel, st) {
    if (!panel || !st || !st.gps) return;
    locNearby(st.gps.lat, st.gps.lng).then(function (d) {
      var search = panel.querySelector('[data-edit-loc-search]');
      if (!search.value.trim()) {
        editLocRenderList(panel, dedupeLocations((d.features || [])), '附近没有地点');
      }
    }).catch(function () {
      editLocRenderList(panel, null, '附近地点加载失败，可手动搜索');
    });
  }

  function editLocGpsLocate(panel, st) {
    if (!window.navigator || !window.navigator.geolocation) {
      editLocSetStatus(panel, '浏览器不支持定位，请手动搜索');
      return;
    }
    editLocSetStatus(panel, '正在定位…');
    window.navigator.geolocation.getCurrentPosition(function (pos) {
      st.gps = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      st.locatedOnce = true;
      locReverse(st.gps.lat, st.gps.lng).then(function (d) {
        var loc = ((d && d.features && d.features[0])) || null;
        editLocSetStatus(panel, loc ? '当前位置：' + loc.name : '已定位（无地点名称）', 'ok');
      }).catch(function () {
        editLocSetStatus(panel, '已定位 ' + st.gps.lat.toFixed(4) + ', ' + st.gps.lng.toFixed(4), 'ok');
      });
      editLocLoadNearby(panel, st);
    }, function (err) {
      st.gps = null;
      editLocSetStatus(panel, err && err.code === 1 ? '定位被拒绝，可手动搜索' : '定位失败，可手动搜索', 'err');
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 });
  }

  function editLocOpenPanel(panel, st) {
    closeAllEditLocPanels(panel);
    panel.hidden = false;
    if (!st.locatedOnce) editLocGpsLocate(panel, st);
    var inp = panel.querySelector('[data-edit-loc-search]');
    if (inp) inp.focus();
  }

  function closeAllEditLocPanels(exceptPanel) {
    listEl.querySelectorAll('[data-edit-loc-panel]').forEach(function (p) {
      if (p === exceptPanel) return;
      p.hidden = true;
      var search = p.querySelector('[data-edit-loc-search]');
      if (search) search.value = '';
      var list = p.querySelector('[data-edit-loc-list]');
      if (list) list.innerHTML = '';
    });
  }

  function editLocSelect(panel, st, loc) {
    if (!loc || !loc.name) return;
    st.selected = { name: loc.name, lat: loc.lat, lng: loc.lng };
    st.dirty = true;
    var chip = panel.parentNode.querySelector('[data-edit-loc-chip]');
    var add = panel.parentNode.querySelector('[data-edit-loc-add]');
    var nameEl = panel.parentNode.querySelector('[data-edit-loc-name]');
    if (chip) chip.hidden = false;
    if (add) add.hidden = true;
    if (nameEl) nameEl.textContent = loc.name;
    panel.hidden = true;
  }

  function editLocInitState(momentId, moment) {
    var loc = (moment && moment.location) || null;
    editLocState[momentId] = {
      selected: loc && loc.name ? { name: loc.name, lat: loc.lat, lng: loc.lng } : null,
      gps: null,
      locatedOnce: false,
      dirty: false
    };
  }

  function editLocRenderChip(card, st) {
    var chip = card.querySelector('[data-edit-loc-chip]');
    var add = card.querySelector('[data-edit-loc-add]');
    var nameEl = card.querySelector('[data-edit-loc-name]');
    var has = st && st.selected && st.selected.name;
    if (chip) chip.hidden = !has;
    if (add) add.hidden = !!has;
    if (nameEl) nameEl.textContent = has ? st.selected.name : '';
  }

  function editLocDiscard(momentId) {
    delete editLocState[momentId];
    var card = listEl.querySelector('[data-moment-id="' + momentId + '"]');
    if (card) {
      var panel = card.querySelector('[data-edit-loc-panel]');
      if (panel) panel.hidden = true;
      var search = card.querySelector('[data-edit-loc-search]');
      if (search) search.value = '';
      var list = card.querySelector('[data-edit-loc-list]');
      if (list) list.innerHTML = '';
    }
  }

  /* 正文扫描: threads.net / threads.com 链接 → 转发卡片 (content 编辑保存后重渲染自动重建)
     注意: 必须跳过表单控件 (textarea/input) 内的文本节点 — 否则编辑面板里的链接文本会被替换成卡片 */
  function transformThreadsLinks(container) {
    if (!container) return;
    var walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null);
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (node) {
      var parent = node.parentNode;
      if (parent && (parent.tagName === 'TEXTAREA' || parent.tagName === 'INPUT' || parent.tagName === 'SELECT')) return;
      var text = node.nodeValue;
      if (!text || text.indexOf('threads.') < 0) return;
      var parts = text.split(/(https?:\/\/www\.threads\.(?:net|com)\/@[^\s]+)/gi);
      if (parts.length <= 1) return;
      var frag = document.createDocumentFragment();
      parts.forEach(function (part, i) {
        if (i % 2 === 1 && /threads\.(?:net|com)/i.test(part)) {
          var card = createThreadsCard(part.trim());
          if (card) frag.appendChild(card);
        } else if (part) {
          frag.appendChild(document.createTextNode(part));
        }
      });
      node.parentNode.replaceChild(frag, node);
    });
  }

  function createNeteaseCard(url) {
    var card = document.createElement('a');
    card.className = 'moment-music-card is-loading';
    card.href = url;
    card.target = '_blank';
    card.rel = 'noopener noreferrer';
    card.setAttribute('aria-label', '在网易云音乐打开歌曲');
    card.innerHTML = '<span class="moment-music-cover" aria-hidden="true"></span><span class="moment-music-meta">正在加载歌曲…</span>';
    var config = window.__FLOAT_PLAYER_RUNTIME_CONFIG || window.__FLOAT_PLAYER_CONFIG || {};
    var base = String(root.dataset.musicApiBase || config.proxyBase || 'https://blog-music-api.onrender.com').replace(/\/$/, '');
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 30000);
    fetch(base + '/api/netease/song?url=' + encodeURIComponent(url), { mode: 'cors', credentials: 'omit', cache: 'no-store', signal: controller.signal })
      .then(function (response) {
        if (!response.ok) throw new Error('解析失败');
        return response.json();
      })
      .then(function (payload) {
        var track = payload && payload.track;
        if (!payload || !payload.ok || !track) throw new Error('歌曲信息不可用');
        card.classList.remove('is-loading');
        var embeddedCover = /^data:image\/(?:jpeg|png|webp);base64,/.test(track.cover || '');
        var cover = document.createElement(embeddedCover ? 'img' : 'span');
        cover.className = 'moment-music-cover';
        if (embeddedCover) { cover.src = track.cover; cover.alt = ''; cover.decoding = 'async'; }
        card.replaceChildren(cover);
        var meta = document.createElement('span');
        meta.className = 'moment-music-meta';
        var title = document.createElement('b');
        title.textContent = track.name || '未知歌曲';
        var artist = document.createElement('span');
        artist.textContent = track.artist || '未知歌手';
        meta.append(title, artist);
        card.appendChild(meta);
        card.setAttribute('aria-label', title.textContent + ' · ' + artist.textContent + '（在网易云音乐打开）');
      })
      .catch(function () {
        card.classList.remove('is-loading');
        card.classList.add('is-error');
        card.removeAttribute('aria-label');
        card.textContent = '歌曲信息暂不可用，打开网易云音乐';
      }).finally(function () { clearTimeout(timer); });
    return card;
  }

  function transformNeteaseLinks(container) {
    if (!container || !window.NeteaseLinks) return;
    var walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null);
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (node) {
      if (!node.parentElement || node.parentElement.closest('a, code, .moment-music-card')) return;
      var text = node.nodeValue;
      if (!text) return;
      var fragment = document.createDocumentFragment();
      var offset = 0;
      for (var link of window.NeteaseLinks.find(text)) {
        if (link.kind === 'album') continue;
        var card = createNeteaseCard(link.url);
        if (!card) continue;
        var start = link.start;
        var end = start + link.length;
        var before = text.slice(offset, start);
        var markdown = before.match(/\[[^\]\r\n]+\]\([ \t]*(<)?$/);
        var closing = markdown && text.slice(end).match(markdown[1] ? /^>[ \t]*\)/ : /^[ \t]*\)/);
        if (closing) {
          before = before.slice(0, markdown.index);
          end += closing[0].length;
        } else if (before.endsWith('<') && text[end] === '>') {
          before = before.slice(0, -1);
          end += 1;
        }
        if (before) fragment.appendChild(document.createTextNode(before));
        fragment.appendChild(card);
        offset = end;
      }
      if (!offset) return;
      if (offset < text.length) fragment.appendChild(document.createTextNode(text.slice(offset)));
      node.parentNode.replaceChild(fragment, node);
    });
  }

  var noticeTimer = null;
  function flashNotice(text, tone) {
    if (window.showMobileToast && window.showMobileToast(text,tone)) return;
    hintEl.hidden = false;
    hintEl.textContent = text;
    hintEl.style.color = tone === 'success' ? 'var(--accent)' : 'var(--danger)';
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(function () {
      hintEl.hidden = true;
      hintEl.textContent = '';
      hintEl.style.color = '';
    }, 3000);
  }

  /* Open-source useAnimations Lottie assets + Motion Mini spring micro-interactions. */
  function lottieIconMarkup(src, fallback, cls) {
    return '<span class="action-icon lottie-icon' + (cls ? ' ' + cls : '') + '" data-lottie-src="' + src + '" data-lottie-trigger="manual" aria-hidden="true"><span class="lottie-fallback">' + fallback + '</span></span>';
  }

  // Bencho Like (MIT): an outline heart in Ink mode, with a wheel per digit.
  function likeMarkup(count) {
    return '<span class="lk-heart" aria-hidden="true"><span class="lk-glyph">' +
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"/></svg>' +
      '</span></span><span class="lk-count" aria-hidden="true" data-count="' + count + '">' +
      likeDigits(count).map(function (digit) {
        return '<span class="lk-wheel"><span class="lk-digit">' + digit + '</span></span>';
      }).join('') + '</span>';
  }

  function likeDigits(count) { return count.toLocaleString('en-US').split(''); }

  function likeLabel(isComment, liked, count) {
    var label = isComment ? (liked ? '取消评论点赞' : '赞评论') : (liked ? '取消点赞' : '点赞');
    return label + '，' + count + ' 个赞';
  }

  function commentMarkup() {
    return lottieIconMarkup(activityAnimationURL, '◌', 'comment-icon');
  }

  function visibilityMarkup() {
    return lottieIconMarkup(visibilityAnimationURL, '◉', 'visibility-icon');
  }

  function textIconMarkup(glyph, cls) {
    return '<span class="action-glyph' + (cls ? ' ' + cls : '') + '" aria-hidden="true">' + glyph + '</span>';
  }

  function animateIn(el) {
    var motion = window.MotionDock;
    if (!motion || typeof motion.animate !== 'function' || typeof motion.spring !== 'function' ||
        (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    motion.animate(el, { opacity: [0, 1], y: [8, 0] }, {
      type: motion.spring, stiffness: 420, damping: 36, mass: 0.82
    }).finished.catch(function () {});
  }

  function fmtTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var diff = (Date.now() - d.getTime()) / 1000;
    /* 半小时内: 具体分钟前 */
    if (diff < 60) return '刚刚';
    if (diff < 1800) return Math.floor(diff / 60) + ' 分钟前';
    /* 半小时后: 具体 yy/mm/dd hh:mm */
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return pad(d.getFullYear() % 100) + '/' + pad(d.getMonth() + 1) + '/' + pad(d.getDate()) +
      ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function avatarHtml(profile, cls, fallbackCls) {
    var name = (profile && (profile.display_name || profile.username)) || '?';
    if (profile && profile.avatar_url) {
      return '<img class="' + cls + '" src="' + escapeHtml(mediaForDisplay(profile.avatar_url, true).full) + '" alt="" loading="lazy" decoding="async" data-fb="' + escapeHtml(name.slice(0, 1).toUpperCase()) + '">';
    }
    return '<span class="' + cls + ' ' + fallbackCls + '">' + escapeHtml(name.slice(0, 1)) + '</span>';
  }

  function renderMedia(moment) {
    var media = moment.media || [];
    var isPublic = !moment.visibility || moment.visibility === 'public';
    var single = media.length === 1;
    var momentId = moment.id;
    /* 单图: 原比例完整显示; 多图: 方形网格裁切
       列数策略: 2张/4张 → 2列 (1×2 / 2×2), 3张 → 3列 (1×3), ≥5张 → 3列优先
       超过 3×3 (>9张): 只渲染前 9 张, 最后一张叠加半透明层显示 "+多余数"
       放大查看: 点击图片拦截 glightbox 原生行为, 用 JS API (setElements+openAt)
       构建该动态全部图片的画廊 → 收起图同样可浏览 (momentMediaCache 存全量) */
    var isGrid = media.length > 1;
    var gridCls = '';
    if (isGrid) {
      var n = media.length;
      gridCls = (n === 2 || n === 4) ? ' moment-media-grid-2' : ' moment-media-grid-3';
    }
    var cls = 'moment-media' + (single ? ' single' : '') + (isGrid ? ' moment-media-grid' + gridCls : '');
    var displayMedia = media;
    var extra = 0;
    if (media.length > 9) {
      displayMedia = media.slice(0, 9);
      extra = media.length - 9;
    }
    var items = displayMedia.map(function (url, i) {
      var attachment = mediaForDisplay(url, isPublic);
      var isVideo = isVideoUrl(attachment.full);
      var item = momentAttachmentHtml(attachment, momentId, displayMedia.length >= 4);
      if (extra > 0 && i === displayMedia.length - 1) {
        item = '<div class="moment-media-more">' + item +
          '<span class="mm-more-badge">+' + extra + '</span></div>';
      }
      /* 等大占位 + 加载动画 */
      item = '<div class="media-frame' + (isGrid ? ' media-frame--grid' : '') + (isVideo || attachment.download ? ' loaded' : '') + '" data-frame style="--media-index:' + i + '">' +
        '<span class="media-spinner" aria-hidden="true"><i class="galaxy-spinner"></i></span>' + item + '</div>';
      return item;
    }).join('');
    return '<div class="' + cls + '">' + items + '</div>';
  }

  function commentActions(c, momentId) {
    var liked = false;
    if (currentUser && Array.isArray(c.moment_comment_likes)) {
      liked = c.moment_comment_likes.some(function (l) { return l.user_id === currentUser.id; });
    }
    var likeCount = (c.moment_comment_likes && c.moment_comment_likes.length) || 0;
    var isMine = currentUser && currentUser.id === c.user_id;
    var isAdmin = currentProfile && currentProfile.role === 'superadmin';
    return '<div class="mcc-actions">' +
      '<button type="button" class="mcc-act lk' + (liked ? ' is-liked' : '') + '" data-cmt-like="' + c.id + '" data-cmt-moment="' + momentId + '" aria-label="' + likeLabel(true, liked, likeCount) + '" aria-pressed="' + liked + '">' +
      likeMarkup(likeCount) + '</button>' +
      '<button type="button" class="mcc-act" data-cmt-reply="' + c.id + '" data-cmt-moment="' + momentId + '" data-cmt-author="' + escapeHtml((c.profiles && (c.profiles.display_name || c.profiles.username)) || '读者') + '" aria-label="回复评论">' + commentMarkup() + '</button>' +
      (currentUser && !isMine ? '<button type="button" class="mcc-act" data-report-moment="' + momentId + '" data-report-reply="' + c.id + '">举报</button>' : '') +
      ((isMine || isAdmin) ? '<button type="button" class="mcc-act is-danger" data-cmt-delete="' + c.id + '" data-cmt-moment="' + momentId + '" aria-label="删除评论">' + textIconMarkup('×') + '</button>' : '') +
      '</div>';
  }

  function renderComment(c, momentId, byParent) {
    var p = c.profiles || {};
    var name = p.display_name || p.username || '读者';
    var kids = (byParent[c.id] || []).map(function (k) { return renderComment(k, momentId, byParent); }).join('');
    return '<div class="moment-comment" data-cmt-node="' + c.id + '">' +
      avatarHtml(p, 'mc-avatar', 'mc-avatar-fallback') +
      '<div class="mcc-body"><span class="mcc-author">' + escapeHtml(name) + '</span> ' +
      '<span class="mcc-text">' + escapeHtml(c.content) + '</span>' +
      '<div class="mcc-time">' + fmtTime(c.created_at) + '</div>' +
      commentActions(c, momentId) +
      (kids ? '<div class="mc-replies">' + kids + '</div>' : '') +
      '</div></div>';
  }

  function renderComments(moment) {
    var all = moment.moment_comments || [];
    if (!all.length) return '';
    /* 树构建: 顶层评论 + 每条的回复子树 (回复的回复递归嵌套, 不再丢失) */
    var byParent = {};
    var tops = [];
    all.forEach(function (c) {
      if (c.parent_id) { (byParent[c.parent_id] = byParent[c.parent_id] || []).push(c); }
      else tops.push(c);
    });
    var html = '<div class="moment-comments">';
    tops.forEach(function (c) { html += renderComment(c, moment.id, byParent); });
    html += '</div>';
    return html;
  }

  function canManageMoment(moment) {
    if (!currentUser || !moment) return false;
    return currentUser.id === moment.user_id || (currentProfile && currentProfile.role === 'superadmin');
  }

  function setCommentReply(form, parentId, author) {
    var reply = form.querySelector('.moment-comment-reply');
    var label = parentId ? '回复 @' + author : '写评论';
    var input = form.querySelector('input');
    form.dataset.parentId = parentId || '';
    reply.hidden = !parentId;
    reply.querySelector('span').textContent = parentId ? label : '';
    input.setAttribute('aria-label', label);
    input.placeholder = parentId ? '写回复…' : '写评论…';
  }

  async function submitMomentComment(form) {
    if (!currentUser) { window.BlogAuth.open('login'); return; }
    var input = form.querySelector('input');
    var sendBtn = form.querySelector('[type="submit"]');
    var cancelBtn = form.querySelector('[data-cmt-cancel-reply]');
    var text = input.value.trim();
    if (!text || sendBtn.disabled) return;
    var momentId = form.dataset.momentComment;
    var parentId = form.dataset.parentId;
    if (parentId && !commentNode(momentId, parentId)) {
      flashNotice('原评论已不可见。取消回复后，可以发送新评论。');
      return;
    }
    var payload = { moment_id: momentId, user_id: currentUser.id, content: text };
    if (parentId) payload.parent_id = parentId;
    var queued = window.PwaSync && window.PwaSync.enabled;
    sendBtn.disabled = cancelBtn.disabled = input.readOnly = true;
    try {
      var comment;
      if (queued) {
        payload.id = window.PwaSync.uuid();
        payload.created_at = new Date().toISOString();
        await window.PwaSync.enqueue(payload.user_id, 'comment.create', { comment: payload });
        comment = Object.assign({}, payload, { profiles: currentProfile || {} });
      } else {
        var result = await window.blogSupabase.from('moment_comments').insert(payload)
          .select('id, content, created_at, user_id, parent_id, profiles(display_name, username, avatar_url)')
          .single();
        if (result.error) throw result.error;
        comment = result.data;
      }
      if (currentUser && currentUser.id === payload.user_id) appendCommentNode(momentId, comment);
      if (form.isConnected) {
        input.value = '';
        setCommentReply(form);
      }
    } catch (error) {
      var msg = (error && error.message) || String(error);
      var action = parentId ? '回复' : '评论';
      if (!queued && /permission|RLS|policy|row.?level|not allowed/i.test(msg)) msg = '当前账号没有权限';
      flashNotice((queued ? '无法保存' + action : action + '失败') + '：' + msg);
    } finally {
      sendBtn.disabled = cancelBtn.disabled = input.readOnly = false;
    }
  }

  /* ── 编辑面板媒体编辑: 新增/替换/删除/排序 ── */
  var editMediaFiles = {};
  var editMediaSeq = 0;

  function editMediaItemHtml(url, isPublic) {
    var media = mediaForDisplay(url, isPublic);
    var preview = isVideoUrl(media.full)
      ? '<video src="' + escapeHtml(media.full) + '"' + (media.poster ? ' poster="' + escapeHtml(media.poster) + '"' : '') + ' muted playsinline preload="none"></video>'
      : '<img src="' + escapeHtml(media.preview || (media.reviewed ? media.full : mediaPreviewUrl(media.full))) + '" data-orig="' + escapeHtml(media.full) + '" alt="" loading="lazy" decoding="async">';
    return '<div class="mem-item" data-url="' + escapeHtml(url) + '">' +
      '<div class="mem-preview">' + preview +
      '<button type="button" class="mem-remove" data-edit-media-remove title="删除">×</button>' +
      '</div></div>';
  }

  function renderEditMedia(moment) {
    var actions = '';
    if (window.BLOG_PRIVATE_MEDIA_ONLY && window.BLOG_MEDIA_INBOX_URL &&
        (!moment.visibility || moment.visibility === 'public')) {
      actions = '<div class="mem-add-actions"><button type="button" class="mem-add" data-server-media="' + escapeHtml(window.BLOG_MEDIA_INBOX_URL) + '" data-server-media-purpose="moment" data-server-media-action="library">添加图片或视频</button></div>' +
        '<div data-server-media-slot></div>';
    } else if (!window.BLOG_PRIVATE_MEDIA_ONLY) {
      actions = '<div class="mem-add-actions"><button type="button" class="mem-add" data-edit-pick-media>添加图片或视频</button>' +
        '<input type="file" accept="' + (publicMediaAccept || 'image/*,video/*') + '" multiple data-edit-media-add hidden></div>';
    }
    return '<div class="mem-hint mono">拖动缩略图调整顺序 · 右上角 × 删除</div>' +
      '<div class="mem-list" data-edit-media-list></div>' + actions;
  }

  function renderEditLoc(moment) {
    var locationField = document.getElementById('momentEditLocationSearch');
    return '<div class="mem-loc" data-edit-loc>' +
      '<button type="button" class="btn mem-loc-add" data-edit-loc-add style="font-size:12px;">📍 地点</button>' +
      '<span class="mc-loc-chip" data-edit-loc-chip hidden>' +
      '<span>📍</span><b data-edit-loc-name></b>' +
      '<button type="button" class="mc-loc-remove" data-edit-loc-remove aria-label="移除地点">✕</button></span>' +
      '<div class="mc-loc-panel" data-edit-loc-panel data-lenis-prevent-wheel hidden>' +
      '<div class="mlp-row">' +
      '<button type="button" class="mlp-locate" data-edit-locate>◎ 使用当前位置</button>' +
      '<span class="mlp-status mono" data-edit-loc-status></span></div>' +
      (locationField ? locationField.innerHTML : '<input type="search" data-edit-loc-search aria-label="搜索地点">') +
      '<div class="mlp-list" data-edit-loc-list></div>' +
      '<div class="mlp-attr mono">开源地图数据 © OpenStreetMap · 可输入自定义地点</div>' +
      '</div></div>';
  }

  function editMediaPreviewHtml(file, url) {
    var isVideo = file.type.startsWith('video');
    if (/image\/hei[cf]/.test(window.Admin.publicMediaType(file))) return '<span class="mc-format">HEIC / HEIF</span>';
    return isVideo
      ? '<video src="' + url + '" muted playsinline preload="metadata"></video>'
      : '<img src="' + url + '" alt="" loading="lazy" decoding="async">';
  }

  function appendEditMediaItem(listEl, file) {
    var uid = 'e' + (++editMediaSeq);
    editMediaFiles[uid] = file;
    var url = /image\/hei[cf]/.test(window.Admin.publicMediaType(file)) ? '' : URL.createObjectURL(file);
    var html = '<div class="mem-item is-new" data-file-uid="' + uid + '" data-operation-id="' + crypto.randomUUID() + '">' +
      '<div class="mem-preview">' + editMediaPreviewHtml(file, url) +
      '<button type="button" class="mem-remove" data-edit-media-remove title="删除">×</button>' +
      '</div></div>';
    listEl.insertAdjacentHTML('beforeend', html);
  }

  function revokeEditMediaBlobs(card) {
    if (!card) return;
    card.querySelectorAll('.mem-item.is-new').forEach(function (item) {
      var el = item.querySelector('.mem-preview img, .mem-preview video');
      if (el && el.src && el.src.indexOf('blob:') === 0) URL.revokeObjectURL(el.src);
    });
  }

  function resetEditMediaState() {
    editMediaFiles = {};
    editMediaSeq = 0;
  }

  /* ── 拖拽排序: SortableJS 按需加载 (仅打开编辑面板时, 省带宽) ── */
  var sortableLibPromise = null;
  var activeSortables = {};

  function loadSortableLib() {
    if (window.Sortable) return Promise.resolve(window.Sortable);
    if (sortableLibPromise) return sortableLibPromise;
    sortableLibPromise = new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/sortablejs@1.15.6/Sortable.min.js';
      s.onload = function () { resolve(window.Sortable); };
      s.onerror = function () { resolve(null); };
      document.head.appendChild(s);
    });
    return sortableLibPromise;
  }

  function destroyEditSortable(momentId) {
    var inst = activeSortables[momentId];
    if (inst) {
      inst.destroy();
      delete activeSortables[momentId];
    }
  }

  function destroyAllSortables() {
    Object.keys(activeSortables).forEach(function (k) { activeSortables[k].destroy(); });
    activeSortables = {};
  }

  function refreshEditSortable(panel) {
    var card = panel && panel.closest('.moment-card');
    var inst = card && activeSortables[card.dataset.momentId];
    if (inst) inst.refresh();
  }

  function initEditSortable(panel) {
    var memList = panel && panel.querySelector('[data-edit-media-list]');
    if (!memList) return;
    var card = panel.closest('.moment-card');
    var momentId = card && card.dataset.momentId;
    if (!momentId) return;
    loadSortableLib().then(function (Sortable) {
      if (!Sortable || !panel.isConnected) return;
      destroyEditSortable(momentId);
      activeSortables[momentId] = Sortable.create(memList, {
        animation: 220,
        easing: 'cubic-bezier(.22, .61, .36, 1)',
        ghostClass: 'mem-item-ghost',
        chosenClass: 'mem-item-chosen',
        dragClass: 'mem-item-drag',
        delay: 100,
        delayOnTouchOnly: true,
        touchStartThreshold: 5,
        swapThreshold: 0.65,
        filter: 'button, label, input',
        preventOnFilter: true
      });
    });
  }

  function renderMoment(moment, commentsOpen) {
    var p = moment.profiles || {};
    var name = p.display_name || p.username || '博客读者';
    var liked = false;
    if (currentUser && Array.isArray(moment.moment_likes)) {
      liked = moment.moment_likes.some(function (l) { return l.user_id === currentUser.id; });
    }
    var likeCount = (moment.moment_likes && moment.moment_likes.length) || 0;
    var commentCount = (moment.moment_comments && moment.moment_comments.length) || 0;
    if (commentsOpen === undefined) commentsOpen = commentCount > 0;
    var canManage = canManageMoment(moment);
    var syncMark = moment.localSync === 'failed'
      ? '<button type="button" class="moment-sync-failed" data-moment-sync-retry="' + escapeHtml(moment.localTaskId) + '" aria-label="重试同步" title="重试同步">↻</button>'
      : moment.localSync
        ? '<span class="galaxy-spinner moment-sync-spinner" role="img" aria-label="尚未同步" title="尚未同步"></span>'
        : '';
    return '<article class="moment-card card" data-moment-id="' + moment.id + '">' +
      '<div class="moment-head card-header">' + avatarHtml(p, 'moment-avatar', 'moment-avatar-fallback') +
      '<div><div class="moment-author">' + escapeHtml(name) + '</div>' +
      '<div class="moment-time">' + fmtTime(moment.created_at) + syncMark + '</div></div></div>' +
      '<div class="moment-body card-body">' +
      (moment.content ? '<div class="moment-content">' + renderMarkdown(moment.content) + '</div>' : '') +
      (moment.location && moment.location.name
        ? '<div class="moment-loc">📍 ' + escapeHtml(moment.location.name) + '</div>'
        : '') +
      renderMedia(moment) +
      (canManage ? '<div class="moment-edit-panel" data-moment-edit-panel="' + moment.id + '" hidden>' +
      '<textarea class="moment-edit-input" rows="4" maxlength="2000" data-moment-edit-input="' + moment.id + '">' + escapeHtml(moment.content || '') + '</textarea>' +
      renderEditMedia(moment) +
      renderEditLoc(moment) +
      '<div class="moment-edit-actions">' +
      '<button type="button" class="moment-action-btn is-primary" data-moment-save="' + moment.id + '" aria-label="保存编辑">' + textIconMarkup('✓') + '</button>' +
      '<button type="button" class="moment-action-btn" data-moment-cancel-edit="' + moment.id + '" aria-label="取消编辑">' + textIconMarkup('×') + '</button>' +
      '</div><p class="auth-error moment-edit-error" data-moment-edit-error="' + moment.id + '" hidden></p></div>' : '') +
      '<div class="moment-actions">' +
      '<button type="button" class="moment-action-btn bs-btn lk' + (liked ? ' is-liked' : '') + '" data-moment-like="' + moment.id + '" aria-label="' + likeLabel(false, liked, likeCount) + '" aria-pressed="' + liked + '">' +
      likeMarkup(likeCount) + '</button>' +
      '<button type="button" class="moment-action-btn bs-btn" data-moment-toggle-comments="' + moment.id + '" aria-expanded="' + commentsOpen + '" aria-label="' + (commentsOpen ? '收起评论' : '展开评论') + '">' + commentMarkup() + '<span class="ma-count">' + commentCount + '</span></button>' +
      (currentUser && currentUser.id!==moment.user_id ? '<button type="button" class="moment-action-btn" data-report-moment="' + moment.id + '">举报</button>' : '') +
      (canManage ? '<div class="moment-manage">' +
      '<button type="button" class="moment-action-btn moment-manage-toggle bs-btn" data-moment-manage-toggle aria-label="编辑动态选项" aria-haspopup="menu" aria-expanded="false">' +
      /* Bootstrap Icons 1.13.1 (MIT): icons/three-dots.svg */
      '<svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" class="bi bi-three-dots" viewBox="0 0 16 16"><path d="M3 9.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3m5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3m5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3"/></svg></button>' +
      '<div class="moment-manage-menu" data-moment-manage-menu role="menu" hidden>' +
      '<button type="button" class="moment-manage-item" data-moment-edit="' + moment.id + '" role="menuitem">' + textIconMarkup('✎') + '<span>编辑</span></button>' +
      (currentProfile && currentProfile.role === 'superadmin' ? '<button type="button" class="moment-manage-item" data-moment-visibility="' + moment.id + '" role="menuitem">' + visibilityMarkup() + '<span>可见性</span></button>' : '') +
      '<button type="button" class="moment-manage-item is-danger" data-moment-delete="' + moment.id + '" role="menuitem">' + textIconMarkup('×') + '<span>删除</span></button>' +
      '</div></div>' : '') +
      '</div>' +
      '<div class="moment-comments" data-moment-comments="' + moment.id + '"' + (commentsOpen ? '' : ' hidden') + '>' +
      renderComments(moment) +
      '<form data-moment-comment="' + moment.id + '">' +
      '<div class="moment-comment-reply" hidden><span></span>' +
      '<button type="button" class="mcc-act" data-cmt-cancel-reply aria-label="取消回复" title="取消回复">' + textIconMarkup('×') + '</button></div>' +
      '<div class="moment-comment-input"><input type="text" placeholder="写评论…" aria-label="写评论" maxlength="2000" enterkeyhint="send">' +
      '<button type="submit">发送</button></div></form>' +
      '</div></div></article>';
  }

  // 查询降级链: 新版表(回复+评论赞) → 无评论赞 → 旧表(无回复) → 无关系(裸表)
  // 兼容未更新 SQL 的数据库 (外层关系缺失返回 400 时逐级降级)
  var commentQueries = [
    'id, content, created_at, user_id, parent_id, profiles(display_name, username, avatar_url), moment_comment_likes(user_id)',
    'id, content, created_at, user_id, parent_id, profiles(display_name, username, avatar_url)',
    'id, content, created_at, user_id, profiles(display_name, username, avatar_url)'
  ];
  var momentQueries = [
    '*, profiles(display_name, username, avatar_url), moment_likes(user_id), moment_comments(%CQ%)',
    '*, profiles(display_name, username, avatar_url), moment_comments(%CQ%)',
    '*, profiles(display_name, username, avatar_url)',
    '*'
  ];

  async function queryMomentsPage(from, to) {
    if (!window.blogSupabase) throw new Error('动态服务未连接');
    var lastError;
    for (var mi = 0; mi < momentQueries.length; mi++) {
      var query = momentQueries[mi];
      var variants = query.includes('%CQ%') ? commentQueries : [''];
      for (var qi = 0; qi < variants.length; qi++) {
        var attempt = await window.blogSupabase
          .from('moments')
          .select(query.replace('%CQ%', variants[qi]))
          .order('created_at', { ascending: false })
          .range(from, to);
        if (!attempt.error) return attempt.data || [];
        lastError = Object.assign(new Error(attempt.error.message), attempt.error, { status: attempt.status });
        // Retrying different selects only helps when a relationship or column is missing.
        if (!['PGRST200', 'PGRST201', '42703'].includes(lastError.code)) throw lastError;
      }
    }
    throw lastError;
  }

  function setFeedStatus(error, hasLiveItems) {
    feedRestricted = Boolean(error && error.status === 402);
    loginWall.hidden = feedRestricted || Boolean(currentUser);
    feedStatus.hidden = !error;
    readOnlyFeed.hidden = !error || hasLiveItems || !publicArchive.content.firstElementChild;
    if (!error) {
      readOnlyFeed.replaceChildren();
      return;
    }
    if (!readOnlyFeed.hidden && !readOnlyFeed.firstElementChild) {
      readOnlyFeed.append(publicArchive.content.cloneNode(true));
    }
    var reason = feedRestricted ? '登录和动态服务暂不可用。' : navigator.onLine ? '动态暂时无法更新。' : '当前处于离线状态。';
    var detail = !readOnlyFeed.hidden ? '下方显示公开动态备份（截至 2026 年 10 月 31 日）。' :
      hasLiveItems ? '下方保留已加载的内容和本机待同步动态。' : '恢复连接后可重试。';
    feedStatus.querySelector('p').textContent = reason + detail;
  }

  function updateMomentsHistoryControl() {
    if (!historySentinel) return;
    historySentinel.hidden = !momentsHasMore && loadedMoments.length === 0;
    historySentinel.textContent = momentsLoadingMore
      ? '正在加载更早动态…'
      : (historyLoadFailed ? '加载失败，滚动页面后重试' : (momentsHasMore ? '继续向下滚动以加载更早动态' : '已显示全部历史动态'));
    historySentinel.classList.toggle('is-complete', !momentsHasMore && loadedMoments.length > 0);
  }

  var pendingMediaObjectUrls = Object.create(null);
  var pendingMediaMimeByUrl = Object.create(null);

  function localTaskMediaUrl(task, file, index, entry) {
    var key = task.id + ':' + index + ':' + (entry && entry.operationId || '');
    if (!pendingMediaObjectUrls[key]) {
      try { pendingMediaObjectUrls[key] = URL.createObjectURL(file); }
      catch (_) { return ''; }
      pendingMediaMimeByUrl[pendingMediaObjectUrls[key]] = entry && entry.fileType || file.type || (isVideoUrl(entry && entry.fileName || file.name || '') ? 'video/unknown' : '');
    }
    return pendingMediaObjectUrls[key];
  }

  function taskMediaForView(task, entries) {
    return (entries || []).map(function (entry, index) {
      if (typeof entry === 'string') return entry;
      if (entry && entry.file && window.BLOG_MEDIA_BACKEND === 'github-pages') return localTaskMediaUrl(task, entry.file, index, entry);
      if (entry && entry.url) return entry.url;
      if (entry && entry.file) return localTaskMediaUrl(task, entry.file, index, entry);
      return '';
    }).filter(Boolean);
  }

  async function projectPwaTasks(baseMoments) {
    if (!window.PwaSync || !window.PwaSync.enabled || !currentUser) return baseMoments;
    var tasks;
    try {
      tasks = await window.PwaSync.pending(currentUser.id);
      // Keep rejected drafts visible without presenting them as still uploading.
      if (typeof window.PwaSync.failed === 'function') {
        try { tasks = tasks.concat(await window.PwaSync.failed(currentUser.id)); } catch (_) {}
      }
    } catch (_) { return baseMoments; }
    tasks.sort(function (a, b) { return a.createdAt - b.createdAt; });
    var byId = Object.create(null);
    var ordered = baseMoments.map(function (moment) {
      var copy = Object.assign({}, moment, {
        moment_likes: (moment.moment_likes || []).slice(),
        moment_comments: (moment.moment_comments || []).slice(),
        media: (moment.media || []).slice()
      });
      byId[copy.id] = copy;
      return copy;
    });
    tasks.forEach(function (task) {
      var p = task.payload || {};
      if (task.type === 'moment.create' && p.moment) {
        var draft = p.moment;
        var created = Object.assign({}, draft, {
          profiles: currentProfile || {},
          localSync: task.status === 'failed' || task.lastError && task.status === 'queued' ? 'failed' : 'pending',
          localTaskId: task.id,
          localSyncError: task.lastError,
          media: taskMediaForView(task, draft.media),
          moment_likes: [], moment_comments: []
        });
        if (!byId[created.id]) { byId[created.id] = created; ordered.unshift(created); }
      } else if (task.type === 'moment.update' && byId[p.id]) {
        byId[p.id].content = p.content;
        byId[p.id].media = taskMediaForView(task, p.media);
        if (p.locationDirty) byId[p.id].location = p.location || null;
        byId[p.id].updated_at = p.updated_at;
        byId[p.id].localSync = task.status === 'failed' || task.lastError && task.status === 'queued' ? 'failed' : 'pending';
        byId[p.id].localTaskId = task.id;
        byId[p.id].localSyncError = task.lastError;
      } else if (task.type === 'moment.delete') {
        ordered = ordered.filter(function (moment) { if (moment.id !== p.id) return true; delete byId[p.id]; return false; });
      } else if (task.type === 'moment.visibility' && byId[p.id]) {
        Object.assign(byId[p.id], p.values || {});
      } else if (task.type === 'moment.like' && byId[p.momentId]) {
        var likes = byId[p.momentId].moment_likes;
        likes = likes.filter(function (like) { return like.user_id !== currentUser.id; });
        if (p.liked) likes.push({ user_id: currentUser.id });
        byId[p.momentId].moment_likes = likes;
      } else if (task.type === 'comment.create' && p.comment) {
        var target = byId[p.comment.moment_id];
        if (target && !target.moment_comments.some(function (comment) { return comment.id === p.comment.id; })) {
          target.moment_comments.push(Object.assign({ profiles: currentProfile || {}, moment_comment_likes: [] }, p.comment));
        }
      } else if (task.type === 'comment.delete') {
        ordered.forEach(function (moment) {
          var removed = Object.create(null);
          removed[p.id] = true;
          var changed = true;
          while (changed) {
            changed = false;
            moment.moment_comments.forEach(function (comment) {
              if (comment.parent_id && removed[comment.parent_id] && !removed[comment.id]) { removed[comment.id] = true; changed = true; }
            });
          }
          moment.moment_comments = moment.moment_comments.filter(function (comment) { return !removed[comment.id]; });
        });
      } else if (task.type === 'comment.like') {
        ordered.forEach(function (moment) {
          moment.moment_comments.forEach(function (comment) {
            if (comment.id !== p.commentId) return;
            var likes = (comment.moment_comment_likes || []).filter(function (like) { return like.user_id !== currentUser.id; });
            if (p.liked) likes.push({ user_id: currentUser.id });
            comment.moment_comment_likes = likes;
          });
        });
      }
    });
    return ordered;
  }

  async function refreshPwaProjection() {
    var generation = momentsLoadGeneration;
    var snapshot = loadedMoments;
    var view = await projectPwaTasks(snapshot);
    if (generation === momentsLoadGeneration && snapshot === loadedMoments) renderMomentSnapshot(view);
  }

  function renderMomentSnapshot(view) {
    momentMediaCache = {};
    momentDataCache = {};
    view.forEach(function (moment) {
      momentMediaCache[moment.id] = moment.media || [];
      momentDataCache[moment.id] = moment;
    });
    diffRenderMoments(view);
    reapplyPendingLikes();
  }

  function releaseTaskMedia(task) {
    if (!task || !task.id) return;
    Object.keys(pendingMediaObjectUrls).forEach(function (key) {
      if (key.indexOf(task.id + ':') !== 0) return;
      URL.revokeObjectURL(pendingMediaObjectUrls[key]);
      delete pendingMediaMimeByUrl[pendingMediaObjectUrls[key]];
      delete pendingMediaObjectUrls[key];
    });
  }

  function rememberSyncedMomentTask(task, result) {
    if (!task) return;
    var payload = task.payload || {};
    var row = result && typeof result === 'object' && !Array.isArray(result) ? result : null;
    var id = task.type === 'moment.create' ? (payload.moment && payload.moment.id) : payload.id;
    if (task.type === 'moment.like') id = payload.momentId;
    if (task.type === 'comment.create') id = payload.comment && payload.comment.moment_id;

    var index = id ? loadedMoments.findIndex(function (moment) { return moment.id === id; }) : -1;
    var previous = index >= 0 ? loadedMoments[index] : null;
    if (task.type === 'moment.create') {
      var draft = payload.moment || {};
      var created = Object.assign({}, draft, previous || {}, row || {});
      created.profiles = (row && row.profiles) || (previous && previous.profiles) || currentProfile || {};
      created.media = row && Array.isArray(row.media) ? row.media : (draft.media || []);
      created.moment_likes = previous && previous.moment_likes || [];
      created.moment_comments = previous && previous.moment_comments || [];
      if (index >= 0) loadedMoments[index] = created;
      else loadedMoments.unshift(created);
      return;
    }
    if (task.type === 'moment.delete') {
      if (index >= 0) loadedMoments.splice(index, 1);
      return;
    }
    if (task.type === 'comment.delete' || task.type === 'comment.like') {
      loadedMoments.forEach(function (moment) {
        if (task.type === 'comment.delete') {
          var removed = Object.create(null);
          removed[payload.id] = true;
          var changed = true;
          while (changed) {
            changed = false;
            (moment.moment_comments || []).forEach(function (comment) {
              if (comment.parent_id && removed[comment.parent_id] && !removed[comment.id]) {
                removed[comment.id] = true;
                changed = true;
              }
            });
          }
          moment.moment_comments = (moment.moment_comments || []).filter(function (comment) { return !removed[comment.id]; });
        } else {
          (moment.moment_comments || []).forEach(function (comment) {
            if (comment.id !== payload.commentId) return;
            var likes = (comment.moment_comment_likes || []).filter(function (like) { return like.user_id !== task.userId; });
            if (payload.liked) likes.push({ user_id: task.userId });
            comment.moment_comment_likes = likes;
          });
        }
      });
      return;
    }
    if (index < 0) return;
    var current = loadedMoments[index];
    if (task.type === 'moment.update') {
      loadedMoments[index] = Object.assign({}, current, row || {}, {
        profiles: (row && row.profiles) || current.profiles || currentProfile || {},
        moment_likes: current.moment_likes || [], moment_comments: current.moment_comments || []
      });
    } else if (task.type === 'moment.visibility') {
      Object.assign(current, payload.values || {});
    } else if (task.type === 'moment.like') {
      var likes = (current.moment_likes || []).filter(function (like) { return like.user_id !== task.userId; });
      if (payload.liked) likes.push({ user_id: task.userId });
      current.moment_likes = likes;
    } else if (task.type === 'comment.create' && payload.comment) {
      var comments = current.moment_comments || (current.moment_comments = []);
      var comment = row || payload.comment;
      if (!comments.some(function (item) { return item.id === comment.id; })) {
        comments.push(Object.assign({ profiles: currentProfile || {}, moment_comment_likes: [] }, comment));
      }
    }
  }

  function bindPwaMomentSyncEvents() {
    if (!window.PwaSync || !window.PwaSync.enabled) return;
    window.PwaSync.on('changed', function () { if (currentUser) loadMoments(); });
    ['synced', 'failure', 'retrying', 'discarded'].forEach(function (eventName) {
      window.PwaSync.on(eventName, function (detail) {
        if (!currentUser || !detail.task || detail.task.userId !== currentUser.id) return;
        if (eventName === 'synced') rememberSyncedMomentTask(detail.task, detail.result);
        if (eventName === 'discarded' && ['moment.create', 'moment.update'].includes(detail.task.type)) releaseTaskMedia(detail.task);
        loadMoments();
      });
    });
  }

  async function loadMoments(loadMore) {
    if (loadMore && (momentsLoadingMore || !momentsHasMore)) return;
    feedRetry.disabled = true;
    var requestGeneration = ++momentsLoadGeneration;
    showMomentsLoading(true);
    destroyAllSortables();
    var priorCount = loadedMoments.length;
    var targetCount = loadMore ? priorCount + momentsPageSize : Math.max(momentsPageSize, priorCount);
    if (loadMore) {
      momentsLoadingMore = true;
      updateMomentsHistoryControl();
    }
    try {
      var moments = [];
      if (loadMore) {
        moments = loadedMoments.concat(await queryMomentsPage(priorCount, targetCount - 1));
      } else {
        /* 刷新动态/评论等操作时同步刷新已载入的历史范围，不退回只显示首页。 */
        for (var offset = 0; offset < targetCount; offset += momentsPageSize) {
          var page = await queryMomentsPage(offset, Math.min(offset + momentsPageSize - 1, targetCount - 1));
          moments = moments.concat(page);
          if (page.length < momentsPageSize) break;
        }
      }
      // Ignore out-of-order responses. A later sync/auth refresh may already
      // have rendered a newer snapshot while this request was in flight.
      if (requestGeneration !== momentsLoadGeneration) return;
      loadedMoments = moments;
      momentsHasMore = moments.length === targetCount;
      var viewMoments = await projectPwaTasks(moments);
      if (requestGeneration !== momentsLoadGeneration) return;
      historyLoadFailed = false;
      setFeedStatus(null);
      renderMomentSnapshot(viewMoments);
      if (window.__blogLightbox && typeof window.__blogLightbox.reload === 'function') {
        window.__blogLightbox.reload();
      }
      hintEl.textContent = moments.length ? '共 ' + moments.length + ' 条动态' : '';
      hintEl.hidden = Boolean(moments.length);
      updateMomentsHistoryControl();
    } catch (error) {
      if (requestGeneration !== momentsLoadGeneration) return;
      if (!loadMore) {
        var fallback = await projectPwaTasks(loadedMoments).catch(function () { return loadedMoments.slice(); });
        if (requestGeneration !== momentsLoadGeneration) return;
        renderMomentSnapshot(fallback);
        if (!fallback.length) listEl.replaceChildren();
        clearTimeout(noticeTimer);
        setFeedStatus(error, fallback.length > 0);
      }
      // Never let the history sentinel fetch page two before a successful page one.
      momentsHasMore = Boolean(loadMore && error.status !== 402);
      historyLoadFailed = momentsHasMore;
      if (loadMore && error.status === 402) setFeedStatus(error, loadedMoments.length > 0);
    } finally {
      if (requestGeneration === momentsLoadGeneration) {
        momentsLoadingMore = false;
        feedRetry.disabled = false;
        showMomentsLoading(false);
        updateMomentsHistoryControl();
        if (historyObserver && !historyLoadFailed && momentsHasMore && historySentinel) {
          historyObserver.observe(historySentinel);
        }
      }
    }
  }

  feedRetry.addEventListener('click', function () { syncAuth(); });
  window.addEventListener('online', function () { if (!feedStatus.hidden) syncAuth(); });

  if (historySentinel) {
    if ('IntersectionObserver' in window) {
      historyObserver = new IntersectionObserver(function (entries) {
        if (entries.some(function (entry) { return entry.isIntersecting; }) && loadedMoments.length && momentsHasMore && !momentsLoadingMore && !historyLoadFailed) {
          historyObserver.unobserve(historySentinel);
          loadMoments(true);
        }
      }, { rootMargin: '300px 0px' });
      historyObserver.observe(historySentinel);
    }
    /* 兼容不支持 IntersectionObserver 的移动端浏览器，并在失败后等用户滚动再重试。 */
    function checkHistorySentinel() {
      if (historyLoadFailed) {
        historyLoadFailed = false;
        updateMomentsHistoryControl();
        if (historyObserver && momentsHasMore && !momentsLoadingMore) historyObserver.observe(historySentinel);
      }
      if (!historyObserver && loadedMoments.length && momentsHasMore && !momentsLoadingMore && !historyLoadFailed) {
        var rect = historySentinel.getBoundingClientRect();
        if (rect.top <= window.innerHeight + 300) loadMoments(true);
      }
    }
    window.addEventListener('scroll', checkHistorySentinel, { passive: true });
    window.addEventListener('resize', checkHistorySentinel, { passive: true });
  }

  function releaseSelectedMedia() {
    selectedMedia.forEach(function (item) {
      if (item.preview || item.file && item.url) URL.revokeObjectURL(item.preview || item.url);
    });
    selectedMedia = [];
  }

  /* ── Diff 渲染: 只重渲染数据变化的卡片, 未变卡片保持原 DOM (图片/头像不重新加载, 杜绝闪烁) ── */
  function momentKey(m) {
    var p = m.profiles || {};
    /* 用户上下文纳入 key: 登录/登出后点赞态与操作按钮需重新渲染 */
    var uid = currentUser ? currentUser.id : '';
    var role = currentProfile ? currentProfile.role : '';
    return JSON.stringify({
      u: uid + '|' + role,
      c: m.content,
      m: m.media,
      l: m.location || null,
      v: m.visibility || 'public',
      vt: m.visible_to || [],
      hf: m.hidden_from || [],
      a: p.avatar_url || '',
      n: p.display_name || p.username || '',
      sync: m.localSync || null,
      task: m.localTaskId || null,
      t: m.created_at
    });
  }

  function diffRenderMoments(moments) {
    if (!moments.length) {
      listEl.querySelectorAll('.moment-card').forEach(function (card) {
        if (cardRevealObserver) cardRevealObserver.unobserve(card);
        destroyEditSortable(card.dataset.momentId);
        revokeEditMediaBlobs(card);
        unobserveThreadsVideos(card);
        card.remove();
      });
      listEl.innerHTML = '<div class="moments-empty">还没有动态，发布第一条吧。</div>';
      return;
    }
    listEl.querySelector(".moments-empty")?.remove();
    var nextIds = {};
    moments.forEach(function (m) { nextIds[m.id] = true; });
    /* 1. 移除已不存在的卡片 (删除/可见性过滤) */
    listEl.querySelectorAll('.moment-card').forEach(function (card) {
      var id = card.dataset.momentId;
      if (!nextIds[id]) {
        if (cardRevealObserver) cardRevealObserver.unobserve(card);
        destroyEditSortable(id);
        revokeEditMediaBlobs(card);
        unobserveThreadsVideos(card);
        card.remove();
      }
    });
    /* 2. 逐条对比: key 相同 → 复用 DOM; key 不同 → 重渲染; 不存在 → 插入 (保持 desc 顺序) */
    var prevSibling = null;
    var fresh = [];
    moments.forEach(function (m) {
      var id = m.id;
      var key = momentKey(m);
      var existing = listEl.querySelector('[data-moment-id="' + id + '"]');
      if (existing && existing.dataset.ck === key) {
        syncCardCounts(m, existing);
        prevSibling = existing;
        return;
      }
      var previousPanel = existing && existing.querySelector('[data-moment-comments]');
      var holder = document.createElement('div');
      holder.innerHTML = renderMoment(m, previousPanel ? !previousPanel.hidden : undefined);
      var node = holder.firstElementChild;
      node.dataset.ck = key;
      if (existing) {
        var previousForm = previousPanel && previousPanel.querySelector('[data-moment-comment]');
        var focusedControl;
        if (previousForm) {
          if (previousForm.contains(document.activeElement)) focusedControl = document.activeElement;
          node.querySelector('[data-moment-comment]').replaceWith(previousForm);
        }
        if (cardRevealObserver) cardRevealObserver.unobserve(existing);
        destroyEditSortable(id);
        revokeEditMediaBlobs(existing);
        unobserveThreadsVideos(existing);
        existing.replaceWith(node);
        if (focusedControl) focusedControl.focus({ preventScroll: true });
      } else if (prevSibling) {
        prevSibling.after(node);
      } else {
        listEl.prepend(node);
      }
      prevSibling = node;
      fresh.push(node);
    });
    if (fresh.length) {
      fresh.forEach(function (card) {
        transformThreadsLinks(card);
        transformNeteaseLinks(card.querySelector('.moment-content'));
        markLongImages(card);
      });
      animateCardsIn(fresh);
    }
  }

  /* 复用卡片: 仅同步点赞/评论数字与点赞态 (不重渲染, 图片零重载) */
  function syncCardCounts(m, card) {
    var liked = false;
    if (currentUser && Array.isArray(m.moment_likes)) {
      liked = m.moment_likes.some(function (l) { return l.user_id === currentUser.id; });
    }
    var likeCount = (m.moment_likes && m.moment_likes.length) || 0;
    var commentCount = (m.moment_comments && m.moment_comments.length) || 0;
    var likeBtn = card.querySelector('[data-moment-like]');
    var pendingMomentLike = likeQueue.get(likeQueueKey('moment', m.id));
    if (likeBtn) {
      if (pendingMomentLike) {
        pendingMomentLike.button = likeBtn;
        applyLikeUI(likeBtn, pendingMomentLike.desired, pendingMomentLike.optimisticCount, true);
      } else {
        applyLikeUI(likeBtn, liked, likeCount, false);
      }
    }
    var toggle = card.querySelector('[data-moment-toggle-comments]');
    if (toggle) {
      var cc = toggle.querySelector('.ma-count');
      if (cc && (parseInt(cc.textContent, 10) || 0) !== commentCount) cc.textContent = commentCount;
    }
  }
  var composerOpen = false;

  function resetComposer() {
    composer.dispatchEvent(new CustomEvent('server-media:editor-closed', {bubbles:true}));
    mcInput.value = '';
    releaseSelectedMedia();
    mcMediaList.innerHTML = '';
    if (mcChooseFiles) document.getElementById('mcPublicMediaHint').hidden = true;
    mcError.hidden = true;
    resetLocState();
  }

  var mcDialog = document.getElementById('mcDialog');
  var mcClock = document.getElementById('mcClock');
  var clockFormat = new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  var clockTimer;
  function updateComposerClock() {
    clearTimeout(clockTimer);
    if (!mcDialog.open) return;
    var now = new Date();
    mcClock.dateTime = now.toISOString();
    mcClock.textContent = clockFormat.format(now);
    clockTimer = setTimeout(updateComposerClock, 60000 - now.getTime() % 60000);
  }
  var shell = window.createComposerDialog(mcDialog, composer, mcInput, showComposer, function () {
    clearTimeout(clockTimer);
    composer.hidden = true;
  });
  mcDialog.addEventListener('cancel', function (event) {
    if (event.target !== mcDialog || mcLocPanel.inert) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    closeLocPanel();
  }, true);
  document.addEventListener('visibilitychange', updateComposerClock);

  function showComposer(show, immediate) {
    if (show && !fabEl.classList.contains('is-visible')) return;
    if (!show && immediate) {
      shell.dismiss();
      resetComposer();
    } else {
      if (show === composerOpen) return;
      if (show) {
        loginWall.hidden = true;
        composer.hidden = false;
      } else closeLocPanel();
      shell.expand(show);
      if (show) updateComposerClock();
    }
    composerOpen = show;
    fabEl.setAttribute('aria-expanded', String(show));
  }

  function published() {
    if (mcDialog.open) shell.morph.style.height = shell.morph.offsetHeight + 'px';
    resetComposer();
    showComposer(false);
  }

  function renderSelectedMedia() {
    var hint = document.getElementById('mcPublicMediaHint');
    if (hint) hint.hidden = !selectedMedia.some(function (item) { return item.publicMedia; });
    mcMediaList.innerHTML = window.MomentContent.previews(selectedMedia);
  }

  function showMomentsLoading(show) {
    if (show) {
      hintEl.hidden = false;
      hintEl.innerHTML = '<span class="moments-loading"><i class="galaxy-spinner" aria-hidden="true"></i>正在加载动态…</span>';
    } else {
      if (hintEl.querySelector('.moments-loading')) {
        hintEl.hidden = true;
        hintEl.innerHTML = '';
        hintEl.style.color = '';
      }
    }
  }

  async function syncAuth() {
    var generation = ++authSyncGeneration;
    feedRetry.disabled = true;
    /* 优先读本地 session (纯本地, 无网络往返): 已登录用户刷新页面不闪登录窗 */
    var localUser = null;
    try {
      var session = await window.Auth.session();
      if (session && session.user) localUser = session.user;
    } catch (e) {}
    if (generation !== authSyncGeneration) return;
    if ((currentUser && currentUser.id) !== (localUser && localUser.id)) {
      ++momentsLoadGeneration;
      loadedMoments = [];
      renderMomentSnapshot([]);
    }
    if (localUser) {
      if (currentUser && currentUser.id !== localUser.id) showComposer(false, true);
      currentUser = localUser;
      if (window.PwaSync && window.PwaSync.enabled) window.PwaSync.resume(currentUser.id);
      loginWall.hidden = true;
      var profile = null;
      var getOwnProfile = async function () {
        var result = await window.blogSupabase.rpc('get_my_profile');
        if (result.error) throw result.error;
        var own = result.data && result.data[0];
        return own && own.id === localUser.id ? own : null;
      };
      try {
        profile = await getOwnProfile();
      } catch (e) {
        /* 网络抖动兜底: 重试一次 — 仍失败则不强制隐藏发送框 (修复输入框偶尔消失) */
        try {
          profile = await getOwnProfile();
        } catch (e2) {
          profile = null;
        }
      }
      if (generation !== authSyncGeneration) return;
      currentProfile = profile;
      var canPublish = window.BlogAuth && window.BlogAuth.canPublishMoments(currentUser, currentProfile);
      if (fabEl) fabEl.classList.toggle('is-visible', !!canPublish);
      if (canPublish && window.location?.hash === '#compose') {
        history.replaceState(history.state, '', location.pathname + location.search);
        showComposer(true);
      }
      if (!canPublish && currentProfile !== null) showComposer(false, true);
    } else {
      currentUser = null;
      currentProfile = null;
      if (fabEl) fabEl.classList.remove('is-visible');
      if (window.PwaSync && window.PwaSync.enabled) window.PwaSync.resume(null);
      loginWall.hidden = feedRestricted;
      showComposer(false, true);
    }
    if (generation === authSyncGeneration) await loadMoments();
  }

  mcPublishBtn.addEventListener('click', async function () {
    if (hasPendingAttachment(composer)) return;
    var content = mcInput.value.trim();
    if (!content && !selectedMedia.length) {
      mcError.textContent = '写点什么或添加媒体后再发布。';
      mcError.hidden = false;
      return;
    }
    var authorId = currentUser && currentUser.id;
    if (!authorId) return;
    mcPublishBtn.disabled = true;
    mcError.hidden = true;
    if (window.PwaSync && window.PwaSync.enabled) {
      try {
        var draftId = window.PwaSync.uuid();
        var draftMedia = selectedMedia.map(function (item, index) {
          return item.file
            ? { file: item.file, fileName: item.file.name, fileType: item.file.type, lastModified: item.file.lastModified || Date.now(), operationId: item.operationId || (draftId + '-' + index), publicMedia: item.publicMedia }
            : (item.prepared ? {url:item.url, file:item.prepared, fileType:item.type} : item.url);
        });
        var draft = {
          id: draftId,
          user_id: currentUser.id,
          content: content,
          media: draftMedia,
          location: selectedLocation,
          created_at: new Date().toISOString()
        };
        await window.PwaSync.enqueue(currentUser.id, 'moment.create', { moment: draft });
        published();
        await refreshPwaProjection();
      } catch (queueError) {
        mcError.textContent = queueError.message || '本机无法保存待办；内容仍保留在编辑框中。';
        mcError.hidden = false;
      } finally {
        mcPublishBtn.disabled = false;
      }
      return;
    }
    mcPublishBtn.textContent = '发布中…';
    try {
      var media = [];
      for (var i = 0; i < selectedMedia.length; i++) {
        var item = selectedMedia[i];
        if (item.file) {
          var uploaded = item.publicMedia
            ? (item.uploaded || (item.uploaded = await window.Admin.uploadPublicMedia(item.file, {operationId:item.operationId, expectedUserId:authorId})))
            : await window.Admin.uploadMedia(item.file);
          media.push(uploaded.public_url || uploaded);
        } else {
          media.push(item.url);
        }
      }
      await waitForServerMedia(media);
      if (!currentUser || currentUser.id !== authorId) throw new Error('登录状态已变更，请重新发布。');
      var result = await window.blogSupabase
        .from('moments')
        .insert({ user_id: authorId, content: content, media: media, location: selectedLocation })
        .select();
      if (result.error) throw result.error;
      published();
      if (window.showMobileToast) window.showMobileToast('动态已发布');
      await loadMoments();
    } catch (error) {
      mcError.textContent = error.status === 425 ? '附件正在部署，内容已保留。请稍后再次发布。' : (error.message || '发布失败，请重试。');
      mcError.hidden = false;
    } finally {
      mcPublishBtn.disabled = false;
      mcPublishBtn.textContent = '发布';
    }
  });

  mcCancelBtn.addEventListener('click', function () { showComposer(false); });

  if (mcFileInput) mcFileInput.addEventListener('change', function () {
    var add = function (file, type) {
      var url = /image\/hei[cf]/.test(type) ? '' : URL.createObjectURL(file);
      selectedMedia.push({ file: file, url: url, type: type || file.type, publicMedia:!!mcChooseFiles, operationId:crypto.randomUUID() });
    };
    if (mcChooseFiles) publicFileSelection(this, mcError, add);
    else Array.from(this.files).forEach(function (file) { add(file); });
    renderSelectedMedia();
    this.value = '';
  });

  mcMediaList.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-remove-media]');
    if (btn) {
      var removed = selectedMedia.splice(Number(btn.dataset.removeMedia), 1)[0];
      if (removed && (removed.preview || removed.file && removed.url)) URL.revokeObjectURL(removed.preview || removed.url);
      renderSelectedMedia();
    }
  });

  async function waitForServerMedia(urls) {
    await Promise.all(urls.filter(serverAttachment).map(function (url) { return window.GitHubMedia.published(url); }));
  }

  function hasPendingAttachment(editor) {
    if (!editor || !editor.querySelector('[data-media-pending]')) return false;
    flashNotice('请先添加或移除正在预览的附件。');
    return true;
  }

  function attachmentEditor(trigger) {
    if (!currentUser || !trigger.isConnected || trigger.closest('[hidden]')) return null;
    if (composer.contains(trigger) && trigger.dataset.serverMediaPurpose === 'moment') {
      return currentProfile && ['superadmin','author'].includes(currentProfile.role) ? composer : null;
    }
    var panel = trigger.closest('.moment-edit-panel');
    var card = panel && panel.closest('.moment-card');
    var moment = card && momentDataCache[card.dataset.momentId];
    return moment && (!moment.visibility || moment.visibility === 'public') && canManageMoment(moment) ? panel : null;
  }

  root.addEventListener('server-media:before-publish', function (e) {
    if (!attachmentEditor(e.target) || (e.detail.owner && currentUser.id !== e.detail.owner)) e.preventDefault();
    else e.detail.owner = currentUser.id;
  });
  root.addEventListener('server-media:published', function (e) {
    var editor = attachmentEditor(e.target);
    var url = e.detail.url;
    var attachment = serverAttachment(url);
    if (!editor || !attachment) return;
    if (editor === composer) {
      if (!selectedMedia.some(function (item) { return item.url === url; })) {
        selectedMedia.push({ url:url, prepared:e.detail.blob, preview:URL.createObjectURL(e.detail.blob), type:e.detail.blob.type });
        renderSelectedMedia();
      }
    } else {
      var list = editor.querySelector('[data-edit-media-list]');
      if (!Array.from(list.children).some(function (item) { return item.dataset.url === url; })) {
        list.insertAdjacentHTML('beforeend', editMediaItemHtml(url, true));
        var item = list.lastElementChild;
        item.classList.add('is-new');
        item.dataset.fileUid = 'e' + (++editMediaSeq);
        editMediaFiles[item.dataset.fileUid] = e.detail.blob;
        var preview = item.querySelector('img,video');
        preview.src = URL.createObjectURL(e.detail.blob);
        if (preview.tagName === 'VIDEO') { preview.removeAttribute('poster'); preview.preload = 'metadata'; }
        refreshEditSortable(editor);
      }
    }
    flashNotice(e.detail.originalQueued ? '附件已添加，原图已暂存在本机。' : '附件已添加。', 'success');
  });

  var momentDataCache = {};

  /*
   * 点赞采用“本地状态机 + 延迟提交”:
   * - 点击先更新 DOM，按钮绝不因网络请求而锁死；
   * - 220ms 内的连续点击合并为最后意图；
   * - 请求竞态不会覆盖用户后来做出的选择；
   * - 只有在没有更新意图时，失败才回滚到最近一次已提交状态。
   */
  var likeQueue = new Map();
  var LIKE_FLUSH_DELAY = 220;

  function likeQueueKey(kind, id) { return kind + ':' + id; }

  function findLikeButton(kind, id) {
    var selector = kind === 'comment' ? '[data-cmt-like]' : '[data-moment-like]';
    var attr = kind === 'comment' ? 'cmtLike' : 'momentLike';
    var nodes = listEl.querySelectorAll(selector);
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].dataset[attr] === String(id)) return nodes[i];
    }
    return null;
  }

  function applyLikeUI(button, liked, count, pending, fromPress) {
    if (!button) return;
    button.classList.toggle('is-liked', Boolean(liked));
    button.setAttribute('aria-pressed', String(Boolean(liked)));
    var countEl = button.querySelector('.lk-count');
    var previous = Number(countEl.dataset.count);
    count = Number.isFinite(count) ? Math.max(0, count) : previous;
    button.setAttribute('aria-label', likeLabel(button.hasAttribute('data-cmt-like'), liked, count));
    if (pending) {
      button.setAttribute('aria-busy', 'true');
      button.dataset.likePending = 'true';
    } else {
      button.removeAttribute('aria-busy');
      delete button.dataset.likePending;
    }
    var glyph = button.querySelector('.lk-glyph');
    if (!liked || fromPress) glyph.toggleAttribute('data-on', liked);
    if (count === previous) return;
    countEl.dataset.count = String(count);

    var animate = fromPress && !window.matchMedia('(prefers-reduced-motion: reduce)').matches && typeof glyph.animate === 'function';
    var direction = count > previous ? 100 : -100;
    // Bencho's Roll: count from the right and animate only the places that changed.
    var old = likeDigits(previous);
    var digits = likeDigits(count);
    var wheels = Array.from(countEl.children);
    while (wheels.length > digits.length) wheels.shift().remove();
    while (wheels.length < digits.length) {
      var wheel = document.createElement('span');
      wheel.className = 'lk-wheel';
      countEl.prepend(wheel);
      wheels.unshift(wheel);
    }
    digits.forEach(function (digit, index) {
      var place = digits.length - index - 1;
      var before = old[old.length - place - 1];
      var wheel = wheels[index];
      if (before === digit && wheel.firstChild) return;
      var next = document.createElement('span');
      next.className = 'lk-digit';
      next.textContent = digit;
      wheel.replaceChildren(next);
      if (!animate || digit === ',') return;
      var options = { duration: 420, easing: 'cubic-bezier(.22, 1, .36, 1)', delay: place * 40, fill: 'backwards' };
      next.animate([{ transform: 'translateY(' + direction + '%)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }], options);
      if (before === undefined || before === ',') return;
      var exit = document.createElement('span');
      exit.className = 'lk-digit lk-digit--exit';
      exit.textContent = before;
      wheel.appendChild(exit);
      exit.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: 'translateY(' + -direction + '%)', opacity: 0 }], options)
        .finished.then(function () { exit.remove(); }, function () { exit.remove(); });
    });
  }

  function reapplyPendingLikes() {
    likeQueue.forEach(function (state) {
      var button = findLikeButton(state.kind, state.id);
      if (button) {
        state.button = button;
        applyLikeUI(button, state.desired, state.optimisticCount, true);
      }
    });
  }

  function makeLikeRequest(kind, id, desired, userId) {
    var table = kind === 'comment' ? 'moment_comment_likes' : 'moment_likes';
    var column = kind === 'comment' ? 'comment_id' : 'moment_id';
    var query = window.blogSupabase.from(table);
    if (!desired) return query.delete().eq(column, id).eq('user_id', userId);
    var row = { user_id: userId };
    row[column] = id;
    return query.upsert(row, { onConflict: column + ',user_id' });
  }

  function scheduleLikeFlush(state) {
    clearTimeout(state.timer);
    state.timer = setTimeout(function () { flushLikeQueue(state.key); }, LIKE_FLUSH_DELAY);
  }

  function flushLikeQueue(key) {
    var state = likeQueue.get(key);
    if (!state || state.inFlight || !currentUser) return;
    if (state.desired === state.committed) {
      likeQueue.delete(key);
      applyLikeUI(state.button || findLikeButton(state.kind, state.id), state.desired, state.optimisticCount, false);
      return;
    }
    state.inFlight = true;
    var sentDesired = state.desired;
    var sentVersion = state.version;
    var sentCount = state.optimisticCount;
    makeLikeRequest(state.kind, state.id, sentDesired, currentUser.id)
      .then(function (result) {
        if (result && result.error) throw result.error;
        state.committed = sentDesired;
        state.committedCount = sentCount;
      })
      .catch(function (error) {
        /* 用户在请求期间又点过按钮时，不允许旧请求回滚新状态。 */
        if (state.version === sentVersion && state.desired === sentDesired) {
          state.desired = state.committed;
          state.optimisticCount = state.committedCount;
          var button = state.button || findLikeButton(state.kind, state.id);
          applyLikeUI(button, state.committed, state.committedCount, false);
          likeQueue.delete(key);
          flashNotice('点赞失败：' + ((error && error.message) || error));
        }
      })
      .finally(function () {
        var current = likeQueue.get(key);
        if (!current) return;
        current.inFlight = false;
        if (current.version !== sentVersion || current.desired !== sentDesired) {
          scheduleLikeFlush(current);
        } else {
          likeQueue.delete(key);
          applyLikeUI(current.button || findLikeButton(current.kind, current.id), current.desired, current.optimisticCount, false);
        }
      });
  }

  function queueLike(kind, id, button) {
    var currentlyLiked = button.classList.contains('is-liked');
    var currentCount = Number(button.querySelector('.lk-count').dataset.count);
    var key = likeQueueKey(kind, id);
    var state = likeQueue.get(key);
    if (!state) {
      state = {
        key: key,
        kind: kind,
        id: String(id),
        button: button,
        committed: currentlyLiked,
        desired: currentlyLiked,
        committedCount: currentCount,
        optimisticCount: currentCount,
        version: 0,
        inFlight: false,
        timer: null
      };
      likeQueue.set(key, state);
    }
    var nextLiked = !currentlyLiked;
    state.button = button;
    state.desired = nextLiked;
    state.optimisticCount = Math.max(0, currentCount + (nextLiked ? 1 : -1));
    state.version += 1;
    applyLikeUI(button, nextLiked, state.optimisticCount, true, true);
    if (window.PwaSync && window.PwaSync.enabled) {
      var operationVersion = state.version;
      var likePayload = kind === 'comment'
        ? { commentId: String(id), momentId: button.dataset.cmtMoment || '', liked: nextLiked }
        : { momentId: String(id), liked: nextLiked };
      var likeTaskType = kind === 'comment' ? 'comment.like' : 'moment.like';
      window.PwaSync.enqueue(currentUser.id, likeTaskType, likePayload, 'like:' + kind + ':' + id)
        .then(function () {
          state.committed = nextLiked;
          state.committedCount = state.optimisticCount;
          if (state.version === operationVersion) likeQueue.delete(key);
          refreshPwaProjection();
        })
        .catch(function (error) {
          if (state.version !== operationVersion) return;
          state.desired = state.committed;
          state.optimisticCount = state.committedCount;
          applyLikeUI(state.button || findLikeButton(state.kind, state.id), state.committed, state.committedCount, false);
          likeQueue.delete(key);
          flashNotice('无法保存这次点赞：' + (error.message || error));
        });
      return;
    }
    scheduleLikeFlush(state);
  }

  /* ── 动态可见性 (管理员): 公开 / 只让谁看 / 不让谁看 ──
     成熟模式: 服务端 RLS 强制过滤 (moments_select 策略), 前端仅选择用户 */
  function openMomentVisibility(moment) {
    var vis = moment.visibility || 'public';
    var visibleTo = Array.isArray(moment.visible_to) ? moment.visible_to : [];
    var hiddenFrom = Array.isArray(moment.hidden_from) ? moment.hidden_from : [];
    var overlay = document.createElement('div');
    overlay.className = 'moment-vis-overlay';
    overlay.innerHTML =
      '<div class="moment-vis-panel">' +
        '<div class="mv-head"><span class="mono mv-title">[ 动态可见性 ]</span>' +
        '<button type="button" class="mv-close" aria-label="关闭">×</button></div>' +
        '<div class="mv-mode">' +
          '<label class="mv-mode-opt' + (vis === 'public' ? ' on' : '') + '"><input type="radio" name="mv-mode" value="public"' + (vis === 'public' ? ' checked' : '') + '>公开</label>' +
          '<label class="mv-mode-opt' + (vis === 'whitelist' ? ' on' : '') + '"><input type="radio" name="mv-mode" value="whitelist"' + (vis === 'whitelist' ? ' checked' : '') + '>只让谁看</label>' +
          '<label class="mv-mode-opt' + (vis === 'blacklist' ? ' on' : '') + '"><input type="radio" name="mv-mode" value="blacklist"' + (vis === 'blacklist' ? ' checked' : '') + '>不让谁看</label>' +
        '</div>' +
        '<div class="mv-hint mono">公开 = 所有人可见 · 只让谁看 = 仅选中用户 · 不让谁看 = 除选中用户外</div>' +
        '<div class="mv-list" data-mv-list><div class="mv-loading mono">加载用户列表…</div></div>' +
        '<div class="mv-foot"><button type="button" class="mv-save">保存</button><button type="button" class="mv-cancel">取消</button></div>' +
      '</div>';
    document.body.appendChild(overlay);

    var listEl = overlay.querySelector('[data-mv-list]');
    var saveBtn = overlay.querySelector('.mv-save');

    function renderUsers(users) {
      listEl.innerHTML = users.map(function (u) {
        var id = u.id;
        var name = u.display_name || u.username || u.email || '用户';
        var onV = visibleTo.indexOf(id) >= 0;
        var onH = hiddenFrom.indexOf(id) >= 0;
        return '<div class="mv-user' + (onV ? ' v-on' : '') + (onH ? ' h-on' : '') + '" data-uid="' + escapeHtml(id) + '">' +
          '<div class="mv-uin"><span class="mv-name">' + escapeHtml(name) + '</span>' +
          '<span class="mv-mail mono">' + escapeHtml(u.email || '') + '</span></div>' +
          '<div class="mv-acts">' +
          '<button type="button" class="mv-act mv-act-v" data-mv-allow title="只让此用户看">只让</button>' +
          '<button type="button" class="mv-act mv-act-h" data-mv-block title="不让此用户看">不让</button>' +
          '</div></div>';
      }).join('') || '<div class="mv-empty mono">无用户</div>';
      /* 用户行 stagger 入场 */
      var rows = listEl.querySelectorAll('.mv-user');
      rows.forEach(function (row, i) {
        row.style.transitionDelay = (i * 26) + 'ms';
        requestAnimationFrame(function () { row.classList.add('in'); });
      });
      setTimeout(function () {
        rows.forEach(function (row) { row.style.transitionDelay = ''; });
      }, rows.length * 26 + 400);
    }
    window.Admin.getAllUsers().then(function (users) {
      renderUsers(users || []);
    }).catch(function (e) {
      listEl.innerHTML = '<div class="mv-empty mono">用户列表加载失败：' + escapeHtml(e.message || e) + '</div>';
    });

    function toggleUser(row, kind) {
      if (kind === 'v') {
        row.classList.toggle('v-on');
        row.classList.toggle('h-on', false);
      } else {
        row.classList.toggle('h-on');
        row.classList.toggle('v-on', false);
      }
    }
    function close() {
      overlay.classList.remove('show');
      setTimeout(function () { overlay.remove(); }, 240);
    }
    function save() {
      if (saveBtn.disabled) return;
      var modeEl = overlay.querySelector('input[name="mv-mode"]:checked');
      var mode = modeEl ? modeEl.value : 'public';
      var vUsers = [], hUsers = [];
      listEl.querySelectorAll('.mv-user').forEach(function (row) {
        if (row.classList.contains('v-on')) vUsers.push(row.dataset.uid);
        if (row.classList.contains('h-on')) hUsers.push(row.dataset.uid);
      });
      if (mode !== 'public' && (moment.media || []).some(window.Admin.isPublicMediaUrl)) {
        flashNotice('请先移除动态中的公开附件，再到媒体库删除不再公开的文件。');
        return;
      }
      var payload = {
        visibility: mode,
        visible_to: vUsers,
        hidden_from: hUsers,
        updated_at: new Date().toISOString()
      };
      saveBtn.disabled = true;
      if (window.PwaSync && window.PwaSync.enabled) {
        window.PwaSync.enqueue(currentUser.id, 'moment.visibility', { id: moment.id, values: payload }, 'visibility:' + moment.id)
          .then(function () {
            close();
            return refreshPwaProjection();
          })
          .catch(function (err) {
            flashNotice('本机无法保存设置：' + (err.message || err));
            saveBtn.disabled = false;
          });
        return;
      }
      saveBtn.textContent = '保存中…';
      window.blogSupabase.from('moments').update(payload).eq('id', moment.id)
        .then(function (r) {
          if (r.error) throw r.error;
          flashNotice('可见性已更新', 'success');
          close();
          loadMoments();
        })
        .catch(function (err) {
          flashNotice('保存失败：' + (err.message || err));
          saveBtn.disabled = false;
          saveBtn.textContent = '保存';
        });
    }
    /* 入场: 双 rAF 保证过渡触发 */
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { overlay.classList.add('show'); });
    });
    /* 模式切换: 高亮跟随 */
    overlay.addEventListener('change', function (e) {
      if (e.target && e.target.name === 'mv-mode') {
        overlay.querySelectorAll('.mv-mode-opt').forEach(function (l) {
          l.classList.toggle('on', !!l.querySelector('input').checked);
        });
      }
    });
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) { close(); return; }
      if (e.target.closest('.mv-close') || e.target.closest('.mv-cancel')) { close(); return; }
      var allowBtn = e.target.closest('[data-mv-allow]');
      if (allowBtn) { toggleUser(allowBtn.closest('.mv-user'), 'v'); return; }
      var blockBtn = e.target.closest('[data-mv-block]');
      if (blockBtn) { toggleUser(blockBtn.closest('.mv-user'), 'h'); return; }
      if (e.target.closest('.mv-save')) { save(); return; }
    });
  }

  /* ── 动态图片放大: 独立 GLightbox 实例 (selector: null, 纯 JS API 驱动)
     官方文档模式: setElements([{href,type}]) + openAt(index)
     该动态全部图片 (含收起的 +N) 构成画廊 → 左右键浏览完整, 与文章图实例完全隔离
     关键: 原生 glightbox 把 click 监听直接绑定在 img 元素上 (目标阶段先执行),
     必须在 document 捕获阶段拦截 (stopPropagation) 才能阻止原生 9 张画廊抢先打开 */
  var momentsLightbox = null;
  var momentMediaCache = {};
  var glightboxLibPromise = null;
  var loaderTimer = null;
      var trackpadSwipeCleanup = null;

  /* ── 触控板手势 (lightbox 打开时启用):
     横向: 手指左滑下一张/右滑上一张 (与触摸一致) + preventDefault 禁用浏览器历史手势 */
  function enableTrackpadSwipe(lightbox) {
    var lastSwipe = 0;
    function onWheel(e) {
      e.preventDefault();
      var dx = e.deltaX;
      var dy = e.deltaY;
      var now = Date.now();
      if (Math.abs(dx) > 30 && Math.abs(dx) > Math.abs(dy)) {
        if (now - lastSwipe > 320) {
          lastSwipe = now;
          /* 手指左滑(dx>0, 自然滚动内容右移) → 下一张 — 与触摸手势方向一致 */
          if (dx > 0) lightbox.nextSlide();
          else lightbox.prevSlide();
        }
      }
    }
    document.addEventListener('wheel', onWheel, { passive: false });
    return function () { document.removeEventListener('wheel', onWheel); };
  }



  function isVideoUrl(url) {
    if (pendingMediaMimeByUrl && /^video\//i.test(pendingMediaMimeByUrl[url] || '')) return true;
    var path = String(url).split('?')[0].split('#')[0];
    var ext = path.split('.').pop().toLowerCase();
    return ['mp4', 'webm', 'ogg', 'mov', 'm4v'].indexOf(ext) >= 0;
  }

  /* 预览图 URL: 上传时约定 preview- 前缀 (旧数据无预览文件时 404 回退原图) */
  function mediaPreviewUrl(url) {
    var u = String(url);
    if (/^(blob:|data:)/.test(u)) return u;
    var i = u.lastIndexOf('/');
    if (i < 0) return u;
    return u.slice(0, i + 1) + 'preview-' + u.slice(i + 1);
  }

  function momentAttachmentHtml(media, momentId, useLegacyPreview) {
    if (media.download) return '<img data-heic data-reviewed src="' + escapeHtml(media.full) + '" data-orig="' + escapeHtml(media.full) +
      '" alt="" loading="lazy" decoding="async"><a class="btn media-download" href="' + escapeHtml(media.full + '?download') + '" download>下载 HEIC / HEIF 原图</a>';
    var dimensions = media.w && media.h ? ' width="' + media.w + '" height="' + media.h + '"' : '';
    if (isVideoUrl(media.full)) {
      return '<video src="' + escapeHtml(media.full) + '" controls playsinline preload="none"' + dimensions + (media.poster ? ' poster="' + escapeHtml(media.poster) + '"' : '') + '></video>';
    }
    var src = media.preview || (useLegacyPreview && !media.reviewed ? mediaPreviewUrl(media.full) : media.full);
    return '<img data-gallery="moment-' + momentId + '" src="' + escapeHtml(src) + '" data-orig="' + escapeHtml(media.full) + '"' +
      (media.reviewed ? ' data-reviewed' : '') + dimensions + ' alt="" loading="lazy" decoding="async">';
  }

  function displayAttachments(card) {
    var id = card.dataset.momentId;
    var moment = momentDataCache[id];
    return (momentMediaCache[id] || []).map(function (url) {
      return mediaForDisplay(url, !moment || !moment.visibility || moment.visibility === 'public');
    });
  }

  function loadGlightboxLib() {
    if (window.GLightbox) return Promise.resolve(window.GLightbox);
    if (glightboxLibPromise) return glightboxLibPromise;
    glightboxLibPromise = new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = new URL('vendor/glightbox-3.3.0.min.js', siteRoot).href;
      s.onload = function () { resolve(window.GLightbox); };
      s.onerror = function () { resolve(null); };
      document.head.appendChild(s);
    });
    return glightboxLibPromise;
  }

  function hideMomentsLoader() {
    var loader = document.querySelector('.gloader');
    if (loader) loader.style.display = 'none';
  }

  function scheduleLoaderTimeout() {
    if (loaderTimer) clearTimeout(loaderTimer);
    loaderTimer = setTimeout(hideMomentsLoader, 12000);
  }

  /* 放大查看页码计数 (1 / N): 注入到 glightbox 容器左上角, 随翻页更新 */
  function updateLightboxCounter() {
    var body = document.getElementById('glightbox-body');
    if (!body) return;
    var total = momentsLightbox && momentsLightbox.elements ? momentsLightbox.elements.length : 0;
    var c = body.querySelector('.gcounter');
    if (total <= 1) {
      if (c) c.style.display = 'none';
      return;
    }
    if (!c) {
      c = document.createElement('div');
      c.className = 'gcounter';
      var g = body.querySelector('.gcontainer');
      (g || body).appendChild(c);
    }
    var idx = (typeof momentsLightbox.getActiveSlideIndex === 'function'
      ? momentsLightbox.getActiveSlideIndex() : 0) + 1;
    c.textContent = idx + ' / ' + total;
    c.style.display = '';
  }

  function hideLightboxCounter() {
    var body = document.getElementById('glightbox-body');
    var c = body && body.querySelector('.gcounter');
    if (c) c.style.display = 'none';
  }

  function getMomentsLightbox() {
    if (window.GLightbox && !momentsLightbox) {
      momentsLightbox = window.GLightbox({
        selector: null,
        keyboardNavigation: true,
        touchNavigation: true,
        loop: false,
        zoomable: true,
        draggable: true,
        preload: true,
        openEffect: 'zoom',
        closeEffect: 'zoom'
      });
      /* 触控板横滑: 打开时启用, 关闭时移除 */
      momentsLightbox.on('open', function () {
        if (!trackpadSwipeCleanup) trackpadSwipeCleanup = enableTrackpadSwipe(momentsLightbox);
        updateLightboxCounter();
      });
      momentsLightbox.on('close', function () {
        if (trackpadSwipeCleanup) { trackpadSwipeCleanup(); trackpadSwipeCleanup = null; }
        hideLightboxCounter();
      });
      /* 翻页: 同步右下角页码计数 (1 / N) */
      momentsLightbox.on('slide_changed', function () {
        updateLightboxCounter();
      });
      /* 加载动画条件控制: 仅在放大查看且图片未加载完成时显示, 否则强制关闭 */
      momentsLightbox.on('slide_before_load', function () {
        scheduleLoaderTimeout();
      });
      momentsLightbox.on('slide_after_load', function () {
        if (loaderTimer) clearTimeout(loaderTimer);
        hideMomentsLoader();
      });
      /* 图片加载失败兜底: glightbox 无 onerror 处理, loader 会永远显示 */
      momentsLightbox.on('slide_before_load', function (data) {
        setTimeout(function () {
          var slideNode = data && data.slideNode;
          var img = slideNode && slideNode.querySelector('.gslide-media img');
          if (!img) return;
          img.addEventListener('error', function () {
            if (loaderTimer) clearTimeout(loaderTimer);
            hideMomentsLoader();
            var media = slideNode.querySelector('.gslide-media');
            if (media) {
              media.innerHTML = '<div class="gslide-error">图片加载失败</div>';
            }
          }, { once: true });
        }, 0);
      });
    }
    return momentsLightbox;
  }

  /* 终极兜底: glightbox 不可用时, 把收起图展开渲染进预览 */
  function expandMomentMedia(card) {
    var allMedia = displayAttachments(card);
    var wrap = card.querySelector('.moment-media');
    if (!wrap || allMedia.length <= 9 || !wrap.querySelector('.mm-more-badge')) return false;
    var extraHtml = allMedia.slice(9).map(function (media) {
      return '<div class="media-frame media-frame--grid' + (isVideoUrl(media.full) ? ' loaded' : '') + '" data-frame>' +
        '<span class="media-spinner" aria-hidden="true"><i class="galaxy-spinner"></i></span>' + momentAttachmentHtml(media, card.dataset.momentId, true) + '</div>';
    }).join('');
    wrap.insertAdjacentHTML('beforeend', extraHtml);
    var more = wrap.querySelector('.moment-media-more');
    if (more) {
      var badge = more.querySelector('.mm-more-badge');
      if (badge) badge.remove();
    }
    markLongImages();
    flashNotice('已展开全部图片', 'success');
    return true;
  }

  function openMomentLightbox(img) {
    var card = img.closest('.moment-card');
    if (!card) return false;
    var images = displayAttachments(card).filter(function (media) { return !media.download && !isVideoUrl(media.full); })
      .map(function (media) { return media.full; });
    if (!images.length) return false;
    var startAt = Math.max(0, images.indexOf(img.dataset.orig));
    var lb = getMomentsLightbox();
    if (lb) {
      lb.setElements(images.map(function (url) {
        return { href: url, type: 'image' };
      }));
      lb.openAt(startAt);
      return true;
    }
    /* glightbox 未就绪: 按需加载, 失败则展开预览兜底 */
    loadGlightboxLib().then(function () {
      var loaded = getMomentsLightbox();
      if (loaded) {
        loaded.setElements(images.map(function (url) {
          return { href: url, type: 'image' };
        }));
        loaded.openAt(startAt);
      } else {
        expandMomentMedia(card);
      }
    });
    return true;
  }

  /* 动态图片点击: document 捕获阶段拦截 (先于 img 元素上的 glightbox 原生监听)
     stopPropagation 阻止事件到达目标阶段 → 原生 9 张画廊不会抢先打开 */
  document.addEventListener('click', function (e) {
    var mediaImg = e.target.closest('.moment-media img');
    if (!mediaImg) {
      var moreBox = e.target.closest('.moment-media-more');
      if (moreBox) mediaImg = moreBox.querySelector('img');
    }
    if (mediaImg && !mediaImg.hasAttribute('data-heic')) {
      e.stopPropagation();
      e.preventDefault();
      openMomentLightbox(mediaImg);
    }
  }, true);

  /* 媒体加载状态: 隐藏 spinner (等大占位完成) + 单图锁定真实比例 + preview 404 回退原图
     load/error 不冒泡 → 捕获阶段委托 */
  listEl.addEventListener('load', function (e) {
    var el = e.target;
    if (!el || el.tagName !== 'IMG') return;
    /* 串文卡片媒体: 加载完成后标记已载 (淡入) 并重排等高校对 */
    if (el.closest('.threads-card')) {
      el.classList.add('is-loaded');
      layoutThreadsMedia(el.closest('.threads-card'));
      return;
    }
    /* 头像: 加载完成淡入 (尺寸固定, 零跳变) */
    if (el.classList.contains('moment-avatar') || el.classList.contains('mc-avatar')) {
      el.classList.add('is-loaded');
      return;
    }
    var frame = el.closest('.media-frame');
    if (frame) frame.classList.add('loaded');
    if (!el.hasAttribute('data-reviewed') && el.src.indexOf('/preview-') < 0) buildPreviewForLegacy(el);
    /* 单图 (非网格): 加载完成锁定真实宽高比 — 占位与最终等大 */
    if (frame && !frame.classList.contains('media-frame--grid') && el.naturalWidth) {
      sizeFrame(frame, el.naturalWidth, el.naturalHeight);
    }
    markLongImages();
  }, true);

  /* 串文卡片图片加载失败兜底: 结束骨架脉动 (fbcdn 签名 URL 过期属已知情况), 不无限闪烁 */
  listEl.addEventListener('error', function (e) {
    var el = e.target;
    if (!el || el.tagName !== 'IMG') return;
    if (el.closest('.threads-card')) {
      el.classList.add('is-loaded', 'is-broken');
    }
  }, true);
  /* 单图准确占位: 预读真实宽高比 → frame 占位准确 → 缓存命中立即显示 (零跳变)
     sizeFrame: aspect-ratio 不可动画, 显式 height(px) 参与过渡 → 120px 占位平滑展开到真实高度 */
  function sizeFrame(frame, w, h) {
    if (!frame || !w || !h || frame.classList.contains('media-frame--grid')) return;
    var targetH = Math.max(1, Math.round(frame.clientWidth * h / w));
    frame.style.aspectRatio = w + ' / ' + h;
    frame.style.height = targetH + 'px';
    frame.style.minHeight = '0';
    frame.classList.add('sized');
  }

  /* ── 旧数据自动补建预览图 ──
     历史动态无 preview 文件 → 原图(6MB+)回退导致滚动卡顿。
     管理员浏览时后台压缩原图并上传 preview (600px webp), 一次性, 之后全部优化生效 */
  async function buildPreviewForLegacy(img) {
    if (!window.BlogStorage || !window.Admin || !currentProfile || currentProfile.role !== 'superadmin') return;
    /* 仅 ≥4 张的动态补建 (1-3 张保持原图不压缩) */
    var card = img.closest('.moment-card');
    var mediaLen = card ? (momentMediaCache[card.dataset.momentId] || []).length : 0;
    if (mediaLen <= 3) return;
    var url = img.currentSrc || img.src;
    if (!url || url.indexOf('blob:') === 0 || url.indexOf('/preview-') >= 0) return;
    if (img.dataset.previewBuilt) return;
    img.dataset.previewBuilt = '1';
    try {
      var storage = window.BlogStorage.from('media');
      var base = storage.getPublicUrl('').data.publicUrl;
      // Only build beside the source; migrated and legacy storage may coexist.
      if (url.indexOf(base) !== 0) return;
      var pathPart = decodeURIComponent(url.slice(base.length).split(/[?#]/)[0]);
      var slash = pathPart.lastIndexOf('/');
      var previewPath = pathPart.slice(0, slash + 1) + 'preview-' + pathPart.slice(slash + 1);
      var previewUrl = storage.getPublicUrl(previewPath).data.publicUrl;
      var existing = await fetch(previewUrl, { method: 'HEAD' });
      if (existing.status !== 404) return;
      var response = await fetch(url);
      if (!response.ok) return;
      var blob = await response.blob();
      var file = new File([blob], pathPart.split('/').pop(), { type: blob.type });
      var pair = await window.Admin.compressImage(file);
      if (!pair || !pair.preview) return;
      var result = await storage.upload(previewPath, pair.preview, {
        upsert: false, contentType: pair.preview.type, cacheControl: '3600'
      });
      if (!result.error && img.isConnected) {
        img.src = previewUrl;
        img.dataset.previewBuilt = '2';
      }
    } catch (_) {}
  }

  /* 视频元数据就绪 → 隐藏 spinner */
  listEl.addEventListener('loadeddata', function (e) {
    var el = e.target;
    if (el && el.tagName === 'VIDEO') {
      if (el.closest('.threads-card')) {
        el.classList.add('is-loaded');
        if (!el.dataset.thSeekedPoster) {
          el.dataset.thSeekedPoster = '1';
          try { if (el.currentTime < 0.001) el.currentTime = 0.001; } catch (_) {}
        }
        layoutThreadsMedia(el.closest('.threads-card'));
        return;
      }
      var frame = el.closest('.media-frame');
      if (frame) frame.classList.add('loaded');
    }
  }, true);
  listEl.addEventListener('error', function (e) {
    var el = e.target;
    if (!el || el.tagName !== 'IMG') return;
    if (el.hasAttribute('data-heic')) { el.remove(); return; }
    /* 头像加载失败 → 回退字母占位 (破图图标替换为同尺寸字母块) */
    if (el.dataset.fb && !el.dataset.fbDone) {
      el.dataset.fbDone = '1';
      var span = document.createElement('span');
      span.className = el.className + (el.classList.contains('moment-avatar') ? ' moment-avatar-fallback' : ' mc-avatar-fallback');
      span.textContent = el.dataset.fb;
      el.replaceWith(span);
      return;
    }
    var frame = el.closest('.media-frame');
    if (frame) frame.classList.add('loaded');
    /* 预览图 404 (旧数据无 preview 文件) → 回退原图 */
    if (el.dataset.orig && el.getAttribute('src') !== el.dataset.orig) {
      el.src = el.dataset.orig;
    }
  }, true);

  function setMomentManageMenuOpen(menu, open, options) {
    if (!menu) return;
    var card = menu.closest('.moment-card');
    var trigger = menu.parentElement && menu.parentElement.querySelector('[data-moment-manage-toggle]');
    menu.hidden = !open;
    if (card) card.classList.toggle('is-menu-open', !!open);
    if (trigger) trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open && !(options && options.focus === false)) {
      var firstItem = menu.querySelector('[role="menuitem"]');
      if (firstItem) firstItem.focus();
    }
  }

  function closeMomentManageMenus(except) {
    listEl.querySelectorAll('[data-moment-manage-menu]:not([hidden])').forEach(function (openMenu) {
      if (openMenu !== except) setMomentManageMenuOpen(openMenu, false, { focus: false });
    });
  }

  listEl.addEventListener('keydown', function (e) {
    var menu = e.target.closest('[data-moment-manage-menu]');
    if (!menu) return;
    var items = Array.prototype.slice.call(menu.querySelectorAll('[role="menuitem"]'));
    var index = items.indexOf(document.activeElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      setMomentManageMenuOpen(menu, false, { focus: false });
      var trigger = menu.parentElement && menu.parentElement.querySelector('[data-moment-manage-toggle]');
      if (trigger) trigger.focus();
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && items.length) {
      e.preventDefault();
      items[(index + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
    } else if (e.key === 'Tab') {
      setMomentManageMenuOpen(menu, false, { focus: false });
    }
  });

  listEl.addEventListener('click', async function (e) {
    var retrySync = e.target.closest('[data-moment-sync-retry]');
    if (retrySync) {
      retrySync.disabled = true;
      window.PwaSync.retry(retrySync.dataset.momentSyncRetry).then(function () {
        flashNotice('正在重试同步', 'success');
        return refreshPwaProjection();
      }).catch(function (error) {
        flashNotice(error.message || '暂时无法重试，请刷新后再试。');
      }).finally(function () { retrySync.disabled = false; });
      return;
    }
    var manageToggle = e.target.closest('[data-moment-manage-toggle]');
    if (manageToggle) {
      var manageWrap = manageToggle.closest('.moment-manage');
      var manageMenu = manageWrap && manageWrap.querySelector('[data-moment-manage-menu]');
      var willOpen = !!(manageMenu && manageMenu.hidden);
      closeMomentManageMenus(manageMenu);
      if (manageMenu) setMomentManageMenuOpen(manageMenu, willOpen);
      return;
    }
    listEl.querySelectorAll('[data-moment-manage-menu]:not([hidden])').forEach(function (openMenu) {
      if (!openMenu.contains(e.target)) setMomentManageMenuOpen(openMenu, false, { focus: false });
    });
    var chosenManageAction = e.target.closest('[data-moment-edit], [data-moment-visibility], [data-moment-delete]');
    if (chosenManageAction) {
      var actionMenu = chosenManageAction.closest('[data-moment-manage-menu]');
      if (actionMenu) setMomentManageMenuOpen(actionMenu, false, { focus: false });
    }
    var editBtn = e.target.closest('[data-moment-edit]');
    if (editBtn) {
      var editId = editBtn.dataset.momentEdit;
      var editCard = listEl.querySelector('[data-moment-id="' + editId + '"]');
      var editPanel = editCard && editCard.querySelector('[data-moment-edit-panel="' + editId + '"]');
      var editInput = editCard && editCard.querySelector('[data-moment-edit-input="' + editId + '"]');
      if (editPanel && editInput) {
        /* 同时只允许一个编辑面板 (全局 editMediaFiles 状态一致) */
        listEl.querySelectorAll('.moment-edit-panel:not([hidden])').forEach(function (p) {
          if (p !== editPanel) {
            var closedCard = p.closest('.moment-card');
            if (closedCard) destroyEditSortable(closedCard.dataset.momentId);
            revokeEditMediaBlobs(closedCard);
            p.hidden = true;
          }
        });
        resetEditMediaState();
        revokeEditMediaBlobs(editCard);
        var momentData = momentDataCache[editId] || {};
        // Hidden editor media must not be fetched until the editor opens.
        editPanel.querySelector('[data-edit-media-list]').innerHTML = (momentData.media || []).map(function (url) {
          return editMediaItemHtml(url, !momentData.visibility || momentData.visibility === 'public');
        }).join('');
        editLocInitState(editId, momentData || {});
        editLocRenderChip(editCard, editLocState[editId]);
        editPanel.hidden = false;
        editInput.focus();
        initEditSortable(editPanel);
      }
      return;
    }

    /* 编辑面板地点: 打开面板 / 定位 / 选择 / 移除 */
    var editLocAddBtn = e.target.closest('[data-edit-loc-add]');
    if (editLocAddBtn) {
      var editLocCard = editLocAddBtn.closest('.moment-card');
      var editLocId = editLocCard && editLocCard.dataset.momentId;
      var editLocPanel = editLocCard && editLocCard.querySelector('[data-edit-loc-panel]');
      var editLocSt = editLocState[editLocId];
      if (editLocCard && editLocPanel && editLocSt) {
        editLocOpenPanel(editLocPanel, editLocSt);
      }
      return;
    }
    var editLocateBtn = e.target.closest('[data-edit-locate]');
    if (editLocateBtn) {
      var elc = editLocateBtn.closest('.moment-card');
      var elId = elc && elc.dataset.momentId;
      var elPanel = elc && elc.querySelector('[data-edit-loc-panel]');
      if (elPanel && editLocState[elId]) editLocGpsLocate(elPanel, editLocState[elId]);
      return;
    }
    var editLocRemoveBtn = e.target.closest('[data-edit-loc-remove]');
    if (editLocRemoveBtn) {
      var elrc = editLocRemoveBtn.closest('.moment-card');
      var elrId = elrc && elrc.dataset.momentId;
      var elrSt = editLocState[elrId];
      if (elrSt) {
        elrSt.selected = null;
        elrSt.dirty = true;
        editLocRenderChip(elrc, elrSt);
      }
      return;
    }
    var editLocItem = e.target.closest('[data-edit-loc-panel] .mlp-item');
    if (editLocItem) {
      var elp = editLocItem.closest('[data-edit-loc-panel]');
      var elpc = elp && elp.closest('.moment-card');
      var elpId = elpc && elpc.dataset.momentId;
      if (elp && editLocState[elpId]) {
        editLocSelect(elp, editLocState[elpId], {
          name: editLocItem.dataset.locName,
          lat: editLocItem.dataset.locCustom === '1' ? null : parseFloat(editLocItem.dataset.locLat),
          lng: editLocItem.dataset.locCustom === '1' ? null : parseFloat(editLocItem.dataset.locLng)
        });
      }
      return;
    }

    /* 编辑媒体: 删除 (右上角圆形 ×) */
    var mediaRemoveBtn = e.target.closest('[data-edit-media-remove]');
    if (mediaRemoveBtn) {
      var removeItem = mediaRemoveBtn.closest('.mem-item');
      if (removeItem) {
        if (removeItem.classList.contains('is-new')) {
          var blobEl = removeItem.querySelector('.mem-preview img, .mem-preview video');
          if (blobEl && blobEl.src && blobEl.src.indexOf('blob:') === 0) URL.revokeObjectURL(blobEl.src);
        }
        removeItem.remove();
        refreshEditSortable(mediaRemoveBtn.closest('.moment-edit-panel'));
      }
      return;
    }

    var cancelEditBtn = e.target.closest('[data-moment-cancel-edit]');
    if (cancelEditBtn) {
      var cancelId = cancelEditBtn.dataset.momentCancelEdit;
      var cancelCard = listEl.querySelector('[data-moment-id="' + cancelId + '"]');
      var cancelPanel = cancelCard && cancelCard.querySelector('[data-moment-edit-panel="' + cancelId + '"]');
      var cancelError = cancelCard && cancelCard.querySelector('[data-moment-edit-error="' + cancelId + '"]');
      destroyEditSortable(cancelId);
      revokeEditMediaBlobs(cancelCard);
      resetEditMediaState();
      editLocDiscard(cancelId);
      if (cancelPanel) {
        cancelPanel.hidden = true;
        cancelPanel.dispatchEvent(new CustomEvent('server-media:editor-closed', {bubbles:true}));
      }
      if (cancelError) cancelError.hidden = true;
      return;
    }

    var saveBtn = e.target.closest('[data-moment-save]');
    if (saveBtn) {
      if (!currentUser) { window.BlogAuth.open('login'); return; }
      var saveId = saveBtn.dataset.momentSave;
      var saveCard = listEl.querySelector('[data-moment-id="' + saveId + '"]');
      var saveInput = saveCard && saveCard.querySelector('[data-moment-edit-input="' + saveId + '"]');
      var savePanel = saveCard && saveCard.querySelector('[data-moment-edit-panel="' + saveId + '"]');
      var saveError = saveCard && saveCard.querySelector('[data-moment-edit-error="' + saveId + '"]');
      if (!saveInput || !saveCard || hasPendingAttachment(savePanel)) return;
      var nextContent = saveInput.value.trim();
      /* 按 DOM 顺序收集媒体 (排序/替换/删除/新增均已反映) */
      var pendingMedia = [];
      saveCard.querySelectorAll('.mem-item').forEach(function (item) {
        var uid = item.dataset.fileUid;
        if (uid && editMediaFiles[uid]) pendingMedia.push({ file: editMediaFiles[uid], url: item.dataset.url || undefined, operationId:item.dataset.operationId });
        else pendingMedia.push(item.dataset.url || '');
      });
      if (!nextContent && !pendingMedia.length) {
        if (saveError) {
          saveError.textContent = '内容不能为空';
          saveError.hidden = false;
        }
        return;
      }
      saveBtn.disabled = true;
      if (saveError) saveError.hidden = true;
      if (window.PwaSync && window.PwaSync.enabled) {
        var updatePayload = {
          id: saveId,
          content: nextContent,
          media: pendingMedia.map(function (item, index) {
            return item && item.file
              ? { url:item.url, file: item.file, fileName: item.file.name, fileType: item.file.type, lastModified: item.file.lastModified || Date.now(), operationId: item.operationId || ('edit-' + saveId + '-' + window.PwaSync.uuid() + '-' + index), publicMedia:!!publicMediaAccept }
              : item;
          }).filter(function (item) { return typeof item !== 'string' || item; }),
          updated_at: new Date().toISOString()
        };
        var pendingLoc = editLocState[saveId];
        if (pendingLoc && pendingLoc.dirty) {
          updatePayload.locationDirty = true;
          updatePayload.location = pendingLoc.selected || null;
        }
        window.PwaSync.enqueue(currentUser.id, 'moment.update', updatePayload, 'moment-update:' + saveId)
          .then(function () {
            revokeEditMediaBlobs(saveCard);
            resetEditMediaState();
            editLocDiscard(saveId);
            return refreshPwaProjection();
          })
          .catch(function (error) {
            if (saveError) {
              saveError.textContent = error.message || '无法将修改保存到本机；原内容仍保留。';
              saveError.hidden = false;
            }
            saveBtn.disabled = false;
          });
        return;
      }
      var editorId = currentUser.id;
      var uploads = pendingMedia.map(function (m) {
        if (m && m.file && !m.url) return (publicMediaAccept
          ? window.Admin.uploadPublicMedia(m.file, {operationId:m.operationId, expectedUserId:editorId})
          : window.Admin.uploadMedia(m.file)).then(function (r) { return r.public_url || r; });
        return null;
      });
      Promise.all(uploads.map(function (p) { return p || Promise.resolve(null); }))
        .then(async function (uploaded) {
          var media = pendingMedia.map(function (m, i) {
            if (m && m.file) return m.url || uploaded[i];
            return m;
          }).filter(function (m) { return typeof m === 'string' ? m !== '' : true; });
          await waitForServerMedia(media);
          if (!currentUser || currentUser.id !== editorId) throw new Error('登录状态已变更，请重新打开编辑。');
          var updatePayload = { content: nextContent, media: media, updated_at: new Date().toISOString() };
          /* 地点: 仅当用户操作过 (dirty) 才写入; 移除 → location 置 null */
          var locSt = editLocState[saveId];
          if (locSt && locSt.dirty) {
            updatePayload.location = locSt.selected || null;
          }
          return window.blogSupabase.from('moments')
            .update(updatePayload)
            .eq('id', saveId)
            .select('id, content, updated_at');
        })
        .then(function (result) {
          if (result.error) throw result.error;
          revokeEditMediaBlobs(saveCard);
          resetEditMediaState();
          editLocDiscard(saveId);
          flashNotice('动态已更新', 'success');
          return loadMoments();
        }).catch(function (error) {
          if (saveError) {
            saveError.textContent = error.status === 425 ? '附件正在部署，修改已保留。请稍后再次保存。' : '保存失败：' + (error.message || error);
            saveError.hidden = false;
          } else {
            flashNotice('保存失败：' + (error.message || error));
          }
        }).finally(function () {
          saveBtn.disabled = false;
        });
      return;
    }

    var visBtn = e.target.closest('[data-moment-visibility]');
    if (visBtn) {
      if (!currentUser) { window.BlogAuth.open('login'); return; }
      var visId = visBtn.dataset.momentVisibility;
      var visMoment = momentDataCache[visId];
      if (visMoment) openMomentVisibility(visMoment);
      return;
    }

    var deleteBtn = e.target.closest('[data-moment-delete]');
    if (deleteBtn) {
      if (!currentUser) { window.BlogAuth.open('login'); return; }
      /* 瑞士风确认弹窗 (原生 confirm 在某些环境被禁用导致删除失效) */
      window.BlogDialog.confirm({
        title: '删除动态？',
        message: '确认删除这条动态？此操作不可恢复。',
        confirmText: '删除',
        danger: true
      }).then(function (ok) {
        if (!ok) { deleteBtn.disabled = false; return; }
        var deleteId = deleteBtn.dataset.momentDelete;
        var deleteCard = listEl.querySelector('[data-moment-id="' + deleteId + '"]');
        deleteBtn.disabled = true;
        if (window.PwaSync && window.PwaSync.enabled) {
          window.PwaSync.enqueue(currentUser.id, 'moment.delete', { id: deleteId })
            .then(function () { return refreshPwaProjection(); })
            .catch(function (error) {
              deleteBtn.disabled = false;
              flashNotice('本机无法保存删除操作：' + (error.message || error));
            });
          return;
        }
        window.blogSupabase.from('moments').delete().eq('id', deleteId)
          .then(function (result) {
            if (result.error) throw result.error;
            if (deleteCard) deleteCard.remove();
            flashNotice('动态已删除', 'success');
            if (!listEl.querySelector('.moment-card')) {
              listEl.innerHTML = '<div class="moments-empty">还没有动态，发布第一条吧。</div>';
            }
          }).catch(function (error) {
            var msg = (error && error.message) || String(error);
            if (/permission|RLS|policy|row.?level|not allowed|relation/i.test(msg)) {
              flashNotice('删除失败：数据库权限未配置，请在 Supabase SQL Editor 执行 supabase-moments-visibility.sql');
            } else {
              flashNotice('删除失败：' + msg);
            }
          }).finally(function () {
            deleteBtn.disabled = false;
          });
      });
      return;
    }

    var likeBtn = e.target.closest('[data-moment-like]');
    if (likeBtn) {
      if (!currentUser) { window.BlogAuth.open('login'); return; }
      queueLike('moment', likeBtn.dataset.momentLike, likeBtn);
      return;
    }

    var report=e.target.closest('[data-report-moment]');
    if(report){
      var reason=await window.BlogDialog.input({title:'举报动态',label:'举报原因（最多 500 字）',maxLength:500,confirmText:'提交举报',source:report});
      if(!reason || !reason.trim())return;
      if(reason.trim().length>500){flashNotice('举报原因请控制在 500 字以内。');return;}
      report.disabled=true;
      window.blogSupabase.rpc('report_moment',{p_moment:report.dataset.reportMoment,p_reply:report.dataset.reportReply||null,p_reason:reason.trim()})
        .then(function(result){if(result.error)throw result.error;flashNotice('举报已提交。')})
        .catch(function(){flashNotice('暂时无法提交举报，请稍后再试。')})
        .finally(function(){report.disabled=false});
      return;
    }
    var toggleBtn = e.target.closest('[data-moment-toggle-comments]');
    if (toggleBtn) {
      var panel = listEl.querySelector('[data-moment-comments="' + toggleBtn.dataset.momentToggleComments + '"]');
      if (panel) {
        panel.hidden = !panel.hidden;
        toggleBtn.setAttribute('aria-expanded', String(!panel.hidden));
        toggleBtn.setAttribute('aria-label', panel.hidden ? '展开评论' : '收起评论');
        if (!panel.hidden) animateIn(panel);
      }
      return;
    }

    var cmtLikeBtn = e.target.closest('[data-cmt-like]');
    if (cmtLikeBtn) {
      if (!currentUser) { window.BlogAuth.open('login'); return; }
      queueLike('comment', cmtLikeBtn.dataset.cmtLike, cmtLikeBtn);
      return;
    }

    var cmtReplyBtn = e.target.closest('[data-cmt-reply]');
    if (cmtReplyBtn) {
      if (!currentUser) { window.BlogAuth.open('login'); return; }
      var replyForm = cmtReplyBtn.closest('[data-moment-comments]').querySelector('[data-moment-comment]');
      var replyInput = replyForm.querySelector('input');
      if (!replyInput.readOnly) {
        setCommentReply(replyForm, cmtReplyBtn.dataset.cmtReply, cmtReplyBtn.dataset.cmtAuthor);
        replyInput.focus();
      }
      return;
    }

    var replyCancelBtn = e.target.closest('[data-cmt-cancel-reply]');
    if (replyCancelBtn) {
      var cancelForm = replyCancelBtn.form;
      setCommentReply(cancelForm);
      cancelForm.querySelector('input').focus();
      return;
    }

    var cmtDeleteBtn = e.target.closest('[data-cmt-delete]');
    if (cmtDeleteBtn) {
      window.BlogDialog.confirm({
        title: '删除评论？',
        message: '确认删除这条评论？此操作不可恢复。',
        confirmText: '删除',
        danger: true
      }).then(function (ok) {
        if (!ok) return;
        var delCommentId = cmtDeleteBtn.dataset.cmtDelete;
        cmtDeleteBtn.disabled = true;
        if (window.PwaSync && window.PwaSync.enabled) {
          window.PwaSync.enqueue(currentUser.id, 'comment.delete', { id: delCommentId })
            .then(function () { return refreshPwaProjection(); })
            .catch(function (error) {
              cmtDeleteBtn.disabled = false;
              flashNotice('本机无法保存删除操作：' + (error.message || error));
            });
          return;
        }
        window.blogSupabase.from('moment_comments').delete().eq('id', delCommentId)
          .then(function (result) {
            if (result.error) throw result.error;
            flashNotice('评论已删除', 'success');
            return loadMoments();
          }).catch(function (error) {
            flashNotice('删除失败：' + (error.message || error));
          }).finally(function () {
            cmtDeleteBtn.disabled = false;
          });
      });
      return;
    }

  });

  listEl.addEventListener('submit', function (e) {
    if (!e.target.matches('[data-moment-comment]')) return;
    e.preventDefault();
    submitMomentComment(e.target);
  });

  listEl.addEventListener('keydown', function (e) {
    var form = e.target.closest('[data-moment-comment]');
    if (!form || e.isComposing || e.keyCode === 229) return;
    var input = form.querySelector('input');
    if (e.key === 'Enter' && e.target === input) {
      e.preventDefault();
      if (!input.readOnly) form.requestSubmit();
    } else if (e.key === 'Escape' && form.dataset.parentId && !input.readOnly) {
      e.preventDefault();
      setCommentReply(form);
      input.focus();
    }
  });

  /* 编辑媒体: 新增 / 替换 (文件选择) */
  listEl.addEventListener('change', function (e) {
    var input = e.target;
    if (!input.files || !input.files.length) return;
    var files = Array.prototype.slice.call(input.files);
    if (input.hasAttribute('data-edit-media-add')) {
      var addList = input.closest('.moment-edit-panel');
      var listWrap = addList && addList.querySelector('[data-edit-media-list]');
      if (listWrap) {
        var add = function (file) { appendEditMediaItem(listWrap, file); };
        if (publicMediaAccept) publicFileSelection(input, addList.querySelector('[data-moment-edit-error]'), add);
        else files.forEach(add);
        refreshEditSortable(addList);
      }
      input.value = '';
      return;
    }
  });

  /* 编辑面板地点: 搜索输入 (防抖 300ms) */
  listEl.addEventListener('click', function (event) {
    var button = event.target.closest('[data-edit-pick-media]');
    if (button) button.parentElement.querySelector('[data-edit-media-add]').click();
  });
  listEl.addEventListener('input', function (e) {
    var search = e.target.closest('[data-edit-loc-search]');
    if (!search) return;
    var panel = search.closest('[data-edit-loc-panel]');
    var card = panel && panel.closest('.moment-card');
    var st = card && editLocState[card.dataset.momentId];
    if (!panel || !st) return;
    clearTimeout(editLocTimer);
    var q = search.value.trim();
    editLocTimer = setTimeout(function () {
      if (!q) {
        if (st.gps) editLocLoadNearby(panel, st);
        else editLocRenderList(panel, null, '输入关键词搜索地点');
        return;
      }
      if (q.length < 2) { editLocRenderList(panel, null, '至少输入两个字再搜索', q); return; }
      editLocSetStatus(panel, '正在搜索开源地图地点…');
      locSearch(q, st.gps).then(function (items) {
        if (panel.hidden || search.value.trim() !== q) return;
        editLocSetStatus(panel, '');
        editLocRenderList(panel, items, '未找到相关地点', q);
      }).catch(function () {
        if (panel.hidden || search.value.trim() !== q) return;
        editLocSetStatus(panel, '搜索失败', 'err');
        editLocRenderList(panel, null, '地图搜索暂不可用', q);
      });
    }, 300);
  });

  /* 编辑面板地点: 点击面板以外 → 收起 */
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-edit-loc-panel]') || e.target.closest('[data-edit-loc-add]') ||
        e.target.closest('[data-edit-loc-chip]') || e.target.closest('.mlp-item')) return;
    closeAllEditLocPanels(null);
  }, true);

  document.querySelector('[data-moment-login]').addEventListener('click', function () {
    if (window.BlogAuth) window.BlogAuth.open('login');
  });

  /* ── 卡片进入视口后逐层揭示：卡片边线 → 作者信息 → 正文 → 媒体 → 操作区 ── */
  var cardRevealObserver = null;

  function revealMomentCard(card) {
    if (!card || card.classList.contains('moment-card-in')) return;
    requestAnimationFrame(function () {
      card.classList.add('moment-card-in');
    });
  }

  function animateCardsIn(cards) {
    if (!cards || !cards.length) return;
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var list = Array.prototype.slice.call(cards);
    list.forEach(function (card, index) {
      card.style.setProperty('--moment-order', String(Math.min(index, 5)));
    });
    if (reduced || !('IntersectionObserver' in window)) {
      list.forEach(revealMomentCard);
      return;
    }
    if (!cardRevealObserver) {
      cardRevealObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          revealMomentCard(entry.target);
          cardRevealObserver.unobserve(entry.target);
        });
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    }
    list.forEach(function (card) { cardRevealObserver.observe(card); });
  }

  /* ── 长图处理: 高/宽 > 2.35:1 时包裹容器 + 顶部裁切预览 + "长图"角标
     滚动性能: 滚动中加载完成的图不立即 wrap (布局跳动→卡顿), 滚动停止 150ms 后统一处理
     平滑收拢: 先按原比例全高渲染, 下一帧过渡到 280px — 消除 wrap 瞬间的高度跳变 */
  var pendingLongImages = [];
  var scrollIdleTimer = null;

  function wrapLongImage(img) {
    var frame = img.closest('.media-frame');
    var wrap = document.createElement('div');
    wrap.className = 'moment-media-long';
    var tag = document.createElement('span');
    tag.className = 'moment-media-long-tag';
    tag.textContent = '长图';
    if (frame) frame.replaceWith(wrap);
    else img.parentNode.insertBefore(wrap, img);
    wrap.appendChild(img);
    wrap.appendChild(tag);
    /* 平滑收拢: 先设原比例全高 → 双 rAF 后回落 CSS 280px (transition 接管) */
    var fullH = 280;
    if (img.naturalWidth) {
      fullH = Math.max(1, Math.round(wrap.clientWidth * img.naturalHeight / img.naturalWidth));
    }
    wrap.style.height = fullH + 'px';
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        wrap.style.height = '';
      });
    });
  }

  function flushPendingLongImages() {
    if (!pendingLongImages.length) return;
    var imgs = pendingLongImages;
    pendingLongImages = [];
    imgs.forEach(wrapLongImage);
  }

  function markLongImages(root) {
    (root || listEl).querySelectorAll('.moment-media img').forEach(function (img) {
      /* 多图正方形网格不处理长图; 已包裹/已检查跳过 */
      if (img.closest('.moment-media-long') || img.closest('.moment-media-grid') || img.dataset.longChecked) return;
      function check() {
        if (!img.naturalWidth) return;
        img.dataset.longChecked = '1';
        if (img.naturalHeight / img.naturalWidth <= 2.35) return;
        if (scrollIdleTimer) pendingLongImages.push(img);
        else wrapLongImage(img);
      }
      if (img.complete) check();
      else img.addEventListener('load', check);
    });
  }

  window.addEventListener('scroll', function () {
    clearTimeout(scrollIdleTimer);
    scrollIdleTimer = setTimeout(function () {
      scrollIdleTimer = null;
      flushPendingLongImages();
    }, 150);
  }, { passive: true });

  /* ── 评论实时同步: Supabase Realtime (postgres_changes) ──
     其他访客发布/删除评论时, 评论实时出现在对应动态下方 */
  var realtimeChannel = null;

  function commentNode(momentId, commentId) {
    var card = listEl.querySelector('[data-moment-id="' + momentId + '"]');
    if (!card) return null;
    return card.querySelector('[data-cmt-node="' + commentId + '"]');
  }

  function bumpCommentCount(momentId, delta) {
    var card = listEl.querySelector('[data-moment-id="' + momentId + '"]');
    var toggle = card && card.querySelector('[data-moment-toggle-comments]');
    var cc = toggle ? toggle.querySelector('.ma-count') : null;
    if (cc) cc.textContent = Math.max(0, (parseInt(cc.textContent, 10) || 0) + delta);
  }

  function appendCommentNode(momentId, comment) {
    var panel = listEl.querySelector('[data-moment-comments="' + momentId + '"]');
    if (!panel || commentNode(momentId, comment.id)) return false;
    var p = comment.profiles || {};
    var name = p.display_name || p.username || '读者';
    var node = document.createElement('div');
    node.className = 'moment-comment mc-new';
    node.dataset.cmtNode = comment.id;
    node.innerHTML = avatarHtml(p, 'mc-avatar', 'mc-avatar-fallback') +
      '<div class="mcc-body"><span class="mcc-author">' + escapeHtml(name) + '</span> ' +
      '<span class="mcc-text">' + escapeHtml(comment.content) + '</span>' +
      '<div class="mcc-time">' + fmtTime(comment.created_at) + '</div>' +
      commentActions(comment, momentId) + '</div>';
    var form = panel.querySelector('[data-moment-comment]');
    if (comment.parent_id) {
      /* 树状插入: 挂入父评论的回复子树 (容器不存在时自动创建) */
      var parentNode = panel.querySelector('[data-cmt-node="' + comment.parent_id + '"]');
      if (parentNode) {
        var body = parentNode.querySelector('.mcc-body');
        var replies = body && body.querySelector(':scope > .mc-replies');
        if (!replies) {
          replies = document.createElement('div');
          replies.className = 'mc-replies';
          if (body) body.appendChild(replies);
        }
        if (replies) { replies.appendChild(node); bumpCommentCount(momentId, 1); return true; }
      }
      /* 父评论不在当前渲染 (兜底) */
    }
    panel.insertBefore(node, form);
    bumpCommentCount(momentId, 1);
    return true;
  }

  function onRealtimeComment(row) {
    if (!row || !row.moment_id) return;
    /* 自己的评论已本地追加 → 去重 */
    if (commentNode(row.moment_id, row.id)) return;
    /* 目标动态未在列表中渲染 → 刷新列表兜底 */
    if (!listEl.querySelector('[data-moment-id="' + row.moment_id + '"]')) {
      loadMoments();
      return;
    }
    var comment = {
      id: row.id,
      content: row.content,
      parent_id: row.parent_id,
      created_at: row.created_at,
      user_id: row.user_id,
      moment_id: row.moment_id
    };
    window.Profile.get(row.user_id)
      .then(function (profile) {
        comment.profiles = profile || {};
        appendCommentNode(row.moment_id, comment);
      })
      .catch(function () {
        comment.profiles = {};
        appendCommentNode(row.moment_id, comment);
      });
  }

  function onRealtimeCommentDelete(row) {
    if (!row || !row.id) return;
    var node = commentNode(row.moment_id, row.id);
    if (node) {
      var parentComment = node.closest('.moment-comment');
      node.remove();
      /* 清理空回复容器 */
      if (parentComment) {
        var body = parentComment.querySelector('.mcc-body');
        var replies = body && body.querySelector(':scope > .mc-replies');
        if (replies && !replies.children.length) replies.remove();
      }
      bumpCommentCount(row.moment_id, -1);
    }
  }

  function subscribeRealtime() {
    if (!window.blogSupabase || typeof window.blogSupabase.channel !== 'function') return;
    if (realtimeChannel) {
      window.blogSupabase.removeChannel(realtimeChannel);
      realtimeChannel = null;
    }
    realtimeChannel = window.blogSupabase
      .channel('moments-comments-live')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'moment_comments' }, function (payload) {
        onRealtimeComment(payload.new);
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'moment_comments' }, function (payload) {
        onRealtimeCommentDelete(payload.old);
      })
      .subscribe();
  }

  var fabEl = document.getElementById('momentsFab');
  if (fabEl) fabEl.addEventListener('click', function () { showComposer(true); });

  function whenAuthReady(cb) {
    if (window.Auth) { cb(); return; }
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      if (window.Auth || tries > 30) { clearInterval(timer); cb(); }
    }, 100);
  }

  whenAuthReady(function () {
    bindPwaMomentSyncEvents();
    subscribeRealtime();
    syncAuth();
    if (window.Auth && window.Auth.onAuthChange) window.Auth.onAuthChange(function (event) {
      if (event !== 'INITIAL_SESSION') setTimeout(syncAuth, 0);
    });
  });
})();
