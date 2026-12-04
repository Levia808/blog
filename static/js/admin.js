(function () {
  'use strict';

  var loading = document.getElementById('adminLoading');
  var unauthorized = document.getElementById('adminUnauthorized');
  var content = document.getElementById('adminContent');
  var adminProfile = null;
  var repositoryMode = false;

  function show(element) {
    loading.hidden = true;
    unauthorized.hidden = true;
    content.hidden = true;
    var repositoryPanel = document.getElementById('repositoryMediaPanel');
    if (repositoryPanel) repositoryPanel.hidden = true;
    element.hidden = false;
  }

  function escapeHtml(value) {
    return String(value || '').replace(/[&<>'"]/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[character];
    });
  }

  function formatDate(value) {
    return value ? new Date(value).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
  }

  function commentStatusName(status) {
    return { pending: '待审核', approved: '已通过', rejected: '已拒绝', hidden: '已隐藏' }[status] || status;
  }

  function showError(message, targetId) {
    var target = document.getElementById(targetId || 'adminError');
    if (!target) return;
    var text = '';
    if (message && typeof message === 'object') {
      text = message.message || '操作失败，请稍后重试。';
      if (message.details) text += '\n详情: ' + message.details;
      if (message.hint) text += '\n提示: ' + message.hint;
    } else {
      text = message || '操作失败，请稍后重试。';
    }
    target.textContent = text;
    target.hidden = false;
  }

  function errorText(error) {
    if (!error) return '操作失败，请稍后重试。';
    var text = error.message || String(error);
    if (error.details) text += ' — ' + error.details;
    return text;
  }

  function showToast(message, type) {
    var wrap = document.getElementById('toastWrap');
    if (!wrap) return;
    var toast = document.createElement('div');
    toast.className = 'bencho-toast';
    var tones = { success: ['成功', 'm4 8 3 3 5-6'], error: ['错误', 'm5 5 6 6m0-6-6 6'], warning: ['提醒', 'M8 3v6m0 3v.1'] };
    var tone = Object.hasOwn(tones, type) ? tones[type] : ['通知', 'M8 7v5m0-8v.1'];
    toast.innerHTML = '<svg class="bencho-toast-symbol" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="' + tone[0] + '"><path d="' + tone[1] + '"/></svg><span>' + escapeHtml(message) + '</span>';
    wrap.appendChild(toast);
    window.requestAnimationFrame(function () { toast.classList.add('is-show'); });
    window.setTimeout(function () {
      toast.classList.remove('is-show');
      window.setTimeout(function () { toast.remove(); }, 250);
    }, 2600);
  }

  function renderSkeleton(tableId, cols, rows) {
    var table = document.getElementById(tableId);
    if (!table) return;
    var html = '';
    for (var r = 0; r < rows; r++) {
      html += '<tr class="skel-row">';
      for (var cIdx = 0; cIdx < cols; cIdx++) {
        html += '<td><span class="skel ' + (cIdx === 0 ? 'w60' : cIdx === 1 ? 'w40' : '') + '"></span></td>';
      }
      html += '</tr>';
    }
    table.innerHTML = html;
  }

  function clearError(targetId) {
    var target = document.getElementById(targetId || 'adminError');
    if (target) {
      target.hidden = true;
      target.textContent = '';
    }
  }

  /* ── 面板切换 ── */
  var sections = ['dashboard', 'posts', 'archive', 'comments', 'users', 'media', 'music', 'settings', 'platform', 'player'];

  function switchSection(name) {
    sections.forEach(function (section) {
      var panel = document.querySelector('[data-admin-panel="' + section + '"]');
      if (panel) panel.hidden = section !== name;
      document.querySelectorAll('[data-admin-section="' + section + '"]').forEach(function (link) {
        link.classList.toggle('active', section === name);
      });
    });

    // Load data when switching to music panel
    if (name === 'music' && typeof loadMusicLibrary === 'function') {
      loadMusicLibrary();
    }
  }

  document.querySelectorAll('[data-admin-section]').forEach(function (link) {
    link.addEventListener('click', function (event) {
      event.preventDefault();
      switchSection(link.dataset.adminSection);
      closeAdminDrawer();
    });
  });

  /* ── 移动端左侧抽屉 (与主站同款) ── */
  var adminDrawer = document.getElementById('adminDrawer');
  var adminMask = document.getElementById('adminDrawerMask');
  var adminToggle = document.getElementById('adminDrawerToggle');
  var adminClose = document.getElementById('adminDrawerClose');

  function openAdminDrawer() {
    if (!adminDrawer) return;
    adminMask.hidden = false;
    adminDrawer.hidden = false;
    adminDrawer.setAttribute('aria-hidden', 'false');
    adminToggle && adminToggle.setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';
    window.requestAnimationFrame(function () {
      adminDrawer.classList.add('is-open');
      adminMask.classList.add('is-show');
    });
  }

  function closeAdminDrawer() {
    if (!adminDrawer) return;
    adminDrawer.classList.remove('is-open');
    adminMask.classList.remove('is-show');
    adminToggle && adminToggle.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
    window.setTimeout(function () {
      if (!adminDrawer.classList.contains('is-open')) {
        adminDrawer.hidden = true;
        adminMask.hidden = true;
        adminDrawer.setAttribute('aria-hidden', 'true');
      }
    }, 180);
  }

  if (adminToggle) adminToggle.addEventListener('click', function () {
    if (adminDrawer.hidden || !adminDrawer.classList.contains('is-open')) openAdminDrawer();
    else closeAdminDrawer();
  });
  if (adminClose) adminClose.addEventListener('click', closeAdminDrawer);
  if (adminMask) adminMask.addEventListener('click', closeAdminDrawer);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && adminDrawer && !adminDrawer.hidden) closeAdminDrawer();
  });
  if (adminDrawer) adminDrawer.addEventListener('click', function (e) {
    if (e.target.closest('a')) closeAdminDrawer();
  });

  /* ── 统计 (设计稿 4 卡) ── */
  function renderStats(stats) {
    stats = stats || {};
    document.getElementById('adminPostCount').textContent = stats.posts == null ? '—' : stats.posts;
    var homeCardCount = document.getElementById('adminHomeCardCount');
    if (homeCardCount) homeCardCount.textContent = stats.homeCards == null ? '—' : stats.homeCards;
    document.getElementById('adminCommentCount').textContent = stats.comments == null ? '—' : stats.comments;
    document.getElementById('adminUserCount').textContent = stats.users == null ? '—' : stats.users;
    document.getElementById('adminPendingCommentCount').textContent = stats.pending == null ? '—' : stats.pending;
  }

  async function loadStats() {
    var stats = await Admin.getStats();
    renderStats({
      posts: document.getElementById('adminPostCount').textContent,
      homeCards: document.getElementById('adminHomeCardCount') ? document.getElementById('adminHomeCardCount').textContent : '—',
      comments: stats.totalComments,
      users: stats.totalUsers,
      pending: stats.pendingComments
    });
  }

  /* ── GitHub 发布模块 ── */
  var GH_REPO = 'Levia808/blog';
  var ghToken = null;
  var ghPostsCache = [];

  function getGhToken() {
    ghToken = null;
    try { ghToken = window.localStorage.getItem('blog_gh_publish_token') || null; } catch (e) {}
    return ghToken;
  }

  function base64Encode(str) {
    var bytes = new TextEncoder().encode(str);
    var binary = '';
    bytes.forEach(function (b) { binary += String.fromCharCode(b); });
    return btoa(binary);
  }

  function base64Decode(str) {
    var binary = atob(String(str || '').replace(/\s/g, ''));
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function ghFetch(path, options) {
    options = options || {};
    options.headers = Object.assign({
      Authorization: 'Bearer ' + getGhToken(),
      Accept: 'application/vnd.github+json'
    }, options.headers || {});
    return fetch('https://api.github.com' + path, options).then(function (res) {
      if (!res.ok) {
        return res.json().then(function (data) {
          throw new Error(data.message || ('GitHub API ' + res.status));
        });
      }
      return res.json();
    });
  }

  function parseFrontMatter(text) {
    var meta = { title: '', draft: true, archived: false, date: '' };
    var m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!m) return meta;
    m[1].split(/\r?\n/).forEach(function (line) {
      var kv = line.match(/^([A-Za-z_]+):\s*(.*)$/);
      if (!kv) return;
      var key = kv[1];
      var value = kv[2].trim();
      if (key === 'title') meta.title = value.replace(/^['"]|['"]$/g, '');
      else if (key === 'draft') meta.draft = value !== 'false';
      else if (key === 'archived') meta.archived = value === 'true';
      else if (key === 'date') meta.date = value.replace(/^['"]|['"]$/g, '');
      else if (key === 'entry_title_font') meta.entryTitleFont = value.replace(/^['"]|['"]$/g, '');
      else if (key === 'entry_title_font_file') meta.entryTitleFontFile = value.replace(/^['"]|['"]$/g, '');
      else if (key === 'entry_title_font_name') meta.entryTitleFontName = value.replace(/^['"]|['"]$/g, '');
    });
    return meta;
  }

  function setDraft(text, draft) {
    var flag = draft ? 'true' : 'false';
    if (/^draft:\s*true\s*$/m.test(text)) {
      return text.replace(/^draft:\s*true\s*$/m, 'draft: ' + flag);
    }
    if (/^draft:\s*false\s*$/m.test(text)) {
      return text.replace(/^draft:\s*false\s*$/m, 'draft: ' + flag);
    }
    return text.replace(/^---\r?\n/, '---\ndraft: ' + flag + '\n');
  }

  function setArchived(text, archived) {
    var flag = archived ? 'true' : 'false';
    if (/^archived:\s*true\s*$/m.test(text)) {
      return text.replace(/^archived:\s*true\s*$/m, 'archived: ' + flag);
    }
    if (/^archived:\s*false\s*$/m.test(text)) {
      return text.replace(/^archived:\s*false\s*$/m, 'archived: ' + flag);
    }
    if (archived) {
      return text.replace(/^(draft:\s*\S+\s*)$/m, '$1\narchived: true');
    }
    return text.replace(/^archived:\s*true\s*$/m, '');
  }

  async function loadGhPosts() {
    var files = await ghFetch('/repos/' + GH_REPO + '/contents/content/posts');
    if (!Array.isArray(files)) files = [];
    var posts = [];
    for (var i = 0; i < files.length; i++) {
      var file = files[i];
      if (!/\.md$/.test(file.name)) continue;
      try {
        var raw = await fetch(file.download_url).then(function (r) { return r.text(); });
        var meta = parseFrontMatter(raw);
        posts.push({ name: file.name, sha: file.sha, title: meta.title || file.name, draft: meta.draft, archived: meta.archived, date: meta.date, entryTitleFont: meta.entryTitleFont, entryTitleFontFile: meta.entryTitleFontFile, entryTitleFontName: meta.entryTitleFontName });
      } catch (e) {
        posts.push({ name: file.name, sha: file.sha, title: file.name, draft: true, date: '' });
      }
    }
    posts.sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); });
    ghPostsCache = posts;
    return posts;
  }

  function homeCardPosts(posts) {
    return posts.filter(function (post) {
      return !post.archived && post.draft === false;
    }).slice(0, 6);
  }

  function renderPostRows(posts, tableId, showActions) {
    var table = document.getElementById(tableId);
    if (!posts.length) {
      table.innerHTML = '<tr><td colspan="4"><div class="empty-state"><span class="es-glyph">▤</span><span class="es-title">暂无文章</span><span class="es-desc">点击右上角「+ 新建文章」开始写作</span></div></td></tr>';
      return;
    }
    table.innerHTML = posts.map(function (post) {
      var status = post.archived
        ? '<span class="admin-status"><span class="status-dot status-draft"></span>已归档</span>'
        : (post.draft
          ? '<span class="admin-status"><span class="status-dot status-draft"></span>草稿</span>'
          : '<span class="admin-status"><span class="status-dot status-published"></span>已发布</span>');
      var date = post.date ? post.date.slice(0, 10) : '—';
      var cmsBaseEl = document.getElementById('cmsNewPost');
      var cmsBase = cmsBaseEl ? cmsBaseEl.getAttribute('href') : 'admin-cms/';
      var cmsEntry = cmsBase + '#/collections/posts/entries/' + encodeURIComponent(post.name.replace(/\.md$/, ''));
      var actions = showActions
        ? '<div class="admin-action-group">' +
          (post.archived
            ? '<button type="button" class="admin-row-action is-primary" data-post-unarchive="' + escapeHtml(post.name) + '">取消归档</button>'
            : (post.draft
              ? '<button type="button" class="admin-row-action is-primary" data-post-publish="' + escapeHtml(post.name) + '">发布</button>'
              : '<button type="button" class="admin-row-action" data-post-draft="' + escapeHtml(post.name) + '">下架</button>' +
                '<button type="button" class="admin-row-action" data-post-archive="' + escapeHtml(post.name) + '">归档</button>')) +
          '<button type="button" class="admin-row-action is-danger" data-post-delete="' + escapeHtml(post.name) + '">删除</button>' +
          '<a class="admin-row-action" href="' + cmsEntry + '">编辑</a>' +
          '</div>'
        : '';
      return '<tr>' +
        '<td><strong>' + escapeHtml(post.title) + '</strong><br><code>' + escapeHtml(post.name) + '</code></td>' +
        '<td>' + status + '</td>' +
        '<td>' + date + '</td>' +
        '<td>' + (showActions ? actions : '—') + '</td>' +
        '</tr>';
    }).join('');
  }

  async function refreshPosts() {
    if (!getGhToken()) {
      var hint = document.getElementById('adminPublishHint');
      var note = document.getElementById('ghPublishNote');
      var postCountEl = document.getElementById('adminPostCount');
      var homeCardCountEl = document.getElementById('adminHomeCardCount');
      if (postCountEl) postCountEl.textContent = '—';
      if (homeCardCountEl) homeCardCountEl.textContent = '—';
      renderPostRows([], 'adminPostTable', true);
      renderPostRows([], 'adminPublishTable', true);
      if (hint) hint.textContent = '';
      if (note) note.textContent = '尚未授权 GitHub。点击右上角「GitHub 授权」后即可管理并一键发布文章。';
      return;
    }
    var posts = await loadGhPosts();
    var postCountEl = document.getElementById('adminPostCount');
    var homeCardCountEl = document.getElementById('adminHomeCardCount');
    if (postCountEl) postCountEl.textContent = posts.length;
    if (homeCardCountEl) homeCardCountEl.textContent = homeCardPosts(posts).length;
    renderPostRows(posts.slice(0, 8), 'adminPostTable', true);
    document.getElementById('adminPostHint').textContent = '共 ' + posts.length + ' 篇文章 · 显示最近 ' + Math.min(8, posts.length) + ' 篇';
    renderPostRows(posts, 'adminPublishTable', true);
    document.getElementById('adminPublishHint').textContent = '共 ' + posts.length + ' 篇文章';
    renderCardPreview();
    renderFontPreview();
    var archived = posts.filter(function (p) { return p.archived; });
    renderPostRows(archived, 'adminArchiveTable', true);
    document.getElementById('adminArchiveHint').textContent = '已归档 ' + archived.length + ' 篇 · 归档后从首页与列表隐藏';
  }

  async function commitPost(name, transform, message) {
    var post = ghPostsCache.find(function (p) { return p.name === name; });
    if (!post) throw new Error('未找到文章 ' + name);
    var raw = await fetch('https://raw.githubusercontent.com/' + GH_REPO + '/main/content/posts/' + encodeURIComponent(name))
      .then(function (r) { return r.text(); });
    var updated = transform(raw);
    await ghFetch('/repos/' + GH_REPO + '/contents/content/posts/' + name, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: message, content: base64Encode(updated), sha: post.sha })
    });
    showToast(message, 'success');
    await refreshPosts();
  }

  async function setPostPublished(name, published) {
    await commitPost(name, function (raw) { return setDraft(raw, !published); },
      (published ? '发布: ' : '转为草稿: ') + name);
  }

  async function setPostArchived(name, archived) {
    await commitPost(name, function (raw) { return setArchived(raw, archived); },
      (archived ? '归档: ' : '取消归档: ') + name);
  }

  /* ── 欢迎页配置 (data/welcome.yaml 读写) ── */
  var welcomeCfgSha = null;
  var CFG_FIELDS = {
    typewriterText: 'cfgTypewriterText',
    typeSpeed: 'cfgTypeSpeed',
    deleteSpeed: 'cfgDeleteSpeed',
    pause: 'cfgPause',
    titleVariationFrom: 'cfgVariationFrom',
    titleVariationTo: 'cfgVariationTo',
    proximityRadius: 'cfgRadius',
    proximityFalloff: 'cfgFalloff'
  };

  function parseDataSimple(text) {
    var out = {};
    String(text).split(/\r?\n/).forEach(function (line) {
      var m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*[:=]\s*(.*)$/);
      if (!m) return;
      var key = m[1];
      var raw = m[2].trim();
      if ((raw[0] === '"' && raw[raw.length - 1] === '"') || (raw[0] === "'" && raw[raw.length - 1] === "'")) {
        out[key] = raw.slice(1, -1);
      } else if (raw === 'true' || raw === 'false') {
        out[key] = raw === 'true';
      } else {
        out[key] = Number(raw);
        if (Number.isNaN(out[key])) out[key] = raw;
      }
    });
    return out;
  }

  function tomlQuote(value) {
    var str = String(value == null ? '' : value).trim();
    if (str === 'true' || str === 'false') return str;
    if (str !== '' && !isNaN(Number(str))) return str;
    return '"' + str.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  }

  function loadWelcomeConfig() {
    if (!getGhToken()) {
      showError('请先授权 GitHub 后再编辑欢迎页配置。');
      return;
    }
    ghFetch('/repos/' + GH_REPO + '/contents/data/welcome.yaml')
      .then(function (file) {
        welcomeCfgSha = file.sha;
        var content = atob(String(file.content).replace(/\s/g, ''));
        var cfg = parseDataSimple(content);
        Object.keys(CFG_FIELDS).forEach(function (key) {
          var el = document.getElementById(CFG_FIELDS[key]);
          if (el && cfg[key] != null) el.value = cfg[key];
        });
        showToast('欢迎页配置已加载', 'success');
      })
      .catch(function (error) {
        showError('配置加载失败：' + (error.message || error));
      });
  }

  function saveWelcomeConfig() {
    if (!getGhToken()) {
      showError('请先授权 GitHub 后再保存配置。');
      return;
    }
    var CFG_DEFAULTS = {
      typewriterText: '写代码，也写生活。记录学习与思考。',
      typeSpeed: 70, deleteSpeed: 38, pause: 1800,
      titleVariationFrom: "'wght' 400", titleVariationTo: "'wght' 900",
      proximityRadius: 140, proximityFalloff: 'linear'
    };
    var values = {};
    Object.keys(CFG_FIELDS).forEach(function (key) {
      var el = document.getElementById(CFG_FIELDS[key]);
      var raw = el ? el.value : '';
      if (raw === '' || raw == null) raw = CFG_DEFAULTS[key];
      values[key] = raw;
    });
    var text = [
      '# 欢迎页配置 (管理面板「欢迎页配置」可编辑)',
      'typewriterText: "' + String(values.typewriterText).replace(/"/g, '\\"') + '"',
      'typeSpeed: ' + Number(values.typeSpeed),
      'deleteSpeed: ' + Number(values.deleteSpeed),
      'pause: ' + Number(values.pause),
      '# VariableProximity 大标题 (可变字体字重插值)',
      'titleVariationFrom: "' + String(values.titleVariationFrom).replace(/"/g, '\\"') + '"',
      'titleVariationTo: "' + String(values.titleVariationTo).replace(/"/g, '\\"') + '"',
      'proximityRadius: ' + Number(values.proximityRadius),
      'proximityFalloff: ' + tomlQuote(values.proximityFalloff),
      '# ShapeBlur 叠加效果',
      'shapeSize: 1.2',
      'roundness: 0.4',
      'borderSize: 0.05',
      'circleSize: 0.55',
      'circleEdge: 0.35'
    ].join('\n') + '\n';

    var btn = document.getElementById('cfgSaveBtn');
    btn.disabled = true;
    btn.textContent = '保存中…';
    // 保存前强制获取最新 sha, 避免过期/未加载导致 nil
    ghFetch('/repos/' + GH_REPO + '/contents/data/welcome.yaml')
      .then(function (file) {
        welcomeCfgSha = file.sha;
        return ghFetch('/repos/' + GH_REPO + '/contents/data/welcome.yaml', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: '更新欢迎页配置', content: base64Encode(text), sha: welcomeCfgSha })
        });
      })
      .then(function () {
        showToast('配置已保存，站点重建后生效', 'success');
      })
      .catch(function (error) {
        showError('保存失败：' + (error.message || error));
      })
      .finally(function () {
        btn.disabled = false;
        btn.textContent = '保存配置';
      });
  }

  /* ── 导航栏行为 (data/site.yaml 读写) ── */
  var siteConfigSha = null;

  function readNavBehavior(text) {
    var match = String(text || '').match(/^navBehavior\s*:\s*["']?([A-Za-z-]+)["']?\s*$/m);
    return match && match[1] === 'fixed' ? 'fixed' : 'auto';
  }

  function writeNavBehavior(text, value) {
    var behavior = value === 'fixed' ? 'fixed' : 'auto';
    var line = 'navBehavior: ' + behavior;
    if (/^navBehavior\s*:/m.test(text)) return text.replace(/^navBehavior\s*:.*$/m, line);
    if (/^navLogo\s*:.*$/m.test(text)) return text.replace(/^(navLogo\s*:.*)$/m, '$1\n' + line);
    return line + '\n' + text;
  }

  function loadNavBehaviorConfig() {
    var select = document.getElementById('cfgNavBehavior');
    if (!select || !getGhToken()) return;
    clearError('cfgNavError');
    ghFetch('/repos/' + GH_REPO + '/contents/data/site.yaml')
      .then(function (file) {
        siteConfigSha = file.sha;
        select.value = readNavBehavior(base64Decode(file.content));
      })
      .catch(function (error) {
        showError('导航设置加载失败：' + (error.message || error), 'cfgNavError');
      });
  }

  function saveNavBehaviorConfig() {
    if (!getGhToken()) {
      showError('请先授权 GitHub 后再保存导航设置。', 'cfgNavError');
      return;
    }
    var select = document.getElementById('cfgNavBehavior');
    var btn = document.getElementById('cfgNavSaveBtn');
    var value = select ? select.value : 'auto';
    clearError('cfgNavError');
    if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
    ghFetch('/repos/' + GH_REPO + '/contents/data/site.yaml')
      .then(function (file) {
        siteConfigSha = file.sha;
        var next = writeNavBehavior(base64Decode(file.content), value);
        return ghFetch('/repos/' + GH_REPO + '/contents/data/site.yaml', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: '更新导航栏行为: ' + value, content: base64Encode(next), sha: siteConfigSha })
        });
      })
      .then(function () {
        showToast('导航栏行为已保存，站点重建后生效', 'success');
      })
      .catch(function (error) {
        showError('导航设置保存失败：' + (error.message || error), 'cfgNavError');
      })
      .finally(function () {
        if (btn) { btn.disabled = false; btn.textContent = '保存导航设置'; }
      });
  }

  /* ── 文章卡片样式 (data/cards.yaml 读写) ── */
  var cardsSha = null;
  function loadCardStyle() {
    var select = document.getElementById('cfgCardStyle');
    if (!select || !getGhToken()) return;
    ghFetch('/repos/' + GH_REPO + '/contents/data/cards.yaml')
      .then(function (file) {
        cardsSha = file.sha;
        var m = atob(String(file.content).replace(/\s/g, '')).match(/^style\s*[:=]\s*["']?([\w]+)["']?/m);
        if (m && ['grid', 'horizontal', 'fullscreen', 'feature'].includes(m[1])) select.value = m[1];
        syncCardPreviewSelect();
        renderCardPreview();
      renderFontPreview();
      })
      .catch(function () { /* 文件缺失时保持默认 */ });
  }

  function renderCardPreview() {
    var posts = ghPostsCache.slice(0, 3);
    if (!posts.length) {
      posts = [
        { title: '构建现代化个人博客', date: '2026-08-06' },
        { title: 'Rust 所有权模型', date: '2025-06-15' },
        { title: 'Container Queries 指南', date: '2025-04-10' }
      ];
    }
    var glyphs = ['构', 'R', 'C'];
    var gridEl = document.getElementById('cpGridPreview');
    var listEl = document.getElementById('cpHListPreview');
    var featureEl = document.getElementById('cpFeaturePreview');
    if (gridEl) {
      gridEl.innerHTML = posts.map(function (p, i) {
        return '<div class="cp-card"><div class="cp-thumb">' + (glyphs[i] || '▦') + '</div>' +
          '<div class="cp-title">' + escapeHtml(p.title) + '</div>' +
          '<div class="cp-date">' + escapeHtml(String(p.date || p.created_at || '').slice(0, 10)) + '</div></div>';
      }).join('');
    }
    if (listEl) {
      listEl.innerHTML = posts.map(function (p, i) {
        return '<div class="cp-hcard"><div class="cp-thumb">' + (glyphs[i] || '▦') + '</div>' +
          '<div class="cp-body"><div class="cp-title">' + escapeHtml(p.title) + '</div>' +
          '<div class="cp-date">' + escapeHtml(String(p.date || p.created_at || '').slice(0, 10)) + ' · 5 min read</div></div></div>';
      }).join('');
    }
    if (featureEl) {
      var first = posts[0] || { title: '构建现代化个人博客', date: '2026-08-06' };
      featureEl.innerHTML = '<div class="cp-feature-inner">' +
        '<div class="cp-fs-date">' + escapeHtml(String(first.date || first.created_at || '').slice(0, 10)) + ' · 5 min</div>' +
        '<div class="cp-fs-title">' + escapeHtml(first.title) + '</div>' +
        '<div class="cp-fs-quote">2:1 横向标题封面，用于突出单篇文章。</div>' +
      '</div>';
    }
  }

  function syncCardPreviewSelect() {
    var select = document.getElementById('cfgCardStyle');
    var selected = select ? select.value : 'grid';
    document.querySelectorAll('.cp-col').forEach(function (col) {
      col.classList.toggle('is-selected', col.dataset.cp === selected);
    });
  }
  /* ── 标题字体预览 (设置面板) ── */
  var FONT_PREVIEWS = [
    { value: 'display', label: 'Playfair Display（杂志衬线·默认）', font: "'Playfair Display', Georgia, serif" },
    { value: 'grotesk', label: 'Space Grotesk（几何无衬线）', font: "'Space Grotesk', sans-serif" },
    { value: 'mono', label: 'JetBrains Mono（等宽）', font: "'JetBrains Mono', monospace" },
    { value: 'serif', label: 'Georgia 衬线', font: "Georgia, 'Times New Roman', serif" },
    { value: 'sans', label: '系统无衬线（苹方/雅黑）', font: "system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif" },
    { value: 'song', label: '宋体（Songti/SimSun）', font: "'Songti SC', 'Noto Serif SC', 'SimSun', serif" },
    { value: 'kai', label: '楷体（Kaiti/KaiTi）', font: "'Kaiti SC', 'KaiTi', 'STKaiti', serif" },
    { value: 'black', label: '特粗黑体（900）', font: "'Space Grotesk', sans-serif", weight: 900 },
    { value: 'custom', label: '自定义字体（上传文件）', font: "serif", custom: true }
  ];
  function renderFontPreview() {
    var list = document.getElementById('fontPreviewList');
    if (!list) return;
    /* 自定义字体: 从文章 front matter 提取真实字体文件动态加载 */
    var customFont = null;
    var customFontName = 'CustomFontPreview';
    var i;
    for (i = 0; i < (ghPostsCache || []).length; i++) {
      var p = ghPostsCache[i];
      if (p.entryTitleFont === 'custom' && p.entryTitleFontFile) { customFont = p.entryTitleFontFile; customFontName = p.entryTitleFontName || customFontName; break; }
    }
    var customFontCss = '';
    if (customFont) {
      var format = 'truetype';
      if (/\.woff2$/i.test(customFont)) format = 'woff2';
      else if (/\.woff$/i.test(customFont)) format = 'woff';
      else if (/\.otf$/i.test(customFont)) format = 'opentype';
      customFontCss = "@font-face { font-family: '" + customFontName + "'; src: url('" + customFont + "?v=" + Date.now() + "') format('" + format + "'); font-display: swap; }";
      var st = document.createElement('style');
      st.id = 'fontPreviewCustomFace';
      st.textContent = customFontCss;
      var old = document.getElementById('fontPreviewCustomFace');
      if (old) old.remove();
      document.head.appendChild(st);
    }
    list.innerHTML = FONT_PREVIEWS.map(function (f) {
      var weight = f.weight ? 'font-weight:' + f.weight + ';' : '';
      var font = f.font;
      if (f.custom && customFont) font = "'" + customFontName + "', serif";
      var note = (f.custom && customFont) ? '（' + customFont.split('/').pop() + '）' : '';
      return '<div class="fp-item"><span class="fp-name">' + f.label + note + '</span>' +
        '<span class="fp-sample" style="font-family:' + font + ';' + weight + '">构建现代化博客｜Hello World</span></div>';
    }).join('');
  }

  var cardStyleSelect = document.getElementById('cfgCardStyle');
  if (cardStyleSelect) cardStyleSelect.addEventListener('change', syncCardPreviewSelect);

  var cardSaveBtn = document.getElementById('cfgCardSaveBtn');
  if (cardSaveBtn) cardSaveBtn.addEventListener('click', function () {
    var select = document.getElementById('cfgCardStyle');
    var style = select ? select.value : 'grid';
    var content = '# 卡片样式 (管理面板「卡片样式」可编辑)\n# grid = 网格 | horizontal = 横向长条 | fullscreen = 全屏杂志封面 | feature = 2:1 精选横幅\nstyle: "' + style + '"\n';
    var btn = cardSaveBtn;
    btn.disabled = true;
    btn.textContent = '保存中…';
    ghFetch('/repos/' + GH_REPO + '/contents/data/cards.yaml')
      .then(function (file) {
        cardsSha = file.sha;
        return ghFetch('/repos/' + GH_REPO + '/contents/data/cards.yaml', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: '更新卡片样式: ' + style, content: base64Encode(content), sha: cardsSha })
        });
      })
      .then(function () {
        var styleLabel = style === 'horizontal' ? '横向长条' : style === 'fullscreen' ? '全屏杂志封面' : style === 'feature' ? '精选横幅' : '当前网格';
        showToast('卡片样式已保存：' + styleLabel + '，站点约 1 分钟重建生效', 'success');
        var hint = document.getElementById('cfgCardHint');
        if (hint) hint.textContent = '已提交，Cloudflare 重建中…';
      })
      .catch(function (error) {
        var errEl = document.getElementById('cfgCardError');
        if (errEl) { errEl.textContent = error.message || '保存失败'; errEl.hidden = false; }
      })
      .finally(function () {
        btn.disabled = false;
        btn.textContent = '保存卡片样式';
      });
  });

  /* ── 浏览器登录 (本地 Cookie 桥: Chrome CDP 打开真实登录页 → 自动读取 HttpOnly Cookie) ──
     桥端点: http://localhost:8788 (GET /api/status, /api/open?url=, /api/cookies, /api/close)
     一键启动器: threads-repost/bridge/chrome-debug.sh / .bat */
  var browserBridgeBase = 'http://localhost:8788';
  var browserLoginBtn = document.getElementById('cfgThreadsBrowserLogin');
  var browserCancelBtn = document.getElementById('cfgThreadsBrowserCancel');
  var browserHintEl = document.getElementById('cfgThreadsBrowserHint');
  var browserErrorEl = document.getElementById('cfgThreadsBrowserError');
  var browserPollTimer = null;

  function setBrowserHint(msg) {
    if (browserHintEl) browserHintEl.textContent = msg || '';
  }
  function setBrowserError(msg) {
    if (browserErrorEl) { browserErrorEl.textContent = msg || ''; browserErrorEl.hidden = !msg; }
  }
  function browserBridgeFetch(path) {
    return fetch(browserBridgeBase + path, { cache: 'no-store' }).then(function (r) {
      return r.json().catch(function () { throw new Error('桥响应异常 (HTTP ' + r.status + ')'); });
    });
  }

  function stopBrowserPolling() {
    if (browserPollTimer) { clearInterval(browserPollTimer); browserPollTimer = null; }
    if (browserCancelBtn) browserCancelBtn.hidden = true;
    if (browserLoginBtn) { browserLoginBtn.disabled = false; browserLoginBtn.textContent = '打开浏览器登录'; }
  }

  function startBrowserLogin() {
    setBrowserError('');
    setBrowserHint('');
    browserBridgeFetch('/api/status').then(function (status) {
      if (!status.chrome) {
        setBrowserError('未检测到 Cookie 桥。请先运行一键启动器（threads-repost/bridge/chrome-debug.sh，Windows: chrome-debug.bat），启动后点「重试」。');
        return;
      }
      browserLoginBtn.disabled = true;
      browserLoginBtn.textContent = '等待登录…';
      if (browserCancelBtn) browserCancelBtn.hidden = false;
      return browserBridgeFetch('/api/open?url=' + encodeURIComponent('https://www.threads.com/'))
        .then(function (open) {
          if (!open.ok) throw new Error(open.error || '打开浏览器窗口失败');
          setBrowserHint('浏览器已弹出，请在弹出的窗口中登录 Threads（登录完成后自动获取）');
        });
    }).then(function () {
      var waited = 0;
      browserPollTimer = setInterval(function () {
        browserBridgeFetch('/api/cookies').then(function (r) {
          if (!r.ok) {
            /* 桥报错(未登录/验证失败): 持续等待但明确告知, 用户可重新登录或点取消 */
            setBrowserError(r.error || '读取 Cookie 失败，请检查浏览器窗口');
            return;
          }
          var c = r.cookies || {};
          var sessionid = c.sessionid;
          if (!sessionid) return;
          stopBrowserPolling();
          setBrowserError('');
          var cookie = 'sessionid=' + sessionid +
            (c.ds_user_id ? '; ds_user_id=' + c.ds_user_id : '') +
            (c.csrftoken ? '; csrftoken=' + c.csrftoken : '');
          try { localStorage.setItem(threadsCookieKey, cookie); } catch (e) {}
          if (threadsCookieInput) threadsCookieInput.value = cookie;
          updatePlatformStatus();
          setBrowserHint('登录成功 · Cookie 已自动保存');
          showToast('浏览器登录成功，Cookie 已保存', 'success');
          browserBridgeFetch('/api/close').catch(function () {});
        }).catch(function () {});
        waited += 2500;
        if (waited > 300000) {
          stopBrowserPolling();
          setBrowserError('等待登录超时（5 分钟）。请在弹出的浏览器中完成登录后重新点击按钮。');
        }
      }, 2500);
    }).catch(function (e) {
      stopBrowserPolling();
      setBrowserError((e && e.message) || '浏览器登录失败');
    });
  }

  if (browserLoginBtn) browserLoginBtn.addEventListener('click', function () {
    if (browserPollTimer) { stopBrowserPolling(); }
    startBrowserLogin();
  });
  if (browserCancelBtn) browserCancelBtn.addEventListener('click', function () {
    stopBrowserPolling();
    browserBridgeFetch('/api/close').catch(function () {});
    setBrowserHint('已取消');
  });

  /* ── Threads 串文转发 (平台管理面板: 自动登录 + Cookie + 爬取) ── */
  var threadsCookieKey = 'blog_threads_cookie';
  var threadsSaveBtn = document.getElementById('cfgThreadsSave');
  var threadsTestBtn = document.getElementById('cfgThreadsTest');
  var threadsFetchBtn = document.getElementById('cfgThreadsFetch');
  var threadsCookieInput = document.getElementById('cfgThreadsCookie');
  var threadsUrlInput = document.getElementById('cfgThreadsUrl');
  var threadsErrorEl = document.getElementById('cfgThreadsError');
  var threadsFetchErrorEl = document.getElementById('cfgThreadsFetchError');
  var threadsHintEl = document.getElementById('cfgThreadsHint');
  var threadsLoginBtn = document.getElementById('cfgThreadsLogin');
  var threadsLoginUser = document.getElementById('cfgThreadsUser');
  var threadsLoginPass = document.getElementById('cfgThreadsPass');
  var threadsLoginHintEl = document.getElementById('cfgThreadsLoginHint');
  var threadsLoginErrorEl = document.getElementById('cfgThreadsLoginError');
  var threadsClearBtn = document.getElementById('cfgThreadsClear');
  var platformStatusEl = document.getElementById('pltStatus');

  function setThreadsError(msg) {
    if (threadsErrorEl) { threadsErrorEl.textContent = msg || ''; threadsErrorEl.hidden = !msg; }
  }
  function setThreadsFetchError(msg) {
    if (threadsFetchErrorEl) { threadsFetchErrorEl.textContent = msg || ''; threadsFetchErrorEl.hidden = !msg; }
  }
  /* 把 supabase-js invoke 结果/错误翻译成人话:
     v2 对非 2xx 不 reject, 而是 resolve 成 { data: null, error: FunctionsHttpError },
     error.context 是 Response, 真实错误原因在 context.json() 里 */
  function checkInvoke(res) {
    if (res && res.error) throw res.error;   // FunctionsHttpError / RelayError / FetchError
    var data = res && res.data;
    if (!data) throw new Error('函数未返回数据');
    if (data.error) throw new Error(data.error);
    return data;
  }
  function describeInvokeError(e) {
    var ctx = e && e.context;
    if (ctx && typeof ctx.json === 'function') {
      return ctx.json().then(function (body) {
        var msg = (body && (body.error || body.message)) || ('HTTP ' + ctx.status);
        return '函数返回错误 (HTTP ' + ctx.status + ')：' + msg;
      }).catch(function () {
        return '函数返回错误 (HTTP ' + (ctx.status || '?') + ')';
      });
    }
    if (ctx && ctx.status) return Promise.resolve('函数返回错误 (HTTP ' + ctx.status + ')');
    var msg = (e && e.message) || String(e);
    if (/Failed to fetch|NetworkError|load failed/i.test(msg)) return Promise.resolve('无法连接函数服务（网络/函数未部署？）');
    return Promise.resolve(msg);
  }
  function setThreadsHint(msg) {
    if (threadsHintEl) threadsHintEl.textContent = msg || '';
  }
  function setThreadsLoginHint(msg) {
    if (threadsLoginHintEl) threadsLoginHintEl.textContent = msg || '';
  }
  function setThreadsLoginError(msg) {
    if (threadsLoginErrorEl) { threadsLoginErrorEl.textContent = msg || ''; threadsLoginErrorEl.hidden = !msg; }
  }
  function updatePlatformStatus() {
    if (!platformStatusEl) return;
    var cookie = '';
    try { cookie = localStorage.getItem(threadsCookieKey) || ''; } catch (e) {}
    if (!cookie) { platformStatusEl.textContent = ''; return; }
    var sid = (cookie.match(/sessionid=([^;\s]+)/) || [])[1] || '';
    platformStatusEl.innerHTML = '<span class="status-dot status-published"></span>Cookie 已配置' +
      (sid ? ' · sessionid ' + sid.slice(0, 8) + '…' : '');
  }
  if (threadsCookieInput) {
    try { threadsCookieInput.value = localStorage.getItem(threadsCookieKey) || ''; } catch (e) {}
  }
  updatePlatformStatus();
  if (threadsSaveBtn) threadsSaveBtn.addEventListener('click', function () {
    try { localStorage.setItem(threadsCookieKey, threadsCookieInput.value.trim()); } catch (e) {}
    setThreadsError('');
    updatePlatformStatus();
    showToast('Threads Cookie 已保存（存于本机浏览器）', 'success');
  });
  if (threadsClearBtn) threadsClearBtn.addEventListener('click', function () {
    try { localStorage.removeItem(threadsCookieKey); } catch (e) {}
    if (threadsCookieInput) threadsCookieInput.value = '';
    setThreadsError('');
    updatePlatformStatus();
    showToast('Cookie 已清除', 'success');
  });
  if (threadsLoginBtn) threadsLoginBtn.addEventListener('click', function () {
    var username = (threadsLoginUser.value || '').trim();
    var password = threadsLoginPass.value;
    if (!username || !password) { setThreadsLoginError('请输入账号和密码'); return; }
    setThreadsLoginError('');
    setThreadsLoginHint('');
    threadsLoginBtn.disabled = true;
    threadsLoginBtn.textContent = '登录中…';
    blogSupabase.functions.invoke('threads-login', { body: { username: username, password: password } })
      .then(function (res) {
        var data = checkInvoke(res);
        setThreadsLoginHint('登录成功 · 已自动保存 Cookie');
        try { localStorage.setItem(threadsCookieKey, data.cookie); } catch (e) {}
        if (threadsCookieInput) threadsCookieInput.value = data.cookie;
        updatePlatformStatus();
        showToast('登录成功，Cookie 已自动保存', 'success');
        threadsLoginPass.value = '';
      })
      .catch(function (e) {
        describeInvokeError(e).then(function (msg) {
          setThreadsLoginError(msg + '（如需验证码/双因素，请用浏览器登录）');
        });
      })
      .finally(function () {
        threadsLoginBtn.disabled = false;
        threadsLoginBtn.textContent = '自动登录';
      });
  });
  if (threadsTestBtn) threadsTestBtn.addEventListener('click', function () {
    setThreadsError('');
    setThreadsHint('');
    threadsTestBtn.disabled = true;
    /* 桥模式: 真实浏览器渲染提取 (Threads 帖子为客户端渲染, og 元数据已废弃) */
    var testUrl = (threadsUrlInput.value || '').trim() || 'https://www.threads.com/@chaoliang_/post/Db5rr3Cm5Ht';
    browserBridgeFetch('/api/fetch?url=' + encodeURIComponent(testUrl))
      .then(function (r) {
        if (!r.ok) throw new Error(r.error || '抓取失败');
        return blogSupabase.functions.invoke('threads-fetch', { body: { json: r.data } });
      })
      .then(function (res) {
        var data = checkInvoke(res);
        setThreadsHint('连接成功 · 已生成资源: ' + (data.id || ''));
        showToast('Threads 连接成功', 'success');
      })
      .catch(function (e) {
        describeInvokeError(e).then(function (msg) {
          if (/桥|chrome-debug|浏览器/.test(msg)) {
            /* 桥不可用 → 降级: 服务端直爬 */
            var cookie = threadsCookieInput.value.trim();
            if (!cookie) { setThreadsError('Cookie 桥不可用且未配置 Cookie：' + msg); return; }
            blogSupabase.functions.invoke('threads-fetch', { body: { url: testUrl, cookie: cookie } })
              .then(function (res2) {
                var d2 = checkInvoke(res2);
                setThreadsHint('连接成功（服务端直爬）· 资源: ' + (d2.id || ''));
                showToast('Threads 连接成功', 'success');
              })
              .catch(function (e2) {
                describeInvokeError(e2).then(function (msg2) {
                  if (/Cookie|无效|过期|提取串文/i.test(msg2)) setThreadsError('Cookie 无效或已过期：' + msg2);
                  else setThreadsError('测试失败：' + msg2);
                });
              })
              .finally(function () { threadsTestBtn.disabled = false; });
            return;
          }
          if (/Cookie|无效|过期|提取串文/i.test(msg)) setThreadsError('Cookie 无效或已过期：' + msg);
          else setThreadsError('测试失败：' + msg);
        });
      })
      .finally(function () { threadsTestBtn.disabled = false; });
  });
  if (threadsFetchBtn) threadsFetchBtn.addEventListener('click', function () {
    var url = (threadsUrlInput.value || '').trim();
    if (!url) { setThreadsFetchError('请输入 Threads 链接'); return; }
    if (!/threads\.(net|com)\/@[^/]+\/post\/[A-Za-z0-9_-]+/i.test(url)) { setThreadsFetchError('无效的 Threads 串文链接'); return; }
    setThreadsFetchError('');
    setThreadsHint('');
    threadsFetchBtn.disabled = true;
    threadsFetchBtn.textContent = '爬取中…';
    /* 桥模式: 真实浏览器渲染提取 → Edge 入库 */
    browserBridgeFetch('/api/fetch?url=' + encodeURIComponent(url))
      .then(function (r) {
        if (!r.ok) throw new Error(r.error || '抓取失败');
        return blogSupabase.functions.invoke('threads-fetch', { body: { json: r.data } });
      })
      .then(function (res) {
        var data = checkInvoke(res);
        setThreadsHint('已生成静态资源: ' + (data.publicUrl || ''));
        showToast('串文资源已生成', 'success');
      })
      .catch(function (e) {
        describeInvokeError(e).then(function (msg) {
          if (/桥|chrome-debug|浏览器/.test(msg)) {
            /* 桥不可用 → 降级: 服务端直爬 */
            var cookie = threadsCookieInput.value.trim();
            if (!cookie) { setThreadsFetchError('Cookie 桥不可用且未配置 Cookie：' + msg); return; }
            blogSupabase.functions.invoke('threads-fetch', { body: { url: url, cookie: cookie } })
              .then(function (res2) {
                var d2 = checkInvoke(res2);
                setThreadsHint('已生成静态资源（服务端直爬）: ' + (d2.publicUrl || ''));
                showToast('串文资源已生成', 'success');
              })
              .catch(function (e2) {
                describeInvokeError(e2).then(function (msg2) {
                  setThreadsFetchError('爬取失败：' + msg2);
                });
              })
              .finally(function () {
                threadsFetchBtn.disabled = false;
                threadsFetchBtn.textContent = '爬取并生成资源';
              });
            return;
          }
          setThreadsFetchError('爬取失败：' + msg);
        });
      })
      .finally(function () {
        threadsFetchBtn.disabled = false;
        threadsFetchBtn.textContent = '爬取并生成资源';
      });
  });

  renderFontPreview();
  var cfgSaveBtn = document.getElementById('cfgSaveBtn');
  if (cfgSaveBtn) cfgSaveBtn.addEventListener('click', saveWelcomeConfig);
  var cfgReloadBtn = document.getElementById('cfgReloadBtn');
  if (cfgReloadBtn) cfgReloadBtn.addEventListener('click', loadWelcomeConfig);
  var cfgNavSaveBtn = document.getElementById('cfgNavSaveBtn');
  if (cfgNavSaveBtn) cfgNavSaveBtn.addEventListener('click', saveNavBehaviorConfig);
  var cfgNavReloadBtn = document.getElementById('cfgNavReloadBtn');
  if (cfgNavReloadBtn) cfgNavReloadBtn.addEventListener('click', loadNavBehaviorConfig);

  /* ── 播放器配置 (data/player.yaml 读写) ── */
  var playerCfgSha = null;
  var PLAYER_FIELDS = {
    enabled: 'playerEnabled',
    autoLoad: 'playerAutoLoad',
    playlistId: 'playerPlaylistId',
    proxyBase: 'playerProxyBase',
    limit: 'playerLimit',
    level: 'playerLevel',
    side: 'playerSide',
    fontSize: 'playerFontSize',
    spacing: 'playerSpacing',
    tilt: 'playerTilt',
    curve: 'playerCurve',
    fade: 'playerFade',
    minOpacity: 'playerMinOpacity',
    blur: 'playerBlur',
    smoothing: 'playerSmoothing',
    inset: 'playerInset'
  };
  var PLAYER_DEFAULTS = {
    enabled: true,
    autoLoad: false,
    playlistId: '',
    proxyBase: 'https://blog-music-api.onrender.com',
    limit: 30,
    level: 'exhigh',
    side: 'left',
    fontSize: 3,
    spacing: 1.4,
    tilt: 6,
    curve: 1,
    fade: 0.25,
    minOpacity: 0.05,
    blur: 2,
    smoothing: 190,
    inset: 80
  };

  function setPlayerHint(message) {
    var hint = document.getElementById('playerCfgHint');
    if (hint) hint.textContent = message || '';
  }

  function setPlayerError(message) {
    var el = document.getElementById('playerCfgError');
    if (!el) return;
    el.textContent = message || '';
    el.hidden = !message;
  }

  function readBoolean(value) {
    return value === true || value === 'true';
  }

  function fillPlayerForm(cfg) {
    cfg = Object.assign({}, PLAYER_DEFAULTS, cfg || {});
    Object.keys(PLAYER_FIELDS).forEach(function (key) {
      var el = document.getElementById(PLAYER_FIELDS[key]);
      if (!el) return;
      if (key === 'enabled' || key === 'autoLoad') el.value = String(readBoolean(cfg[key]));
      else el.value = cfg[key] == null ? '' : cfg[key];
    });
  }

  function numberField(id, fallback) {
    var el = document.getElementById(id);
    var value = Number(el ? el.value : '');
    return Number.isFinite(value) ? value : fallback;
  }

  function readPlayerForm() {
    return {
      enabled: readBoolean(document.getElementById('playerEnabled').value),
      autoLoad: readBoolean(document.getElementById('playerAutoLoad').value),
      playlistId: String(document.getElementById('playerPlaylistId').value || '').trim(),
      proxyBase: String(document.getElementById('playerProxyBase').value || PLAYER_DEFAULTS.proxyBase).trim(),
      limit: Math.min(200, Math.max(1, Math.round(numberField('playerLimit', PLAYER_DEFAULTS.limit)))),
      level: document.getElementById('playerLevel').value || PLAYER_DEFAULTS.level,
      side: document.getElementById('playerSide').value === 'right' ? 'right' : 'left',
      fontSize: numberField('playerFontSize', PLAYER_DEFAULTS.fontSize),
      spacing: numberField('playerSpacing', PLAYER_DEFAULTS.spacing),
      tilt: numberField('playerTilt', PLAYER_DEFAULTS.tilt),
      curve: numberField('playerCurve', PLAYER_DEFAULTS.curve),
      fade: numberField('playerFade', PLAYER_DEFAULTS.fade),
      minOpacity: numberField('playerMinOpacity', PLAYER_DEFAULTS.minOpacity),
      blur: numberField('playerBlur', PLAYER_DEFAULTS.blur),
      smoothing: Math.round(numberField('playerSmoothing', PLAYER_DEFAULTS.smoothing)),
      inset: Math.round(numberField('playerInset', PLAYER_DEFAULTS.inset))
    };
  }

  function yamlScalar(value) {
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (typeof value === 'number') return String(value);
    return '"' + String(value == null ? '' : value).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  }

  function serializePlayerConfig(values) {
    return [
      '# 悬浮播放器配置（管理后台「播放器配置」可编辑）',
      'enabled: ' + yamlScalar(values.enabled),
      'autoLoad: ' + yamlScalar(values.autoLoad),
      'playlistId: ' + yamlScalar(values.playlistId),
      'proxyBase: ' + yamlScalar(values.proxyBase),
      'limit: ' + yamlScalar(values.limit),
      'level: ' + yamlScalar(values.level),
      'side: ' + yamlScalar(values.side),
      'fontSize: ' + yamlScalar(values.fontSize),
      'spacing: ' + yamlScalar(values.spacing),
      'tilt: ' + yamlScalar(values.tilt),
      'curve: ' + yamlScalar(values.curve),
      'fade: ' + yamlScalar(values.fade),
      'minOpacity: ' + yamlScalar(values.minOpacity),
      'blur: ' + yamlScalar(values.blur),
      'smoothing: ' + yamlScalar(values.smoothing),
      'inset: ' + yamlScalar(values.inset)
    ].join('\n') + '\n';
  }

  function loadPlayerConfig() {
    if (!getGhToken()) {
      setPlayerError('请先授权 GitHub 后再编辑播放器配置。');
      return Promise.resolve();
    }
    setPlayerError('');
    setPlayerHint('读取中...');
    return ghFetch('/repos/' + GH_REPO + '/contents/data/player.yaml')
      .then(function (file) {
        playerCfgSha = file.sha;
        var cfg = parseDataSimple(atob(String(file.content).replace(/\s/g, '')));
        fillPlayerForm(cfg);
        setPlayerHint('已加载 data/player.yaml');
      })
      .catch(function (error) {
        setPlayerError('播放器配置加载失败：' + (error.message || error));
        fillPlayerForm(PLAYER_DEFAULTS);
      });
  }

  function savePlayerConfig() {
    if (!getGhToken()) {
      setPlayerError('请先授权 GitHub 后再保存播放器配置。');
      return;
    }
    var values = readPlayerForm();
    var text = serializePlayerConfig(values);
    var btn = document.getElementById('playerCfgSaveBtn');
    var btn2 = document.getElementById('playerCfgSaveBtn2');
    [btn, btn2].forEach(function (item) {
      if (item) { item.disabled = true; item.textContent = '保存中...'; }
    });
    setPlayerError('');
    setPlayerHint('提交到 GitHub...');
    ghFetch('/repos/' + GH_REPO + '/contents/data/player.yaml')
      .then(function (file) {
        playerCfgSha = file.sha;
        return ghFetch('/repos/' + GH_REPO + '/contents/data/player.yaml', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: '更新播放器配置',
            content: base64Encode(text),
            sha: playerCfgSha
          })
        });
      })
      .then(function () {
        showToast('播放器配置已保存，站点重建后生效', 'success');
        setPlayerHint('已提交，等待站点重建');
      })
      .catch(function (error) {
        setPlayerError('保存失败：' + (error.message || error));
      })
      .finally(function () {
        if (btn) { btn.disabled = false; btn.textContent = '保存配置'; }
        if (btn2) { btn2.disabled = false; btn2.textContent = '保存播放器配置'; }
      });
  }

  var playerQrTimer = null;
  var playerQrLoginButton = document.getElementById('playerQrLoginBtn');
  if (playerQrLoginButton && playerQrLoginButton.parentNode) {
    var playerTokenLabel = document.createElement('label');
    playerTokenLabel.className = 'sf-field sf-wide';
    playerTokenLabel.innerHTML = '<span>API 管理密钥</span>';
    var playerTokenInput = document.createElement('input');
    playerTokenInput.id = 'playerAdminToken';
    playerTokenInput.type = 'password';
    playerTokenInput.autocomplete = 'off';
    playerTokenInput.placeholder = '仅用于当前管理会话';
    playerTokenLabel.appendChild(playerTokenInput);
    var playerLoginActions = playerQrLoginButton.parentNode;
    playerLoginActions.parentNode.insertBefore(playerTokenLabel, playerLoginActions);
  }

  function stopPlayerQrPolling() {
    if (playerQrTimer) window.clearTimeout(playerQrTimer);
    playerQrTimer = null;
  }

  function playerProxyBase() {
    return String(document.getElementById('playerProxyBase').value || PLAYER_DEFAULTS.proxyBase).trim().replace(/\/$/, '');
  }

  function playerProxyUrl(path, params) {
    var url = playerProxyBase() + path;
    var qs = new URLSearchParams(params || {});
    var text = qs.toString();
    return text ? url + '?' + text : url;
  }

  function playerProxyGet(path, params) {
    var headers = {};
    var adminTokenInput = document.getElementById('playerAdminToken');
    var adminToken = String(adminTokenInput ? adminTokenInput.value : '').trim();
    if (adminToken && /^\/api\/netease\/(login\/qr|login\/check|logout)$/.test(path)) {
      headers.Authorization = 'Bearer ' + adminToken;
    }
    return fetch(playerProxyUrl(path, params), { cache: 'no-store', headers: headers }).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (error) {}
        if (!res.ok || !data || data.ok === false) {
          throw new Error((data && data.error) || ('代理请求失败：HTTP ' + res.status));
        }
        return data;
      });
    });
  }

  function setPlayerProxyStatus(message) {
    var el = document.getElementById('playerProxyStatus');
    if (el) el.textContent = message || '';
    setPlayerHint(message || '');
  }

  function renderPlayerQr(data) {
    var box = document.getElementById('playerLoginQr');
    if (!box) return;
    box.hidden = false;
    box.innerHTML = [
      '<span>请使用网易云音乐 App 扫码登录</span>',
      data.qrimg
        ? '<img src="' + escapeHtml(data.qrimg) + '" alt="Netease QR Login" style="display:block;width:180px;height:180px;margin-top:10px;border:1px solid var(--line);background:#fff;">'
        : '<a class="admin-row-action" href="' + escapeHtml(data.qrurl || '#') + '" target="_blank" rel="noopener">打开登录二维码</a>',
      '<small class="hint">二维码会自动检测登录状态，成功后代理会保存网易云 cookie。</small>'
    ].join('');
  }

  function checkNeteaseStatus() {
    setPlayerProxyStatus('正在检查代理...');
    return playerProxyGet('/api/netease/status').then(function (data) {
      var parts = [];
      parts.push(data.loginSupported ? 'NeteaseCloudMusicApi 已连接' : '代理可用，但未配置 NETEASE_API_BASE');
      parts.push(data.hasCookie ? '已有登录会话' : '未登录');
      if (data.loggedIn) parts.push('账号有效');
      if (data.loginError) parts.push('登录状态检查失败：' + data.loginError);
      setPlayerProxyStatus(parts.join('；'));
      return data;
    }).catch(function (error) {
      setPlayerProxyStatus('代理检查失败：' + (error.message || error));
      throw error;
    });
  }

  function pollNeteaseQr(key) {
    stopPlayerQrPolling();
    playerQrTimer = window.setTimeout(function () {
      playerProxyGet('/api/netease/login/check', { key: key }).then(function (data) {
        if (data.code === 803 || data.loggedIn) {
          setPlayerProxyStatus('扫码登录成功，网易云会话已保存。');
          stopPlayerQrPolling();
          checkNeteaseStatus().catch(function () {});
          return;
        }
        if (data.code === 800) {
          setPlayerProxyStatus('二维码已过期，请重新生成。');
          stopPlayerQrPolling();
          return;
        }
        setPlayerProxyStatus(data.code === 802 ? '已扫码，请在手机上确认登录。' : '等待扫码...');
        pollNeteaseQr(key);
      }).catch(function (error) {
        setPlayerProxyStatus('二维码状态检查失败：' + (error.message || error));
        stopPlayerQrPolling();
      });
    }, 1800);
  }

  function startNeteaseQrLogin() {
    stopPlayerQrPolling();
    setPlayerProxyStatus('正在生成网易云登录二维码...');
    return playerProxyGet('/api/netease/login/qr').then(function (data) {
      renderPlayerQr(data);
      setPlayerProxyStatus('二维码已生成，等待扫码...');
      pollNeteaseQr(data.key);
    }).catch(function (error) {
      setPlayerProxyStatus('生成二维码失败：' + (error.message || error));
      throw error;
    });
  }

  function testNeteasePlaylist() {
    var id = String(document.getElementById('playerPlaylistId').value || '').trim();
    if (!id) {
      setPlayerProxyStatus('请先填写网易云歌单 ID。');
      return Promise.resolve();
    }
    setPlayerProxyStatus('正在解析歌单...');
    return playerProxyGet('/api/netease/playlist', {
      id: id,
      limit: document.getElementById('playerLimit').value || PLAYER_DEFAULTS.limit,
      level: document.getElementById('playerLevel').value || PLAYER_DEFAULTS.level
    }).then(function (data) {
      setPlayerProxyStatus('歌单解析成功：共 ' + data.total + ' 首，可播放 ' + data.playable + ' 首。');
      return data;
    }).catch(function (error) {
      setPlayerProxyStatus('歌单解析失败：' + (error.message || error));
      throw error;
    });
  }

  function logoutNetease() {
    stopPlayerQrPolling();
    setPlayerProxyStatus('正在退出网易云...');
    return playerProxyGet('/api/netease/logout').then(function () {
      var box = document.getElementById('playerLoginQr');
      if (box) {
        box.hidden = true;
        box.innerHTML = '';
      }
      setPlayerProxyStatus('已退出网易云登录。');
    }).catch(function (error) {
      setPlayerProxyStatus('退出失败：' + (error.message || error));
      throw error;
    });
  }

  var playerCfgReloadBtn = document.getElementById('playerCfgReloadBtn');
  if (playerCfgReloadBtn) playerCfgReloadBtn.addEventListener('click', loadPlayerConfig);
  var playerCfgSaveBtn = document.getElementById('playerCfgSaveBtn');
  if (playerCfgSaveBtn) playerCfgSaveBtn.addEventListener('click', savePlayerConfig);
  var playerCfgSaveBtn2 = document.getElementById('playerCfgSaveBtn2');
  if (playerCfgSaveBtn2) playerCfgSaveBtn2.addEventListener('click', savePlayerConfig);
  var playerProxyStatusBtn = document.getElementById('playerProxyStatusBtn');
  if (playerProxyStatusBtn) playerProxyStatusBtn.addEventListener('click', function () { checkNeteaseStatus().catch(function () {}); });
  var playerQrLoginBtn = document.getElementById('playerQrLoginBtn');
  if (playerQrLoginBtn) playerQrLoginBtn.addEventListener('click', function () { startNeteaseQrLogin().catch(function () {}); });
  var playerPlaylistTestBtn = document.getElementById('playerPlaylistTestBtn');
  if (playerPlaylistTestBtn) playerPlaylistTestBtn.addEventListener('click', function () { testNeteasePlaylist().catch(function () {}); });
  var playerLogoutBtn = document.getElementById('playerLogoutBtn');
  if (playerLogoutBtn) playerLogoutBtn.addEventListener('click', function () { logoutNetease().catch(function () {}); });
  fillPlayerForm(PLAYER_DEFAULTS);

  function updateGhAuthStatus() {
    var authorized = Boolean(getGhToken());
    var statusEl = document.getElementById('ghAuthStatus');
    if (statusEl) statusEl.textContent = authorized ? '已授权' : '未授权';
    var dashStatus = document.getElementById('dashboardGhStatus');
    if (dashStatus) {
      dashStatus.innerHTML = '<span class="status-dot ' + (authorized ? 'status-published' : 'status-draft') + '"></span>GitHub: ' + (authorized ? '已授权' : '未授权');
    }
    var authBtn = document.getElementById('ghAuthBtn');
    if (authBtn) authBtn.textContent = authorized ? '重新授权' : 'GitHub 授权';
    if (authorized) {
      refreshPosts().catch(function (error) { showError(errorText(error)); });
      loadPlayerConfig().catch(function () {});
    } else {
      renderPostRows([], 'adminPostTable', true);
      renderPostRows([], 'adminPublishTable', true);
    }
  }

  async function authorizeGitHub(event) {
    var musicAuth = event && event.currentTarget && event.currentTarget.id === 'adminMusicGithubAuth';
    var authBtn = musicAuth ? event.currentTarget : document.getElementById('ghAuthBtn');
    if (musicAuth) clearError('adminMusicError');
    if (authBtn) { authBtn.classList.add('is-loading'); authBtn.disabled = true; }
    try {
      await window.GitHubMedia.authorize();
      if (adminProfile && adminProfile.role === 'superadmin' && adminProfile.account_status === 'active' && !repositoryMode && !content.hidden) updateGhAuthStatus();
      else await openRepositoryMedia();
      showToast('GitHub 授权成功', 'success');
    } catch (e) {
      var target = document.getElementById('repositoryAuthError');
      if (target && !unauthorized.hidden) { target.textContent = e.message; target.hidden = false; }
      else showError(e.message, musicAuth ? 'adminMusicError' : repositoryMode ? 'adminMediaError' : 'adminError');
    } finally {
      if (authBtn) { authBtn.classList.remove('is-loading'); authBtn.disabled = false; }
    }
  }

  async function openRepositoryMedia() {
    if (window.BLOG_MEDIA_BACKEND !== 'github-pages' || !window.GitHubMedia) return false;
    var session = await window.GitHubMedia.session();
    if (!session) return false;
    repositoryMode = true;
    var panel = document.getElementById('repositoryMediaPanel');
    var media = document.querySelector('[data-admin-panel="media"]');
    document.getElementById('repositoryMediaContent').appendChild(media);
    media.hidden = false;
    document.getElementById('repositoryIdentity').textContent = 'GitHub · ' + session.user.login;
    show(panel);
    await loadMedia();
    return true;
  }

  var repositoryAuth = document.getElementById('repositoryMediaAuth');
  if (repositoryAuth) repositoryAuth.addEventListener('click', authorizeGitHub);
  var repositoryLogout = document.getElementById('repositoryLogout');
  if (repositoryLogout) repositoryLogout.addEventListener('click', function () {
    window.localStorage.removeItem('blog_gh_publish_token');
    window.dispatchEvent(new CustomEvent('github-publish:auth'));
    window.location.reload();
  });

  var ghAuthBtn = document.getElementById('ghAuthBtn');
  if (ghAuthBtn) ghAuthBtn.addEventListener('click', authorizeGitHub);
  var ghAuthBtn2 = document.getElementById('ghAuthBtn2');
  if (ghAuthBtn2) ghAuthBtn2.addEventListener('click', authorizeGitHub);
  var musicAuthBtn = document.getElementById('adminMusicGithubAuth');
  if (musicAuthBtn) musicAuthBtn.addEventListener('click', authorizeGitHub);

  /* ── 用户 / 评论 / 媒体 ── */
  function renderUsers(users) {
    var table = document.getElementById('adminUserTable');
    if (!users.length) {
      table.innerHTML = '<tr><td colspan="6"><div class="empty-state"><span class="es-glyph">👥</span><span class="es-title">暂无用户</span><span class="es-desc">用户注册后会显示在这里</span></div></td></tr>';
      return;
    }
    var roleNames = { user: '用户', author: '作者', admin: '管理员', superadmin: '超级管理员' };
    var statusNames = { active: '正常', suspended: '停用', deleted: '已删除' };
    var canChangeRole = adminProfile && adminProfile.role === 'superadmin';
    table.innerHTML = users.map(function (user) {
      var avatar = user.avatar_url || '';
      var name = user.display_name || user.username || '—';
      /* 弹出菜单按钮: 点击展开选项, 点选即直接保存 (无需额外保存按钮) */
      var roleControl = canChangeRole
        ? '<button type="button" class="admin-menu-btn" data-user-menu="role" data-user-id="' + escapeHtml(user.id) + '" data-user-value="' + escapeHtml(user.role) + '">' +
          escapeHtml(roleNames[user.role] || user.role) + '<i class="am-arrow">▾</i></button>'
        : '<span class="admin-role">' + escapeHtml(roleNames[user.role] || user.role) + '</span>';
      var statusControl = '<button type="button" class="admin-menu-btn" data-user-menu="status" data-user-id="' + escapeHtml(user.id) + '" data-user-value="' + escapeHtml(user.account_status) + '">' +
        escapeHtml(statusNames[user.account_status] || user.account_status) + '<i class="am-arrow">▾</i></button>';
      return '<tr>' +
        '<td>' + (avatar
          ? '<img class="admin-avatar" src="' + escapeHtml(avatar) + '" alt="" loading="lazy" title="' + escapeHtml(name) + '">'
          : '—') + '</td>' +
        '<td><strong>' + escapeHtml(name) + '</strong><br><code>' + escapeHtml(user.username || '') + '</code></td>' +
        '<td>' + escapeHtml(user.email || '—') + '</td>' +
        '<td>' + roleControl + '</td><td>' + statusControl + '</td>' +
        '<td><div class="admin-action-group">' +
          '<button type="button" class="admin-row-action" data-user-edit="' + escapeHtml(user.id) + '" title="编辑头像/昵称">编辑</button>' +
          '<button type="button" class="admin-row-action" data-user-activity="' + escapeHtml(user.id) + '" title="查看全站行为">行为</button>' +
        '</div></td>' +
        '</tr>';
    }).join('');
  }

  /* ── 编辑用户: 头像上传(压缩 256px webp) + 昵称 ── */
  function openUserEditDialog(userId) {
    var overlay = document.createElement('div');
    overlay.className = 'moment-vis-overlay';
    overlay.innerHTML =
      '<div class="moment-vis-panel">' +
        '<div class="mv-head"><span class="mono mv-title">[ 编辑用户 ]</span>' +
        '<button type="button" class="mv-close" data-ue-close aria-label="关闭">×</button></div>' +
        '<div class="ue-avatar">' +
          '<img id="ueAvatarPreview" alt="头像" hidden>' +
          '<span class="ue-avatar-empty mono" id="ueAvatarEmpty">无头像</span>' +
        '</div>' +
        '<label class="ue-upload">上传头像 (方形, 自动压缩为 256px webp)' +
          '<input type="file" id="ueAvatarFile" accept="image/*" hidden></label>' +
        '<div class="au-form">' +
          '<label>昵称<input type="text" class="au-input" id="ueName" placeholder="显示名称" autocomplete="off"></label>' +
        '</div>' +
        '<p class="auth-error" id="ueError" hidden></p>' +
        '<div class="mv-foot">' +
          '<button type="button" class="mv-cancel" data-ue-close>取消</button>' +
          '<button type="button" class="mv-save" id="ueSubmit">保存</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(overlay);
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { overlay.classList.add('show'); });
    });

    var user = (usersCache || []).filter(function (u) { return u.id === userId; })[0] || {};
    var nameInput = overlay.querySelector('#ueName');
    var preview = overlay.querySelector('#ueAvatarPreview');
    var empty = overlay.querySelector('#ueAvatarEmpty');
    if (user.display_name || user.username) nameInput.value = user.display_name || user.username || '';
    if (user.avatar_url) {
      preview.src = user.avatar_url;
      preview.hidden = false;
      empty.hidden = true;
    }
    var avatarBase64 = '';

    overlay.querySelector('#ueAvatarFile').addEventListener('change', function () {
      var file = this.files && this.files[0];
      if (!file) return;
      var img = new Image();
      var url = URL.createObjectURL(file);
      img.onload = function () {
        var canvas = document.createElement('canvas');
        var size = 256;
        canvas.width = size; canvas.height = size;
        var ctx = canvas.getContext('2d');
        var s = Math.min(img.naturalWidth, img.naturalHeight);
        ctx.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
        canvas.toBlob(function (blob) {
          URL.revokeObjectURL(url);
          if (!blob) return;
          var reader = new FileReader();
          reader.onload = function () {
            avatarBase64 = String(reader.result);
            preview.src = avatarBase64;
            preview.hidden = false;
            empty.hidden = true;
          };
          reader.readAsDataURL(blob);
        }, 'image/webp', 0.85);
      };
      img.src = url;
    });

    function close() {
      overlay.classList.remove('show');
      setTimeout(function () { overlay.remove(); }, 240);
    }
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || e.target.closest('[data-ue-close]')) { close(); return; }
      var submit = e.target.closest('#ueSubmit');
      if (!submit) return;
      submit.disabled = true;
      submit.textContent = '保存中…';
      var errEl = overlay.querySelector('#ueError');
      if (errEl) errEl.hidden = true;
      Admin.updateProfileOf({
        userId: userId,
        displayName: nameInput.value.trim(),
        avatarBase64: avatarBase64
      }).then(function (result) {
        close();
        showToast('用户已更新：' + ((result.profile && result.profile.display_name) || ''), 'success');
        loadUsers();
      }).catch(function (error) {
        if (errEl) { errEl.textContent = errorText(error); errEl.hidden = false; }
        else showError(errorText(error));
      }).finally(function () {
        submit.disabled = false;
        submit.textContent = '保存';
      });
    });
  }

  /* ── 用户全站行为时间线 ── */
  var usersCache = [];
  function openUserActivityDialog(userId) {
    var user = usersCache.filter(function (u) { return u.id === userId; })[0] || {};
    var overlay = document.createElement('div');
    overlay.className = 'moment-vis-overlay';
    overlay.innerHTML =
      '<div class="moment-vis-panel ua-panel">' +
        '<div class="mv-head"><span class="mono mv-title">[ 行为记录 ] ' + escapeHtml(user.display_name || user.username || '') + '</span>' +
        '<button type="button" class="mv-close" data-ua-close aria-label="关闭">×</button></div>' +
        '<div class="ua-list" id="uaList"><div class="ua-loading mono">加载中…</div></div>' +
        '<div class="mv-foot"><button type="button" class="mv-cancel" data-ua-close>关闭</button></div>' +
      '</div>';
    document.body.appendChild(overlay);
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { overlay.classList.add('show'); });
    });
    var listEl = overlay.querySelector('#uaList');
    function close() {
      overlay.classList.remove('show');
      setTimeout(function () { overlay.remove(); }, 240);
    }
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || e.target.closest('[data-ua-close]')) close();
    });
    Admin.getUserActivity(userId).then(function (rows) {
      if (!rows || !rows.length) {
        listEl.innerHTML = '<div class="ua-empty mono">该用户暂无行为记录</div>';
        return;
      }
      var kindMeta = {
        moment: { icon: '◇', cls: 'is-moment' },
        moment_like: { icon: '♥', cls: 'is-like' },
        comment: { icon: '▸', cls: 'is-comment' },
        post_comment: { icon: '✎', cls: 'is-comment' },
        audit: { icon: '●', cls: 'is-audit' }
      };
      listEl.innerHTML = rows.map(function (row) {
        var meta = kindMeta[row.kind] || { icon: '·', cls: '' };
        return '<div class="ua-item ' + meta.cls + '">' +
          '<span class="ua-ico">' + meta.icon + '</span>' +
          '<div class="ua-body">' +
            '<div class="ua-title">' + escapeHtml(row.title || row.kind) + '</div>' +
            (row.detail ? '<div class="ua-detail">' + escapeHtml(row.detail) + '</div>' : '') +
            '<div class="ua-time mono">' + formatDate(row.at) + '</div>' +
          '</div></div>';
      }).join('');
    }).catch(function (error) {
      listEl.innerHTML = '<div class="ua-empty mono">加载失败：' + escapeHtml(errorText(error)) + '</div>';
    });
  }

  /* 弹出小菜单: 瑞士极简浅色, 点选即保存 (角色/状态) */
  var roleMenuOptions = [
    { value: 'user', label: '用户' },
    { value: 'author', label: '作者' },
    { value: 'admin', label: '管理员' },
    { value: 'superadmin', label: '超级管理员' }
  ];
  var statusMenuOptions = [
    { value: 'active', label: '正常', hint: '可正常登录使用' },
    { value: 'suspended', label: '停用', hint: '禁止登录 (可恢复)' },
    { value: 'deleted', label: '已删除', hint: '账号标记删除' }
  ];

  function closeUserMenus(exceptBtn) {
    document.querySelectorAll('.admin-pop-menu').forEach(function (m) {
      if (m._trigger !== exceptBtn) m.remove();
    });
  }

  function openUserMenu(btn) {
    var kind = btn.dataset.userMenu;
    var userId = btn.dataset.userId;
    var current = btn.dataset.userValue;
    closeUserMenus(btn);
    var options = kind === 'role' ? roleMenuOptions : statusMenuOptions;
    var menu = document.createElement('div');
    menu.className = 'admin-pop-menu';
    menu._trigger = btn;
    var title = kind === 'role' ? '修改角色' : '修改状态';
    menu.innerHTML =
      '<div class="apm-head mono">' + title + '</div>' +
      options.map(function (opt) {
        var active = opt.value === current ? ' is-active' : '';
        return '<button type="button" class="apm-item' + active + '" data-user-menu-apply="' + kind + '" data-user-id="' + escapeHtml(userId) + '" data-user-value="' + opt.value + '">' +
          '<span class="apm-label">' + opt.label + '</span>' +
          (opt.hint ? '<span class="apm-hint">' + opt.hint + '</span>' : '') +
          (active ? '<i class="apm-check">✓</i>' : '') +
          '</button>';
      }).join('');
    document.body.appendChild(menu);
    var r = btn.getBoundingClientRect();
    menu.style.top = (r.bottom + 6 + window.scrollY) + 'px';
    menu.style.left = Math.max(8, Math.min(r.left + window.scrollX, window.innerWidth - 220)) + 'px';
    /* 入场 */
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { menu.classList.add('show'); });
    });
  }

  function applyUserMenu(kind, userId, value) {
    var label = kind === 'role'
      ? (roleMenuOptions.filter(function (o) { return o.value === value; })[0] || {}).label
      : (statusMenuOptions.filter(function (o) { return o.value === value; })[0] || {}).label;
    var action = kind === 'role'
      ? Admin.updateRole(userId, value)
      : Admin.updateAccountStatus(userId, value);
    return action.then(function () {
      showToast((kind === 'role' ? '角色已更新：' : '状态已更新：') + (label || value), 'success');
      return loadUsers();
    });
  }

  function renderComments(comments) {
    var table = document.getElementById('adminCommentTable');
    if (!comments.length) {
      table.innerHTML = '<tr><td colspan="6"><div class="empty-state"><span class="es-glyph">💬</span><span class="es-title">暂无评论</span><span class="es-desc">有读者评论后会显示在这里</span></div></td></tr>';
      return;
    }
    table.innerHTML = comments.map(function (comment) {
      var author = comment.display_name || comment.username || '读者';
      var excerpt = String(comment.content || '').slice(0, 140);
      return '<tr>' +
        '<td>' + escapeHtml(excerpt) + '</td>' +
        '<td><code>' + escapeHtml(comment.post_path) + '</code></td>' +
        '<td>' + escapeHtml(author) + '</td>' +
        '<td><span class="admin-status admin-status-' + escapeHtml(comment.moderation_status) + '">' + escapeHtml(comment.moderation_status) + '</span></td>' +
        '<td>' + formatDate(comment.created_at) + '</td>' +
        '<td><div class="admin-action-group">' +
          '<button type="button" class="admin-row-action is-primary" data-comment-action="approved" data-comment-id="' + comment.id + '">通过</button>' +
          '<button type="button" class="admin-row-action is-danger" data-comment-action="hidden" data-comment-id="' + comment.id + '">隐藏</button>' +
          '<button type="button" class="admin-row-action is-danger" data-comment-action="rejected" data-comment-id="' + comment.id + '">拒绝</button>' +
        '</div></td>' +
        '</tr>';
    }).join('');
  }

  function guessMime(name) {
    var ext = String(name).split('.').pop().toLowerCase();
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(ext)) return 'image/' + (ext === 'jpg' ? 'jpeg' : ext);
    if (ext === 'mp4') return 'video/mp4';
    if (ext === 'webm') return 'video/webm';
    if (['mp3', 'm4a', 'wav', 'ogg'].includes(ext)) return 'audio/' + ext;
    return 'application/octet-stream';
  }

  var mediaAssets = [];
  var localMediaUrls = Object.create(null);
  var mediaRenderGeneration = 0;

  async function renderLocalMedia() {
    var generation = ++mediaRenderGeneration;
    var tasks = window.PwaSync ? await window.PwaSync.status() : [];
    if (generation !== mediaRenderGeneration) return;
    var local = tasks.filter(function (task) { return task.type === 'repository.media'; }).map(function (task) {
      if (!localMediaUrls[task.id]) localMediaUrls[task.id] = URL.createObjectURL(task.payload.file);
      return { id: task.id, name: task.payload.fileName, mime_type: task.payload.fileType, size: task.payload.file.size, public_url: localMediaUrls[task.id], source: 'local', uploaded_url: task.payload.uploaded && task.payload.uploaded.public_url, sync_status: task.status === 'failed' ? '未完成，待处理' : '已存本机，后台发布中' };
    });
    Object.keys(localMediaUrls).forEach(function (id) { if (!tasks.some(function (task) { return task.id === id; })) { URL.revokeObjectURL(localMediaUrls[id]); delete localMediaUrls[id]; } });
    renderMedia(local.concat(mediaAssets.filter(function (asset) { return !local.some(function (item) { return item.uploaded_url && item.uploaded_url === (asset.public_url || asset.url); }); })));
  }

  function renderMedia(assets) {
    var grid = document.getElementById('adminMediaGrid');
    if (!assets.length) {
      grid.innerHTML = '<div class="empty-state"><span class="es-glyph">▦</span><span class="es-title">媒体库为空</span><span class="es-desc">点击「上传媒体」添加图片 / 视频 / 音频</span></div>';
      return;
    }
    grid.innerHTML = assets.map(function (asset) {
      var mime = asset.mime_type || guessMime(asset.file_name || asset.name || '');
      var url = asset.public_url || asset.url || '';
      var size = asset.size_bytes != null ? asset.size_bytes : (asset.size != null ? asset.size : 0);
      var preview;
      var embedBtn = '';
      if (/^image\//i.test(mime)) {
        preview = '<img src="' + escapeHtml(url) + '" alt="' + escapeHtml(asset.file_name || asset.name) + '" loading="lazy">';
      } else if (/^video\//i.test(mime)) {
        preview = '<video src="' + escapeHtml(url) + '" controls preload="metadata"></video>';
        embedBtn = '<button type="button" class="admin-row-action is-primary" data-copy-embed="video" data-url="' + escapeHtml(url) + '">复制视频代码</button>';
      } else if (/^audio\//i.test(mime)) {
        preview = '<div class="admin-media-audio">AUDIO</div>';
        embedBtn = '<button type="button" class="admin-row-action is-primary" data-copy-embed="audio" data-url="' + escapeHtml(url) + '">复制音频代码</button>';
      } else {
        preview = '<div class="admin-media-audio">FILE</div>';
      }
      var delBtn = asset.source === 'local' ? '<span>' + escapeHtml(asset.sync_status) + '</span>' : asset.source === 'github'
        ? '<button type="button" class="admin-row-action is-danger" data-gh-media-delete="' + escapeHtml(asset.name) + '" data-gh-sha="' + escapeHtml(asset.sha) + '" data-gh-path="' + escapeHtml(asset.gh_path) + '">删除</button>'
        : '<button type="button" class="admin-row-action is-danger" data-media-delete="' + escapeHtml(asset.id) + '">删除</button>';
      var sourceTag = asset.source === 'github' ? ' · 仓库' : '';
      return '<article class="admin-media-item"' + (asset.source === 'local' ? ' data-sync-task="' + escapeHtml(asset.id) + '"' : '') + '>' + preview +
        '<div class="admin-media-meta"><strong title="' + escapeHtml(asset.file_name || asset.name) + '">' + escapeHtml(asset.file_name || asset.name) + '</strong>' +
        '<small>' + escapeHtml(mime) + ' · ' + Math.ceil(size / 1024) + ' KB' + sourceTag + '</small>' +
        '<div class="admin-action-group">' + embedBtn +
        '<a class="admin-row-action" href="' + escapeHtml(url) + '" target="_blank" rel="noopener">打开</a>' + delBtn + '</div></div></article>';
    }).join('');
  }

  async function loadGhMedia() {
    if (!getGhToken()) return [];
    var files = window.GitHubMedia ? await window.GitHubMedia.list() : [];
    try {
      for (var dir of ['assets/images', 'static/images']) {
        var list = await ghFetch('/repos/' + GH_REPO + '/contents/' + dir);
        if (!Array.isArray(list)) continue;
        list.forEach(function (f) {
          if (f.type !== 'file') return;
          // Hugo publishes referenced videos under /images; source images may only have resized outputs.
          var url = '/images/' + encodeURIComponent(f.name);
          if (dir === 'assets/images' && !/^video\//i.test(guessMime(f.name))) url = f.download_url;
          files.push({ name: f.name, sha: f.sha, size: f.size, url: url, source: 'github', gh_path: dir + '/' + f.name });
        });
      }
    } catch (e) { /* 目录不存在或未授权时忽略 */ }
    return files;
  }

  async function loadUsers() {
    usersCache = await Admin.getAllUsers();
    renderUsers(usersCache);
  }

  /* ── 超管新增账号 (Edge Function: admin-create-user, email_confirm 免验证) ── */
  function openAddUserDialog() {
    var overlay = document.createElement('div');
    overlay.className = 'moment-vis-overlay';
    var roleOptions = ['user', 'author', 'admin', 'superadmin'].map(function (r) {
      var names = { user: '用户', author: '作者', admin: '管理员', superadmin: '超级管理员' };
      return '<option value="' + r + '">' + (names[r] || r) + '</option>';
    }).join('');
    overlay.innerHTML =
      '<div class="moment-vis-panel">' +
        '<div class="mv-head"><span class="mono mv-title">[ 新增账号 ]</span>' +
        '<button type="button" class="mv-close" data-au-close aria-label="关闭">×</button></div>' +
        '<div class="au-form">' +
          '<label>邮箱<input type="email" class="au-input" id="auEmail" placeholder="name@example.com" autocomplete="off"></label>' +
          '<label>密码<input type="password" class="au-input" id="auPassword" placeholder="至少 6 位" autocomplete="new-password"></label>' +
          '<label>显示名<input type="text" class="au-input" id="auName" placeholder="可选" autocomplete="off"></label>' +
          '<label>角色<select class="au-input" id="auRole">' + roleOptions + '</select></label>' +
        '</div>' +
        '<p class="auth-error" id="auError" hidden></p>' +
        '<div class="mv-foot">' +
          '<button type="button" class="mv-cancel" data-au-close>取消</button>' +
          '<button type="button" class="mv-save" id="auSubmit">创建</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(overlay);
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { overlay.classList.add('show'); });
    });
    var emailInput = overlay.querySelector('#auEmail');
    if (emailInput) emailInput.focus();

    function close() {
      overlay.classList.remove('show');
      setTimeout(function () { overlay.remove(); }, 240);
    }
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) { close(); return; }
      if (e.target.closest('[data-au-close]')) { close(); return; }
      var submit = e.target.closest('#auSubmit');
      if (!submit) return;
      submit.disabled = true;
      submit.textContent = '创建中…';
      var errEl = overlay.querySelector('#auError');
      if (errEl) errEl.hidden = true;
      Admin.createUser({
        email: overlay.querySelector('#auEmail').value,
        password: overlay.querySelector('#auPassword').value,
        displayName: overlay.querySelector('#auName').value,
        role: overlay.querySelector('#auRole').value
      }).then(function (result) {
        close();
        showToast('账号已创建：' + (result.email || ''), 'success');
        loadUsers();
      }).catch(function (error) {
        if (errEl) {
          errEl.textContent = errorText(error);
          errEl.hidden = false;
        } else {
          showError(errorText(error));
        }
      }).finally(function () {
        submit.disabled = false;
        submit.textContent = '创建';
      });
    });
  }

  async function loadComments() {
    var filter = document.getElementById('adminCommentFilter').value || null;
    renderComments(await Admin.getComments(filter));
  }

  async function loadMedia() {
    var results = await Promise.all([
      repositoryMode ? [] : Admin.getMedia().catch(function () { return []; }),
      loadGhMedia()
    ]);
    mediaAssets = results[0].concat(results[1]);
    await renderLocalMedia();
    return mediaAssets.length;
  }

  if (window.PwaSync) {
    ['queued', 'processing', 'failure', 'retrying', 'discarded', 'changed'].forEach(function (name) { window.PwaSync.on(name, function () { renderLocalMedia().catch(function () {}); }); });
    window.PwaSync.on('synced', function (detail) { if (detail.task && detail.task.type === 'repository.media') loadMedia().catch(function (error) { showError(error.message, 'adminMediaError'); }); });
  }

  async function loadDashboard() {
    clearError();
    renderSkeleton('adminPostTable', 4, 3);
    renderSkeleton('adminUserTable', 6, 3);
    renderSkeleton('adminCommentTable', 6, 3);
    var results = await Promise.all([
      Admin.getStats().catch(function (error) { showError(errorText(error)); return null; }),
      Admin.getAllUsers().catch(function (error) { showError(errorText(error)); return []; }),
      Admin.getComments().catch(function (error) { showError(errorText(error)); return []; }),
      Admin.getMedia().catch(function (error) { showError(errorText(error)); return []; })
    ]);
    renderStats(results[0] || { posts: '—', comments: '—', users: '—', pending: '—' });
    renderUsers(results[1]);
    renderComments(results[2]);
    renderMedia(results[3]);
    document.getElementById('adminIdentity').textContent =
      (adminProfile.display_name || adminProfile.username || '管理员') + ' · ' + adminProfile.role;
    show(content);
  }

  document.addEventListener('change', async function (event) {
    var roleUserId = event.target.dataset.userRole;
    var statusUserId = event.target.dataset.userStatus;
    if (roleUserId || statusUserId) {
      event.target.dataset.changed = 'true';
    }
    if (event.target.id === 'adminCommentFilter') {
      try { await loadComments(); } catch (error) { showError(errorText(error)); }
    }
  });

  document.addEventListener('click', async function (event) {
    /* 点击弹出菜单/触发按钮以外 → 收起 */
    if (!event.target.closest('.admin-pop-menu') && !event.target.closest('[data-user-menu]')) {
      closeUserMenus(null);
    }
    var refresh = event.target.closest('[data-admin-refresh]');
    if (refresh) {
      var btn = document.getElementById('adminRefreshBtn');
      try {
        if (btn) { btn.classList.add('is-loading'); btn.disabled = true; }
        if (refresh.dataset.adminRefresh === 'stats') {
          await Promise.all([
            loadStats().catch(function (e) { showError(e.message); }),
            refreshPosts().catch(function (e) { showError(e.message); })
          ]);
          updateGhAuthStatus();
          showToast('仪表盘状态已刷新', 'success');
        }
        if (refresh.dataset.adminRefresh === 'users') await loadUsers();
        if (refresh.dataset.adminRefresh === 'comments') await loadComments();
        if (refresh.dataset.adminRefresh === 'media') {
          var count = await loadMedia();
        }
        if (refresh.dataset.adminRefresh === 'music') {
          if (typeof loadMusicLibrary === 'function') {
            await loadMusicLibrary();
            showToast('音乐库已刷新', 'success');
          }
        }
        if (refresh.dataset.adminRefresh === 'archive') await refreshPosts();
        if (refresh.dataset.adminRefresh === 'platform') updatePlatformStatus();
      } catch (error) {
        showError(errorText(error));
      } finally {
        if (btn) { btn.classList.remove('is-loading'); btn.disabled = false; }
      }
      return;
    }

    var publishBtn = event.target.closest('[data-post-publish]');
    if (publishBtn) {
      try {
        publishBtn.disabled = true;
        await setPostPublished(publishBtn.dataset.postPublish, true);
      } catch (error) {
        showError(errorText(error));
      } finally {
        publishBtn.disabled = false;
      }
      return;
    }

    var draftBtn = event.target.closest('[data-post-draft]');
    if (draftBtn) {
      try {
        draftBtn.disabled = true;
        await setPostPublished(draftBtn.dataset.postDraft, false);
      } catch (error) {
        showError(errorText(error));
      } finally {
        draftBtn.disabled = false;
      }
      return;
    }

    var archiveBtn = event.target.closest('[data-post-archive]');
    if (archiveBtn) {
      try {
        archiveBtn.disabled = true;
        await setPostArchived(archiveBtn.dataset.postArchive, true);
      } catch (error) {
        showError(errorText(error));
      } finally {
        archiveBtn.disabled = false;
      }
      return;
    }

    var unarchiveBtn = event.target.closest('[data-post-unarchive]');
    if (unarchiveBtn) {
      try {
        unarchiveBtn.disabled = true;
        await setPostArchived(unarchiveBtn.dataset.postUnarchive, false);
      } catch (error) {
        showError(errorText(error));
      } finally {
        unarchiveBtn.disabled = false;
      }
      return;
    }

    var deleteBtn = event.target.closest('[data-post-delete]');
    if (deleteBtn) {
      var postName = deleteBtn.dataset.postDelete;
      var post = ghPostsCache.find(function (p) { return p.name === postName; });
      window.Admin.confirmDialog({
        title: '[ 删除文章 ]',
        message: '确认删除文章「' + (post ? post.title : postName) + '」？此操作会从仓库删除文件，不可恢复。',
        confirmText: '删除',
        danger: true
      }).then(async function (ok) {
        if (!ok) return;
      try {
        deleteBtn.disabled = true;
        var target = ghPostsCache.find(function (p) { return p.name === postName; });
        if (!target) throw new Error('未找到文章 ' + postName);
        await ghFetch('/repos/' + GH_REPO + '/contents/content/posts/' + postName, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: '删除: ' + (target.title || postName), sha: target.sha })
        });
        showToast('已删除：' + (target.title || postName), 'success');
        await refreshPosts();
      } catch (error) {
        showError(errorText(error));
      } finally {
        deleteBtn.disabled = false;
      }
      });
      return;
    }

    var userMenuBtn = event.target.closest('[data-user-menu]');
    if (userMenuBtn) {
      openUserMenu(userMenuBtn);
      return;
    }

    var userMenuApply = event.target.closest('[data-user-menu-apply]');
    if (userMenuApply) {
      var umKind = userMenuApply.dataset.userMenuApply;
      var umUserId = userMenuApply.dataset.userId;
      var umValue = userMenuApply.dataset.userValue;
      closeUserMenus(null);
      applyUserMenu(umKind, umUserId, umValue).catch(function (error) {
        showError(errorText(error));
        loadUsers();
      });
      return;
    }

    var userEditBtn = event.target.closest('[data-user-edit]');
    if (userEditBtn) { openUserEditDialog(userEditBtn.dataset.userEdit); return; }

    var userActivityBtn = event.target.closest('[data-user-activity]');
    if (userActivityBtn) { openUserActivityDialog(userActivityBtn.dataset.userActivity); return; }

    var moderationButton = event.target.closest('[data-comment-action]');
    if (moderationButton) {
      var commentId = moderationButton.dataset.commentId;
      var moderationStatus = moderationButton.dataset.commentAction;
      var statusLabel = commentStatusName(moderationStatus);
      var originalLabel = moderationButton.textContent;
      clearError('adminCommentError');
      moderationButton.disabled = true;
      moderationButton.textContent = '处理中…';
      try {
        await Admin.moderateComment(commentId, moderationStatus);
        showToast('评论' + statusLabel, 'success');
        try {
          await loadComments();
        } catch (refreshError) {
          showError('审核已完成，但评论列表刷新失败：' + errorText(refreshError), 'adminCommentError');
        }
      } catch (error) {
        var message = '审核失败：' + errorText(error);
        showError(message, 'adminCommentError');
        showToast(message, 'error');
      } finally {
        moderationButton.disabled = false;
        moderationButton.textContent = originalLabel;
      }
      return;
    }

    var copyEmbed = event.target.closest('[data-copy-embed]');
    if (copyEmbed) {
      var code = '{{< ' + copyEmbed.dataset.copyEmbed + ' src="' + copyEmbed.dataset.url + '" >}}';
      var done = function () {
        showToast('已复制嵌入代码，粘贴到文章正文即可', 'success');
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(done).catch(function () {
          window.prompt('复制以下代码到文章正文：', code);
        });
      } else {
        window.prompt('复制以下代码到文章正文：', code);
      }
      return;
    }

    var ghDeleteMedia = event.target.closest('[data-gh-media-delete]');
    if (ghDeleteMedia) {
      window.Admin.confirmDialog({
        title: '[ 删除仓库文件 ]',
        message: '确认从当前版本移除「' + ghDeleteMedia.dataset.ghMediaDelete + '」及关联预览（如有）？文件仍保留在 Git 历史中，Pages 旧缓存可能继续可访问。',
        confirmText: '删除',
        danger: true
      }).then(async function (ok) {
        if (!ok) return;
      try {
        ghDeleteMedia.disabled = true;
        if (ghDeleteMedia.dataset.ghPath.startsWith('static/media/') && window.GitHubMedia) {
          var parts = ghDeleteMedia.dataset.ghPath.slice('static/media/'.length).split('/');
          var bucket = parts.shift();
          var key = parts.join('/');
          var previewKey = key.slice(0, key.lastIndexOf('/') + 1) + 'preview-' + key.slice(key.lastIndexOf('/') + 1);
          var removed = await window.GitHubMedia.from(bucket).remove([key, previewKey]);
          if (removed.error) throw removed.error;
        } else {
          await ghFetch('/repos/' + GH_REPO + '/contents/' + ghDeleteMedia.dataset.ghPath, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: '删除媒体: ' + ghDeleteMedia.dataset.ghMediaDelete, sha: ghDeleteMedia.dataset.ghSha })
          });
        }
        showToast('已提交删除，等待 Pages 发布。', 'success');
        await loadMedia();
      } catch (error) {
        showError(errorText(error));
      } finally {
        ghDeleteMedia.disabled = false;
      }
      });
      return;
    }

    var deleteMedia = event.target.closest('[data-media-delete]');
    if (deleteMedia) {
      window.Admin.confirmDialog({
        title: '[ 删除媒体 ]',
        message: '确认删除这个媒体资产？存储文件与记录将一并删除。',
        confirmText: '删除',
        danger: true
      }).then(async function (ok) {
        if (!ok) return;
      try {
        deleteMedia.disabled = true;
        await Admin.deleteMedia(deleteMedia.dataset.mediaDelete);
        await loadMedia();
      } catch (error) {
        showError(errorText(error));
      }
      });
    }
  });

  async function syncFontToGitHub(file) {
    var dataUrl = await new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result)); };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    var b64 = dataUrl.split(',')[1] || '';
    var fileName = file.name;
    var fontPath = '/repos/' + GH_REPO + '/contents/assets/images/' + encodeURIComponent(fileName);
    var ghHeaders = { 'Content-Type': 'application/json' };
    try {
      await ghFetch(fontPath, {
        method: 'PUT', headers: ghHeaders,
        body: JSON.stringify({ message: '上传字体: ' + fileName, content: b64 })
      });
    } catch (error) {
      throw new Error('字体同步仓库失败（确认已授权 GitHub）：' + (error.message || error));
    }
    var list = [];
    var fs = null;
    try {
      fs = await ghFetch('/repos/' + GH_REPO + '/contents/static/fonts.json');
      list = JSON.parse(atob(String(fs.content).replace(/\s/g, '')));
    } catch (error) { /* 首次创建 */ }
    var entry = '/images/' + fileName;
    if (list.indexOf(entry) < 0) list.push(entry);
    try {
      await ghFetch('/repos/' + GH_REPO + '/contents/static/fonts.json', {
        method: 'PUT', headers: ghHeaders,
        body: JSON.stringify({
          message: '字体库更新: ' + fileName,
          content: base64Encode(JSON.stringify(list)),
          sha: fs ? fs.sha : undefined
        })
      });
    } catch (error) {
      throw new Error('字体清单更新失败：' + (error.message || error));
    }
  }

  var uploadButton = document.getElementById('adminMediaUpload');
  if (uploadButton) uploadButton.addEventListener('click', async function () {
    var input = document.getElementById('adminMediaInput');
    var file = input.files[0];
    clearError('adminMediaError');
    if (!file) {
      showError('请选择一个媒体文件。', 'adminMediaError');
      return;
    }
    try {
      uploadButton.disabled = true;
      if (window.BLOG_MEDIA_BACKEND === 'github-pages' && window.PwaSync) {
        var session = await window.GitHubMedia.session();
        if (!session) throw new Error('请先授权 GitHub 仓库发布。');
        if (file.size > 100 * 1024 * 1024) throw new Error('源文件不能超过 100 MiB，请先压缩；Pages 发布文件上限为 25 MiB。');
        await window.PwaSync.enqueue(session.user.id, 'repository.media', { file: file, fileName: file.name, fileType: file.type, lastModified: file.lastModified });
        input.value = '';
        await renderLocalMedia();
        showToast('已存到此设备，正在后台发布。', 'info');
        return;
      }
      uploadButton.textContent = '上传中…';
      var isFont = /^\.(ttf|otf|woff2?|eot)$/i.test('.' + (file.name.split('.').pop() || ''));
      if (isFont && getGhToken()) {
        await syncFontToGitHub(file);
        uploadButton.disabled = false;
        uploadButton.textContent = '上传媒体';
        showToast('字体已同步仓库，构建部署后编辑器下拉自动收录（约1分钟）', 'success');
        return;
      }
      var progressEl = document.getElementById('adminUploadProgress');
      var progressFill = document.getElementById('adminUploadProgressFill');
      var progressText = document.getElementById('adminUploadProgressText');
      if (progressEl) progressEl.hidden = false;
      await Admin.uploadMedia(file, function (event) {
        if (!progressFill || !progressText || !event) return;
        var pct = 0;
        if (event.total > 0) pct = Math.min(100, Math.round((event.loaded / event.total) * 100));
        else if (typeof event.progress === 'number') pct = Math.min(100, Math.round(event.progress * 100));
        progressFill.style.width = pct + '%';
        progressText.textContent = pct + '%';
      });
      if (progressEl) progressEl.hidden = true;
      if (progressFill) progressFill.style.width = '0%';
      input.value = '';
      await loadMedia();
    } catch (error) {
      var progressEl = document.getElementById('adminUploadProgress');
      if (progressEl) progressEl.hidden = true;
      showError(error.message, 'adminMediaError');
    } finally {
      uploadButton.disabled = false;
      uploadButton.textContent = '上传媒体';
    }
  });

  /* ═══════════════════════════════════════════════════════════════
     音乐管理系统
     ═══════════════════════════════════════════════════════════════ */

  // 加载音乐库
  async function loadMusicLibrary() {
    try {
      var library = document.getElementById('adminMusicLibrary');
      if (!library) return;

      var { data: musicData, error } = await window.blogSupabase
        .from('music_library')
        .select('*')
        .eq('user_id', adminProfile.id)
        .order('created_at', { ascending: false });
      if (error) throw error;
      musicData = musicData || [];

      if (musicData.length === 0) {
        library.innerHTML = '<div class="card-modern" style="text-align:center;padding:3rem;">' +
          '<svg class="icon-xl" style="margin:0 auto 1rem;opacity:0.3;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">' +
          '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>' +
          '<p style="color:var(--admin-text-secondary);font-size:1rem;">还没有上传音乐</p>' +
          '<p style="color:var(--admin-text-secondary);font-size:0.875rem;margin-top:0.5rem;">点击上方"上传音频"按钮添加你的音乐</p></div>';
        updateMusicStats(0, 0, 0);
        return;
      }

      var totalSize = 0;
      var totalDuration = 0;

      library.innerHTML = musicData.map(function(track) {
        totalSize += track.file_size || 0;
        totalDuration += track.duration || 0;

        var coverImg = track.cover_url
          ? '<img src="' + escapeHtml(track.cover_url) + '" alt="封面" loading="lazy">'
          : '<div style="background:var(--admin-surface-hover);width:100%;height:100%;display:flex;align-items:center;justify-content:center;">' +
            '<svg class="icon-md" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' +
            '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></div>';

        return '<div class="music-track-modern">' +
          '<div class="music-track-cover">' + coverImg + '</div>' +
          '<div class="music-track-info">' +
            '<div class="music-track-title">' + escapeHtml(track.title || track.file_name) + '</div>' +
            '<div class="music-track-meta">' +
              escapeHtml(track.artist || '未知艺术家') +
              (track.album ? ' · ' + escapeHtml(track.album) : '') +
            '</div>' +
            '<div class="music-track-meta" style="font-size:0.75rem;opacity:0.6;">' +
              formatDuration(track.duration) + ' · ' + formatFileSize(track.file_size) + ' · ' +
              (track.source === 'upload' ? '自传' : '第三方') +
            '</div>' +
          '</div>' +
          '<div class="music-track-actions">' +
            '<button type="button" class="btn-modern-icon" data-music-url="' + escapeHtml(track.audio_url) +
              '" data-music-title="' + escapeHtml(track.title || track.file_name) + '" data-music-artist="' + escapeHtml(track.artist) + '" title="播放">' +
              '<svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' +
              '<circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8"/></svg>' +
            '</button>' +
            '<button type="button" class="btn-modern-icon" onclick="editMusicTrack(\'' + track.id + '\')" title="编辑">' +
              '<svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' +
              '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>' +
              '<path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>' +
            '</button>' +
            '<button type="button" class="btn-modern-icon" onclick="deleteMusicTrack(\'' + track.id + '\', \'' + escapeHtml(track.storage_path) + '\')" title="删除">' +
              '<svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' +
              '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>' +
            '</button>' +
          '</div>' +
        '</div>';
      }).join('');

      updateMusicStats(musicData.length, totalSize, totalDuration);
    } catch (error) {
      showError(errorText(error), 'adminMusicError');
    }
  }

  function updateMusicStats(count, size, duration) {
    var countEl = document.getElementById('adminMusicTotalCount');
    var sizeEl = document.getElementById('adminMusicTotalSize');
    var durationEl = document.getElementById('adminMusicTotalDuration');

    if (countEl) countEl.textContent = count;
    if (sizeEl) sizeEl.textContent = formatFileSize(size);
    if (durationEl) durationEl.textContent = formatDuration(duration);
  }

  function formatFileSize(bytes) {
    if (!bytes || bytes === 0) return '0 MB';
    var mb = bytes / (1024 * 1024);
    if (mb < 1) return (bytes / 1024).toFixed(1) + ' KB';
    return mb.toFixed(1) + ' MB';
  }

  function formatDuration(seconds) {
    if (!seconds || seconds === 0) return '0:00';
    var mins = Math.floor(seconds / 60);
    var secs = Math.floor(seconds % 60);
    return mins + ':' + (secs < 10 ? '0' : '') + secs;
  }

  var musicFileTypes = { mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', flac: 'audio/flac', wav: 'audio/wav' };

  async function confirmMusicPublished(url, statusEl, onPublished) {
    for (var attempt = 0; attempt < 12; attempt++) {
      try {
        await window.GitHubMedia.published(url);
        onPublished();
        return;
      } catch (_) {
        if (attempt < 11) await new Promise(function (resolve) { setTimeout(resolve, 10000); });
      }
    }
    statusEl.textContent = '曲目已保存，Pages 尚未发布。部署完成后即可播放，无需重新上传。';
  }

  async function uploadMusicFile(file) {
    var queue = document.getElementById('adminMusicUploadQueue');
    if (!queue) return;

    var itemId = 'upload-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
    var queueItem = document.createElement('div');
    queueItem.className = 'upload-item-modern';
    queueItem.id = itemId;
    queueItem.innerHTML =
      '<div class="upload-item-header">' +
        '<svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' +
        '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>' +
        '<div class="upload-item-info">' +
          '<div class="upload-item-filename">' + escapeHtml(file.name) + '</div>' +
          '<div class="upload-item-status">正在提取元信息...</div>' +
        '</div>' +
      '</div>' +
      '<div class="upload-item-progress">' +
        '<div class="upload-progress-bar"><div class="upload-progress-fill" style="width:0%"></div></div>' +
        '<div class="upload-progress-text">0%</div>' +
      '</div>';

    queue.appendChild(queueItem);

    try {
      var storage = window.BlogStorage.from('user-audio');
      var pages = storage.provider === 'github-pages';
      var ext = (file.name.match(/\.([^.]+)$/) || [])[1];
      ext = ext && ext.toLowerCase();
      if (!Object.hasOwn(musicFileTypes, ext)) throw new Error('请选用 MP3、M4A、OGG、FLAC 或 WAV 文件。');
      if (!file.size) throw new Error('文件为空，请重新选择。');
      var maxMiB = pages ? 25 : 50;
      if (file.size > maxMiB * 1024 * 1024) {
        throw new Error('单个音频最大 ' + maxMiB + ' MiB，请压缩或转为较小的 MP3 / M4A。');
      }
      if (!/^audio\//i.test(file.type)) file = new File([file], file.name, { type: musicFileTypes[ext], lastModified: file.lastModified });

      var metadata = { title: file.name.replace(/\.[^.]+$/, ''), artist: '未知艺术家' };

      if (window.AudioMetadata && typeof window.AudioMetadata.extract === 'function') {
        try {
          metadata = await window.AudioMetadata.extract(file);
        } catch (e) {
          console.warn('元信息提取失败，使用默认值', e);
        }
      }

      var statusEl = queueItem.querySelector('.upload-item-status');
      var progressFill = queueItem.querySelector('.upload-progress-fill');
      var progressText = queueItem.querySelector('.upload-progress-text');

      if (statusEl) statusEl.textContent = '上传中...';

      var safeName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_');
      var storagePath = adminProfile.id + '/' + crypto.randomUUID() + '-' + safeName;
      var { data: urlData } = storage.getPublicUrl(storagePath);
      var { error: uploadError } = await storage.upload(storagePath, file, {
          cacheControl: '3600',
          upsert: false,
          onUploadProgress: function(progress) {
            if (!progress.total) return;
            var percent = Math.min(100, Math.round((progress.loaded / progress.total) * 100));
            if (progressFill) progressFill.style.width = percent + '%';
            if (progressText) progressText.textContent = percent + '%';
          }
        });

      if (uploadError) {
        if (pages && [401, 403].includes(uploadError.status)) {
          throw new Error('GitHub 发布失败：' + errorText(uploadError) + '。请检查仓库写权限或点击「GitHub 授权」重试。');
        }
        throw uploadError;
      }
      statusEl.textContent = '正在保存曲目信息…';
      var { error: dbError } = await window.blogSupabase
        .from('music_library')
        .insert({
          user_id: adminProfile.id,
          file_name: file.name,
          title: metadata.title || file.name.replace(/\.[^.]+$/, ''),
          artist: metadata.artist || '未知艺术家',
          album: metadata.album || null,
          duration: Number.isFinite(metadata.duration) ? Math.max(0, Math.round(metadata.duration)) : 0,
          file_size: file.size,
          storage_path: storagePath,
          audio_url: urlData.publicUrl,
          cover_url: metadata.coverDataUrl || null,
          source: 'upload'
        });

      if (dbError) {
        // A lost response does not prove the insert failed. Only undo a definite SQL rejection.
        var removed = /^(22|23|42)/.test(dbError.code || '') ? await storage.remove([storagePath]) : null;
        throw new Error('曲目入库失败：' + errorText(dbError) + (removed && !removed.error ? '' : '。音频可能已发布，请先刷新音乐库再重试。'));
      }

      if (progressFill) progressFill.style.width = '100%';
      if (progressText) progressText.textContent = '100%';
      function finish() {
        statusEl.textContent = '上传成功';
        queueItem.classList.add('upload-success');
        showToast('上传成功: ' + file.name, 'success');
        setTimeout(function () { queueItem.remove(); }, 3000);
      }
      if (pages) {
        statusEl.textContent = '曲目已保存，正在等待 Pages 部署…';
        confirmMusicPublished(urlData.publicUrl, statusEl, finish);
      } else finish();

    } catch (error) {
      var message = errorText(error);
      queueItem.querySelector('.upload-item-status').textContent = '上传失败: ' + message;
      queueItem.classList.add('upload-error');
      showToast(message, 'error');
    }
  }

  var musicLibrary = document.getElementById('adminMusicLibrary');
  if (musicLibrary) musicLibrary.addEventListener('click', function (event) {
    var button = event.target.closest('[data-music-url]');
    if (!button) return;
    var url;
    try { url = new URL(button.dataset.musicUrl, location.origin); } catch (_) { return; }
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.origin === location.origin)) return;
    if (window.FloatPlayer && typeof window.FloatPlayer.playUrl === 'function') {
      window.FloatPlayer.playUrl(button.dataset.musicTitle, button.dataset.musicArtist, url.href);
    } else {
      var audio = document.getElementById('adminMusicPreview');
      if (!audio) return;
      if (audio.src !== url.href) audio.src = url.href;
      audio.setAttribute('aria-label', '预听：' + button.dataset.musicTitle);
      audio.hidden = false;
      clearError('adminMusicError');
      audio.play().catch(function () {
        showError('音频暂时无法播放。如果是刚上传的曲目，请等待 Pages 部署完成后重试。', 'adminMusicError');
      });
    }
  });

  // 编辑音轨
  window.editMusicTrack = async function(trackId) {
    var newTitle = prompt('修改标题:');
    if (!newTitle || !newTitle.trim()) return;

    try {
      var { error } = await window.blogSupabase
        .from('music_library')
        .update({ title: newTitle.trim() })
        .eq('id', trackId)
        .eq('user_id', adminProfile.id);

      if (error) throw error;

      showToast('修改成功', 'success');
      await loadMusicLibrary();
    } catch (error) {
      showToast('修改失败: ' + errorText(error), 'error');
    }
  };

  // 删除音轨
  window.deleteMusicTrack = async function(trackId, storagePath) {
    if (!confirm('确定要删除这首音乐吗？此操作不可恢复。')) return;

    try {
      // 删除存储文件
      var { error: storageError } = await window.BlogStorage
        .from('user-audio')
        .remove([storagePath]);

      if (storageError) throw storageError;

      // 删除数据库记录
      var { error: dbError } = await window.blogSupabase
        .from('music_library')
        .delete()
        .eq('id', trackId)
        .eq('user_id', adminProfile.id);

      if (dbError) throw dbError;

      showToast('删除成功', 'success');
      await loadMusicLibrary();
    } catch (error) {
      showToast('删除失败: ' + errorText(error), 'error');
    }
  };

  /* ═══════════════════════════════════════════════════════════════
     认证初始化
     ═══════════════════════════════════════════════════════════════ */

  function whenAuthReady(cb) {
    if (window.Auth) { cb(); return; }
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      if (window.Auth || tries > 30) { clearInterval(timer); cb(); }
    }, 100);
  }

  whenAuthReady(function () {
    (window.Auth ? window.Auth.user() : Promise.resolve(null)).then(async function (user) {
      if (!user) {
        show(unauthorized);
        try { await openRepositoryMedia(); } catch (e) { showError(e.message, 'repositoryAuthError'); }
        return;
      }
      try {
        adminProfile = await Admin.profile();
        if (!adminProfile || adminProfile.role !== 'superadmin' || adminProfile.account_status !== 'active') {
          show(unauthorized);
          try { await openRepositoryMedia(); } catch (e) { showError(e.message, 'repositoryAuthError'); }
          return;
        }
        var meta = user.user_metadata || {};
        var ghName = meta.user_name || meta.preferred_username || '';
        var name = ghName || adminProfile.github_username || adminProfile.display_name || user.email;
        var avatar = adminProfile.avatar_url || adminProfile.github_avatar_url || meta.avatar_url || '';
        var nameEl = document.getElementById('adminUserName');
        var emailEl = document.getElementById('adminUserEmail');
        var avatarEl = document.getElementById('adminUserAvatar');
        var roleEl = document.getElementById('adminRole');
        var roleSmEl = document.getElementById('adminRoleSm');
        var roleName = String(adminProfile.role || 'user').toUpperCase();
        if (nameEl) nameEl.textContent = name;
        if (emailEl) emailEl.textContent = user.email;
        window.BlogAvatar.set([avatarEl], user.id, avatar);
        if (roleEl) roleEl.textContent = roleName;
        if (roleSmEl) roleSmEl.textContent = roleName;
        /* 超管可新增账号 (后台本身仅 superadmin 可进, 按钮兜底显示) */
        var addUserBtn = document.getElementById('adminAddUserBtn');
        if (addUserBtn) {
          addUserBtn.hidden = false;
          addUserBtn.addEventListener('click', openAddUserDialog);
        }
        var logoutBtn = document.getElementById('adminLogoutBtn');
        var drawerLogout = document.getElementById('adminDrawerLogout');
        var doLogout = function () {
          Auth.signOut().then(function () { window.location.reload(); });
        };
        if (logoutBtn) logoutBtn.addEventListener('click', doLogout);
        if (drawerLogout) drawerLogout.addEventListener('click', doLogout);

        /* 音乐上传按钮绑定 */
        var musicUploadBtn = document.getElementById('adminMusicUploadBtn');
        var musicInput = document.getElementById('adminMusicInput');
        if (musicUploadBtn && musicInput) {
          musicUploadBtn.addEventListener('click', function () {
            clearError('adminMusicError');
            if (musicAuthBtn && !getGhToken()) {
              showError('请先点击「GitHub 授权」，使用有博客仓库写权限的账号。', 'adminMusicError');
              musicAuthBtn.focus();
              return;
            }
            musicInput.click();
          });
          musicInput.addEventListener('change', async function () {
            var files = Array.from(musicInput.files);
            if (!files.length) return;
            musicUploadBtn.disabled = true;
            try {
              for (var i = 0; i < files.length; i++) await uploadMusicFile(files[i]);
              await loadMusicLibrary();
            } finally {
              musicInput.value = '';
              musicUploadBtn.disabled = false;
            }
          });
        }

        await loadDashboard();
        loadNavBehaviorConfig();
        updateGhAuthStatus();
      } catch (error) {
        show(unauthorized);
        showError(errorText(error), 'repositoryAuthError');
        try { await openRepositoryMedia(); } catch (e) { showError(e.message, 'repositoryAuthError'); }
      }
    }).catch(async function () {
      show(unauthorized);
      try { await openRepositoryMedia(); } catch (e) { showError(e.message, 'repositoryAuthError'); }
    });
  });
})();
