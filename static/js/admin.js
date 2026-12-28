(function () {
  'use strict';

  var metadataModuleUrl = new URL('./audio-metadata.js', document.currentScript.src);
  var uploadModuleUrl = new URL('./music-upload.js', document.currentScript.src);
  uploadModuleUrl.search = new URL(document.currentScript.src).search;
  metadataModuleUrl.search = new URL(document.currentScript.src).search;

  var loading = document.getElementById('adminLoading');
  var unauthorized = document.getElementById('adminUnauthorized');
  var content = document.getElementById('adminContent');
  var adminProfile = null;
  var repositoryMode = false;
  const loadingText = document.getElementById('adminLoadingText');
  const retryLoad = document.getElementById('adminLoadRetry');
  retryLoad.onclick = () => location.reload();
  const slowLoad = setTimeout(() => {
    loadingText.textContent = '验证时间较长，可以继续等待或重新加载。';
    retryLoad.hidden = false;
  }, 8000);

  function show(element) {
    clearTimeout(slowLoad);
    document.getElementById('adminMobileBar').hidden = element !== content;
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
    if (target.id === 'adminError' && !content.hidden) target.scrollIntoView({block:'nearest'});
  }

  function errorText(error) {
    if (!error) return '操作失败，请稍后重试。';
    var text = error.message || String(error);
    if (error.details) text += ' — ' + error.details;
    return text;
  }

  function showToast(message, type) {
    if (window.matchMedia('(max-width:820px)').matches && window.showMobileToast && window.showMobileToast(message)) return;
    var wrap = document.getElementById('toastWrap');
    if (!wrap) return;
    var toast = document.createElement('div');
    toast.className = 'bencho-toast';
    var tones = { success: ['成功', 'check'], error: ['错误', 'x'], warning: ['提醒', 'warning'] };
    var tone = Object.hasOwn(tones, type) ? tones[type] : ['通知', 'info'];
    if (window.adminIcon) {
      const symbol = window.adminIcon(tone[1]);
      symbol.classList.add('bencho-toast-symbol');
      symbol.removeAttribute('aria-hidden');
      symbol.setAttribute('role', 'img');
      symbol.setAttribute('aria-label', tone[0]);
      toast.appendChild(symbol);
    }
    const label = document.createElement('span');
    label.textContent = message;
    toast.appendChild(label);
    wrap.appendChild(toast);
    window.requestAnimationFrame(function () { toast.classList.add('is-show'); });
    window.setTimeout(function () {
      toast.classList.remove('is-show');
      window.setTimeout(function () { toast.remove(); }, 250);
    }, 2600);
  }

  function clearError(targetId) {
    var target = document.getElementById(targetId || 'adminError');
    if (target) {
      target.hidden = true;
      target.textContent = '';
    }
  }
  var perceptionEditor;
  function openPerceptionEditor() {
    if (repositoryMode || !adminProfile || adminProfile.role !== 'superadmin' || adminProfile.account_status !== 'active') return;
    var panel = document.querySelector('[data-admin-panel="perception"]');
    if (!perceptionEditor) {
      perceptionEditor = import(panel.dataset.editor).then(function (module) {
        return module.mount(panel, {
          path: '/repos/' + GH_REPO + '/contents/data/perception.json',
          ghFetch, getGhToken, base64Decode, base64Encode, playerProxyGet, updateGhAuthStatus, showToast
        });
      }).catch(function (error) {
        perceptionEditor = null;
        showError('专辑编辑器加载失败，请重试。' + errorText(error), 'perceptionError');
      });
    }
  }

  var perceptionFilmsEditor;
  function openPerceptionFilmsEditor(retry = false) {
    if (repositoryMode || !adminProfile || adminProfile.role !== 'superadmin' || adminProfile.account_status !== 'active') return;
    var panel = document.querySelector('[data-admin-panel="perception-films"]');
    if (!perceptionFilmsEditor) {
      const recovery = panel.querySelector('[data-film-recovery]');
      const status = document.getElementById('filmAdminStatus');
      const toolbar = panel.querySelector('.fm-top');
      const editor = new URL(panel.dataset.editor, location.href);
      if (retry) editor.searchParams.set('retry', Date.now());
      recovery.hidden = true;
      clearError('filmAdminError');
      status.textContent = '正在加载影视编辑器…';
      toolbar.inert = true;
      perceptionFilmsEditor = import(editor.pathname + editor.search).then(function (module) {
        toolbar.inert = false;
        return module.mount(panel, {
          path: '/repos/' + GH_REPO + '/contents/data/perception-films.json',
          ghFetch, getGhToken, base64Decode, base64Encode, updateGhAuthStatus, showToast
        });
      }).catch(function (error) {
        console.error('影视编辑器加载失败', error);
        perceptionFilmsEditor = null;
        status.textContent = '影视编辑器未载入';
        showError('请检查连接后重试。如果页面版本已更新，请打开最新版本。', 'filmAdminError');
        const latest = new URL(location.pathname, location.origin);
        latest.searchParams.set('refresh', Date.now());
        latest.hash = 'perception-films';
        recovery.querySelector('[data-film-latest]').href = latest.href;
        recovery.querySelector('[data-film-retry]').onclick = () => openPerceptionFilmsEditor(true);
        recovery.hidden = false;
      });
    }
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
    var token = getGhToken();
    options.headers = Object.assign({ Accept: 'application/vnd.github+json' },
      token ? { Authorization: 'Bearer ' + token } : {}, options.headers || {});
    return fetch('https://api.github.com' + path, options).then(function (res) {
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) displayGitHub('待验证')
        return res.json().catch(()=>({})).then(function (data) {
          var error = new Error(data.message || ('GitHub API ' + res.status));
          error.status = res.status;
          throw error;
        });
      }
      return res.json();
    });
  }

  const el = name=>document.getElementById(name)
  const drawer=el('adminDrawer')
  const toggle=el('adminDrawerToggle')
  const main=el('adminMain')
  const smallScreen=matchMedia('(max-width:820px)')
  toggle.onclick=()=>{drawer.showModal();toggle.setAttribute('aria-expanded','true')}
  drawer.onclose=()=>toggle.setAttribute('aria-expanded',String(drawer.open))
  drawer.onclick=e=>{if(e.target===drawer || e.target.closest('a,#adminDrawerClose')) drawer.close()}
  smallScreen.addEventListener('change',()=>drawer.close())
  function retireDialog(modal) {
    Promise.allSettled(modal.getAnimations().map(a=>a.finished)).then(()=>{if(!modal.open)modal.remove()})
  }
  let confirmId = 0
  function confirmChange({title,message,confirmText='确认',cancelText='取消',danger=false}) {
    return new Promise(resolve=>{
      const modal=document.createElement('dialog')
      modal.className='work-confirm'
      modal.toggleAttribute('data-danger',danger)
      modal.setAttribute('role','alertdialog')
      modal.setAttribute('aria-describedby','changeDetails' + ++confirmId)
      modal.setAttribute('aria-label',title)
      modal.innerHTML='<form method="dialog"><h2></h2><p></p><div class="an-actions"><button class="btn" value="cancel" autofocus></button><button class="btn btn-primary" value="ok"></button></div></form>'
      modal.querySelector('h2').textContent=title
      modal.querySelector('p').id=modal.getAttribute('aria-describedby')
      modal.querySelector('p').textContent=message
      modal.querySelector('[value=cancel]').textContent=cancelText
      modal.querySelector('[value=ok]').textContent=confirmText
      modal.onclose=()=>{retireDialog(modal);resolve(modal.returnValue==='ok')}
      document.body.appendChild(modal)
      modal.showModal()
    })
  }

  // Only user-initiated exits need a discard decision. A successful save closes directly.
  function guardEditor(dialog, busy, changed = () => false) {
    function edited(field) {
      if (field.type === 'checkbox') return field.checked !== field.defaultChecked
      if (field.tagName === 'SELECT') {
        const original = [...field.options].findIndex(option => option.defaultSelected)
        return field.selectedIndex !== Math.max(0, original)
      }
      return field.value !== field.defaultValue
    }
    async function dismiss() {
      if (busy() || !dialog.open) return
      if (changed() || [...dialog.querySelectorAll('input,textarea,select')].some(edited)) {
        if (!await confirmChange({
          title:'放弃未保存的修改？', message:'关闭后，本次输入的内容将丢失。',
          confirmText:'放弃修改', cancelText:'继续编辑', danger:true
        })) return
      }
      dialog.close()
    }
    dialog.oncancel = event => {
      event.preventDefault()
      dismiss()
    }
    return dismiss
  }

  async function loadStats() {
    const stats=await Admin.getStats()
    el('adminUserCount').textContent=stats.totalUsers
    el('adminCommentCount').textContent=stats.totalComments
    el('adminPendingCommentCount').textContent=stats.pendingComments
    el('adminPendingCommentCount').dataset.open=stats.pendingComments>0
    studio.reportCount(stats.openReports)
    document.querySelectorAll('[data-pending]').forEach(b=>{
      b.hidden=!stats.pendingComments
      b.textContent=stats.pendingComments
    })
  }
  const filePath=path=>'/repos/'+GH_REPO+'/contents/'+path.split('/').map(encodeURIComponent).join('/')
  async function readFile(path) {
    const file=await ghFetch(filePath(path)+'?ref=main',{cache:'no-store'})
    if(!file.sha || !file.content || file.encoding!=='base64') throw Error('文件不完整，操作已停止。')
    const bytes=Uint8Array.from(atob(file.content),c=>c.charCodeAt(0))
    return {sha:file.sha,text:new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)}
  }
  const commitKey=()=> 'admin.commit.'+adminProfile.id
  let lastCommit
  function rememberCommit(sha) {
    lastCommit=sha
    try {
      if(sha) localStorage.setItem(commitKey(),sha)
      else localStorage.removeItem(commitKey())
    } catch {}
    el('delivery').dataset.phase=sha?'submitted':'idle'
    el('publishState').textContent=sha?'已提交 · 待核对':'已提交 · 版本未知'
    el('checkBuild').hidden=!sha
  }
  el('checkBuild').onclick=async function(){
    const commit=lastCommit
    this.disabled=true
    try {
      const response=await fetch(new URL('admin-cms/',this.dataset.site),{cache:'no-store',credentials:'omit'})
      if(!response.ok) throw Error('无法读取上线版本。')
      const version=(await response.text()).match(/BLOG_BUILD_VERSION\s*=\s*['"]([a-f0-9]{40})['"]/i)?.[1]
      if(commit===lastCommit) {
        el('publishState').textContent=version===commit?'已上线':'尚未确认上线'
        el('delivery').dataset.phase=version===commit?'live':'submitted'
      }
    } catch(e) {showError('暂时无法确认上线版本。')}
    finally {this.disabled=false}
  }
  async function writeFile(path,text,sha,message) {
    if(!sha || !getGhToken() || !adminProfile || repositoryMode) throw Error('请重新检查账号与文件版本。')
    const user=await Auth.user()
    if(!user || user.id!==adminProfile.id || !(await Admin.isAdmin())) throw Error('管理员身份已变化，请重新登录。')
    const result=await ghFetch(filePath(path),{method:text===null?'DELETE':'PUT',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({message,sha,branch:'main',content:text===null?undefined:base64Encode(text)})})
    rememberCommit(result.commit?.sha)
    return result.content?.sha
  }

  function updateGhAuthStatus() {
    if (!getGhToken()) {displayGitHub('未连接'); return Promise.resolve(null)}
    displayGitHub('验证中')
    return GitHubMedia.session().then(session=>{
      displayGitHub(session ? '已连接' : '未连接')
      return session
    }).catch(()=>{displayGitHub('待验证');return null})
  }
  function displayGitHub(state) {
    el('dashboardGhStatus').textContent=state==='未连接'?'连接 GitHub':'GitHub · '+state
    el('dashboardGhStatus').dataset.connected=String(state==='已连接')
    el('ghAuthStatus').textContent=state
    el('ghAuthBtn').hidden=state==='已连接'
    el('ghAuthBtn2').textContent=state==='已连接'?'重新授权':'立即授权'
  }
  let posts,community,settings,desk,studio
  let currentSection=''
  const dashboardSources = { '统计': loadStats, '文章': ()=>posts.refresh(), '仓库活动': ()=>desk.refresh() }
  let pendingSources = [], syncGeneration=0
  el('retrySources').onclick=()=>refreshDashboard(pendingSources)
  async function refreshDashboard(sources=Object.keys(dashboardSources)) {
    clearError()
    const ticket=++syncGeneration
    const buttons=document.querySelectorAll('[data-admin-refresh=stats]')
    if(!sources.length) return
    buttons.forEach(button=>button.disabled=true)
    el('retrySources').hidden=true
    el('dashboardSyncHint').textContent='正在同步…'
    const results=await Promise.allSettled(sources.map(name=>dashboardSources[name]()))
    if(ticket!==syncGeneration)return
    pendingSources=sources.filter((name,i)=>results[i].status==='rejected')
    const problems=results.flatMap((r,i)=>r.status==='rejected'?[sources[i]+' · '+errorText(r.reason)]:[])
    if(problems.length && currentSection==='dashboard') {
      showError(problems.join('；'))
      el('retrySources').textContent='重试'+pendingSources.join('和')
      el('retrySources').hidden=false
    }
    el('dashboardSyncHint').textContent=problems.length?'部分数据未更新':
      (getGhToken()?'同步于 ':'统计更新于 ')+new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})
    buttons.forEach(button=>button.disabled=false)
  }
  function route() {
    let [section,value,target]=location.hash.slice(1).split('/')
    if(section==='archive'){section='posts';value='archive'}
    const panels=[...content.querySelectorAll('[data-admin-panel]')]
    if(!panels.some(p=>p.dataset.adminPanel===section)) section='dashboard'
    const changed=currentSection!==section
    currentSection=section
    if(changed) clearError()
    for(const panel of panels) panel.hidden=panel.dataset.adminPanel!==section
    for(const link of document.querySelectorAll('[data-admin-section]')) {
      if(link.dataset.adminSection===section) {
        link.setAttribute('aria-current','page')
        document.title=link.getAttribute('aria-label')+' · 管理后台'
      } else link.removeAttribute('aria-current')
    }
    desk.activate(section,changed)
    if(changed) {
      main.scrollTop=0
      if(smallScreen.matches) window.scrollTo(0,0)
    }
    if(section==='posts') posts.open(value)
    studio.open(section,value,target)
    if(section==='comments'&&!['replies','reports'].includes(value)) community.open(value)
    if(section==='users') community.users()
    if(section==='media') loadMedia().catch(e=>showError(e.message,'adminMediaError'))
    if(section==='music') loadMusicLibrary()
    if(section==='perception') openPerceptionEditor()
    if(section==='perception-films') openPerceptionFilmsEditor()
    if(['player','settings','scenes'].includes(section)) settings(section)
    if(section==='dashboard') {desk.news.check();refreshDashboard()}
  }
  function startWorkspace() {
    studio=mountAdminStudio({profile:adminProfile,repo:GH_REPO,ghFetch,readFile,writeFile,getGhToken,confirmChange,guardEditor,stats:loadStats,escapeHtml,formatDate,notify:showToast,articles:()=>ghPostsCache})
    desk=createAdminDesk({profileId:adminProfile.id,notify:showToast,ghFetch,getGhToken,repo:GH_REPO,getPosts:()=>ghPostsCache,getContent:studio.search})
    try {
      const saved=localStorage.getItem(commitKey())
      if(/^[0-9a-f]{40}$/i.test(saved)) rememberCommit(saved)
    } catch {}
    const fromWriter=document.referrer.startsWith(new URL(el('cmsNewPost').href.split('#')[0]).href)
    try {
      const key='admin.writerReturn.'+adminProfile.id
      const back=JSON.parse(sessionStorage.getItem(key))
      sessionStorage.removeItem(key)
      if(fromWriter && !location.hash && back && /^#posts(\/(draft|archive|published))?$/.test(back.hash))
        history.replaceState(back,'',back.hash)
      main.addEventListener('click',event=>{
        const link=event.target.closest('a')
        if(currentSection!=='posts' || !link || !link.href.startsWith(el('cmsNewPost').href.split('#')[0])) return
        const back={...history.state,hash:location.hash,top:smallScreen.matches?window.scrollY:main.scrollTop}
        history.replaceState(back,'')
        try {sessionStorage.setItem(key,JSON.stringify(back))} catch {}
      })
    } catch {}
    posts=mountAdminPosts({getGhToken,checkConnection:updateGhAuthStatus,ghFetch,repo:GH_REPO,readFile,writeFile,
      removeFile:(path,sha,message)=>writeFile(path,null,sha,message),escapeHtml,
      confirmChange,clearError,notify:showToast,fail:showError,onLoaded(items){ghPostsCache=items;renderCardPreview();if(el('fontPreviewList').closest('details').open)renderFontPreview()}})
    el('fontPreviewList').closest('details').ontoggle=event=>{if(event.target.open)renderFontPreview()}
    settings=mountAdminSettings({getGhToken,readFile,writeFile,preview:syncCardPreviewSelect,confirmChange})
    community=mountAdminCommunity({renderUsers,updateStats:loadStats,escapeHtml,formatDate,notify:showToast,fail:showError})
    el('dashboardGhStatus').onclick=authorizeGitHub
    show(content)
    if(location.hash && !/^#(dashboard|posts|archive)(\/|$)/.test(location.hash)) updateGhAuthStatus()
    document.querySelector('.record-jump').onclick=event=>{
      const target=el(event.target.closest('button')?.dataset.recordJump)
      if(!target) return
      target.focus({preventScroll:true})
      target.scrollIntoView({block:'start'})
    }
    renderCardPreview()
    window.addEventListener('hashchange',route)
    route()
  }
  function loadUsers() {return community.users()}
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
      if (/^\/images\/[^/?#]+\.(ttf|woff2?|otf)$/i.test(p.entryTitleFont)) { customFont=p.entryTitleFont; break; }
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
      return '<div class="fp-item"><span class="fp-name">' + f.label + escapeHtml(note) + '</span>' +
        '<span class="fp-sample" style="font-family:' + font + ';' + weight + '">构建现代化博客｜Hello World</span></div>';
    }).join('');
  }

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
    if (window.BLOG_PRIVATE_MEDIA_ONLY) { setThreadsError('旧串文存储已停止接收文件。'); return; }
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
    if (window.BLOG_PRIVATE_MEDIA_ONLY) { setThreadsHint('暂不生成新的串文媒体。'); return; }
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
  var PLAYER_DEFAULTS = {
    enabled: true,
    showPlaylist: true,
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

  var playerProxyStatusBtn = document.getElementById('playerProxyStatusBtn');
  if (playerProxyStatusBtn) playerProxyStatusBtn.addEventListener('click', function () { checkNeteaseStatus().catch(function () {}); });
  var playerQrLoginBtn = document.getElementById('playerQrLoginBtn');
  if (playerQrLoginBtn) playerQrLoginBtn.addEventListener('click', function () { startNeteaseQrLogin().catch(function () {}); });
  var playerPlaylistTestBtn = document.getElementById('playerPlaylistTestBtn');
  if (playerPlaylistTestBtn) playerPlaylistTestBtn.addEventListener('click', function () { testNeteasePlaylist().catch(function () {}); });
  var playerLogoutBtn = document.getElementById('playerLogoutBtn');
  if (playerLogoutBtn) playerLogoutBtn.addEventListener('click', function () { logoutNetease().catch(function () {}); });
  async function authorizeGitHub(event) {
    var source = event && event.currentTarget;
    var musicAuth = source && source.id === 'adminMusicGithubAuth';
    var mediaAuth = source && source.id === 'adminMediaGithubAuth';
    var authBtn = source || document.getElementById('ghAuthBtn');
    if (musicAuth) clearError('adminMusicError');
    if (mediaAuth) clearError('adminMediaError');
    if (authBtn) { authBtn.classList.add('is-loading'); authBtn.disabled = true; }
    try {
      await window.GitHubMedia.authorize();
      if (adminProfile && adminProfile.role === 'superadmin' && adminProfile.account_status === 'active' && !repositoryMode && !content.hidden) updateGhAuthStatus();
      else await openRepositoryMedia();
      if(!repositoryMode && posts) {
        if(currentSection==='dashboard') refreshDashboard()
        if(currentSection==='posts') posts.refresh().catch(e=>showError(e.message))
        if(currentSection==='settings' || currentSection==='player') settings(currentSection)
      }
      if (musicAuth) await loadMusicLibrary();
      if (mediaAuth && !repositoryMode) await loadMedia();
      showToast('GitHub 授权成功', 'success');
    } catch (e) {
      var target = document.getElementById('repositoryAuthError');
      if (target && !unauthorized.hidden) { target.textContent = e.message; target.hidden = false; }
      else showError(e.message, musicAuth ? 'adminMusicError' : mediaAuth || repositoryMode ? 'adminMediaError' : 'adminError');
    } finally {
      if (authBtn) { authBtn.classList.remove('is-loading'); authBtn.disabled = false; }
    }
  }

  async function openRepositoryMedia() {
    if (window.BLOG_MEDIA_BACKEND !== 'github-pages' || !window.GitHubMedia) return false;
    var session = await window.GitHubMedia.session();
    if (!session) return false;
    repositoryMode = true;
    el('adminMediaUpload').hidden=true;
    el('serverLibrary').hidden=true;
    el('adminPublicMediaHint').hidden=true;
    document.querySelectorAll('#repositoryMediaContent [data-server-media], [data-admin-panel="media"] [data-server-media]').forEach(btn=>btn.hidden=true);
    var panel = document.getElementById('repositoryMediaPanel');
    var media = document.querySelector('[data-admin-panel="media"]');
    document.getElementById('repositoryMediaContent').appendChild(media);
    media.hidden = false;
    document.getElementById('repositoryIdentity').textContent = 'GitHub · ' + session.user.login;
    show(panel);
    await loadMedia();
    return true;
  }

  var mediaAuthButton = document.getElementById('adminMediaGithubAuth');
  if (mediaAuthButton) mediaAuthButton.addEventListener('click', authorizeGitHub);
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
    usersCache = users;
    var table = document.getElementById('adminUserTable');
    table.closest('table').tHead.hidden = !users.length;
    if (!users.length) {
      const empty = el('userQuery').value.trim() ? '没有匹配的用户' : '暂无用户';
      table.innerHTML = '<tr><td colspan="6"><div class="empty-state">' + empty + '</div></td></tr>';
      return;
    }
    var roleNames = { user: '用户', author: '作者', admin: '管理员', superadmin: '超级管理员' };
    var statusNames = { active: '正常', suspended: '停用', deleted: '已删除' };
    var canChangeRole = adminProfile && adminProfile.role === 'superadmin';
    table.innerHTML = users.map(function (user) {
      var avatar = user.avatar_url || '';
      var name = user.display_name || user.username || '—';
      var roleControl = canChangeRole
        ? '<button type="button" class="admin-menu-btn" aria-expanded="false" data-user-menu="role" data-user-id="' + escapeHtml(user.id) + '" data-user-value="' + escapeHtml(user.role) + '">' +
          escapeHtml(roleNames[user.role] || user.role) + '<i class="am-arrow">▾</i></button>'
        : '<span class="admin-role">' + escapeHtml(roleNames[user.role] || user.role) + '</span>';
      var statusControl = '<button type="button" class="admin-menu-btn" aria-expanded="false" data-user-menu="status" data-user-id="' + escapeHtml(user.id) + '" data-user-value="' + escapeHtml(user.account_status) + '">' +
        escapeHtml(statusNames[user.account_status] || user.account_status) + '<i class="am-arrow">▾</i></button>';
      return '<tr>' +
        '<td>' + (avatar
          ? '<img class="admin-avatar" src="' + escapeHtml(avatar) + '" alt="" loading="lazy" title="' + escapeHtml(name) + '">'
          : '<span class="admin-initial" aria-hidden="true">'+escapeHtml(Array.from(name)[0])+'</span>') + '</td>' +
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
    const user = usersCache.find(u=>u.id===userId)
    if(!user) return showError('请刷新后再编辑用户。')
    var overlay = document.createElement('dialog');
    overlay.className = 'account-sheet';
    overlay.innerHTML =
      '<div class="moment-vis-panel">' +
        '<div class="mv-head"><span class="mv-title">编辑 · ' + escapeHtml(user.display_name || user.username || user.email) + '</span>' +
        '<button type="button" class="mv-close" data-ue-close aria-label="关闭">×</button></div>' +
        '<div class="ue-identity"><div class="ue-avatar">' +
          '<img id="ueAvatarPreview" alt="头像" hidden>' +
          '<span class="ue-avatar-empty mono" id="ueAvatarEmpty">无头像</span>' +
        '</div>' +
        '<div><p class="ue-details">'+escapeHtml(user.email || user.username)+'</p>' +
        (window.BLOG_PRIVATE_MEDIA_ONLY ? '<input type="file" id="ueAvatarFile" hidden disabled>' :
          '<label class="ue-upload">更换头像<input type="file" id="ueAvatarFile" accept="image/*" class="desk-sr"></label>') +
        '</div></div><div class="au-form">' +
          '<label>昵称<input type="text" class="au-input" id="ueName" placeholder="显示名称" autocomplete="off"></label>' +
        '</div>' +
        '<p class="auth-error" role="alert" id="ueError" hidden></p>' +
        '<div class="mv-foot">' +
          '<button type="button" class="mv-cancel" data-ue-close>取消</button>' +
          '<button type="button" class="mv-save" id="ueSubmit">保存</button>' +
        '</div>' +
      '</div>';
    overlay.setAttribute('aria-label',overlay.querySelector('.mv-title').textContent);
    document.body.appendChild(overlay);
    overlay.onclose=()=>retireDialog(overlay);
    overlay.showModal();
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { overlay.classList.add('show'); });
    });

    var nameInput = overlay.querySelector('#ueName');
    var preview = overlay.querySelector('#ueAvatarPreview');
    var empty = overlay.querySelector('#ueAvatarEmpty');
    const before = user.display_name || ''
    empty.textContent=Array.from(before || user.username || '无')[0]
    nameInput.defaultValue = before
    nameInput.maxLength = 40
    if (!smallScreen.matches) nameInput.focus()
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

    const dismiss = guardEditor(overlay, () => overlay.querySelector('#ueSubmit').disabled, () => Boolean(avatarBase64))
    overlay.addEventListener('click', async function (e) {
      if (e.target === overlay || e.target.closest('[data-ue-close]')) return dismiss()
      var submit = e.target.closest('#ueSubmit');
      if (!submit) return;
      const value = nameInput.value.trim()
      if(value===before && !avatarBase64){overlay.close();return}
      if(!value && before && !await confirmChange({title:'清空昵称',message:'「'+before+'」将不再显示，账号仍然保留。',confirmText:'清空昵称',danger:true}))return
      submit.disabled = true;
      submit.textContent = '保存中…';
      var errEl = overlay.querySelector('#ueError');
      if (errEl) errEl.hidden = true;
      Admin.updateProfileOf({
        userId: userId,
        displayName: value===before ? undefined : value,
        avatarBase64: avatarBase64
      }).then(function (result) {
        overlay.close();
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
    var overlay = document.createElement('dialog');
    overlay.className = 'account-sheet';
    overlay.innerHTML =
      '<div class="moment-vis-panel ua-panel">' +
        '<div class="mv-head"><span class="mv-title">行为记录 · ' + escapeHtml(user.display_name || user.username || '') + '</span>' +
        '<button type="button" class="mv-close" data-ua-close aria-label="关闭">×</button></div>' +
        '<div class="ua-list" id="uaList" role="status"><div class="ua-loading mono">加载中…</div></div>' +
      '</div>';
    overlay.setAttribute('aria-label',overlay.querySelector('.mv-title').textContent);
    document.body.appendChild(overlay);
    overlay.onclose=()=>retireDialog(overlay);
    overlay.showModal();
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { overlay.classList.add('show'); });
    });
    var listEl = overlay.querySelector('#uaList');
    function close() {
      overlay.close();
    }
    overlay.addEventListener('click', async function (e) {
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
      if (m._trigger !== exceptBtn) {
        m._trigger.setAttribute('aria-expanded','false')
        m.remove()
      }
    });
  }

  function openUserMenu(btn) {
    var kind = btn.dataset.userMenu;
    var userId = btn.dataset.userId;
    var current = btn.dataset.userValue;
    const expanded=Array.from(document.querySelectorAll('.admin-pop-menu')).some(m=>m._trigger===btn)
    closeUserMenus(null);
    if(expanded) return;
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
    btn.setAttribute('aria-expanded','true')
    const choices = [...menu.querySelectorAll('button')]
    menu.onkeydown = e => {
      if (e.key === 'Escape') {
        closeUserMenus(null)
        btn.focus()
      } else if (['ArrowDown','ArrowUp'].includes(e.key)) {
        e.preventDefault()
        const index = choices.indexOf(document.activeElement)
        choices[(index + (e.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length].focus()
      }
    }
    menu.onfocusout = e => {
      if (e.relatedTarget && !menu.contains(e.relatedTarget) && e.relatedTarget !== btn) closeUserMenus(null)
    }
    var r = btn.getBoundingClientRect();
    const below = r.bottom + 6
    const above = r.top - menu.offsetHeight - 6
    const top = below + menu.offsetHeight <= innerHeight - 8 ? below : Math.max(8, above)
    menu.style.top = (top + window.scrollY) + 'px';
    menu.style.left = Math.max(8, Math.min(r.left + window.scrollX, window.innerWidth - menu.offsetWidth - 8)) + 'px';
    ;(menu.querySelector('.is-active') || choices[0]).focus({preventScroll:true})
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

  function guessMime(name) {
    var ext = String(name).split('.').pop().toLowerCase();
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(ext)) return 'image/' + (ext === 'jpg' ? 'jpeg' : ext);
    if (['ttf','otf','woff','woff2'].includes(ext)) return 'font/' + ext;
    if (ext === 'mp4') return 'video/mp4';
    if (ext === 'webm') return 'video/webm';
    if (ext === 'mov') return 'video/quicktime';
    if (['avif', 'heic', 'heif'].includes(ext)) return 'image/' + ext;
    if (ext === 'flac') return 'audio/flac';
    if (['mp3', 'm4a', 'wav', 'ogg'].includes(ext)) return 'audio/' + ext;
    return 'application/octet-stream';
  }

  var mediaAssets = [];
  var mediaRequest = 0;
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

  let visibleMedia=[]
  el('mediaQuery').oninput=el('mediaFilter').onchange=()=>renderMedia(visibleMedia)
  function renderMedia(items) {
    visibleMedia=items
    const term=el('mediaQuery').value.toLowerCase().trim()
    const type=el('mediaFilter').value
    const assets=items.filter(asset=>{
      const name=asset.file_name || asset.name || ''
      return name.toLowerCase().includes(term) && (!type || (asset.mime_type||guessMime(name)).startsWith(type+'/'))
    })
    if(!assets.length && (term||type)){
      el('adminMediaGrid').innerHTML='<p class="empty-state">没有匹配的媒体</p>'
      return
    }
    var grid = document.getElementById('adminMediaGrid');
    if (!assets.length) {
      grid.innerHTML = '<div class="empty-state"><span class="es-glyph">▦</span><span class="es-title">媒体库为空</span><span class="es-desc">可通过「服务器媒体库」保存新素材</span></div>';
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
        preview = '<video src="' + escapeHtml(url) + '" controls preload="none"></video>';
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
      var sourceTag = asset.storage_bucket === 'blog-uploads' ? ' · Supabase' : asset.source === 'github' ? ' · 仓库' : '';
      return '<article class="admin-media-item"' + (asset.source === 'local' ? ' data-sync-task="' + escapeHtml(asset.id) + '"' : '') + '>' + preview +
        '<div class="admin-media-meta"><strong title="' + escapeHtml(asset.file_name || asset.name) + '">' + escapeHtml(asset.file_name || asset.name) + '</strong>' +
        '<small>' + escapeHtml(mime) + ' · ' + Math.ceil(size / 1024) + ' KB' + sourceTag + '</small>' +
        '<div class="admin-action-group">' + embedBtn +
        '<a class="admin-row-action" href="' + escapeHtml(url) + '" target="_blank" rel="noopener">打开</a>' + delBtn + '</div></div></article>';
    }).join('');
  }

  async function loadGhMedia() {
    if (!getGhToken()) return [];
    var dirs = ['assets/images', 'static/images'];
    var results = await Promise.all([window.GitHubMedia.list()].concat(dirs.map(function (dir) {
      return ghFetch('/repos/' + GH_REPO + '/contents/' + dir).catch(function (error) {
        if (error.status === 404) return [];
        throw error;
      });
    })));
    return results[0].concat(dirs.flatMap(function (dir, i) {
      return results[i + 1].filter(function (f) { return f.type === 'file'; }).map(function (f) {
        var url = dir === 'assets/images' && !/^video\//i.test(guessMime(f.name)) ? f.download_url : '/images/' + encodeURIComponent(f.name);
        return { name: f.name, sha: f.sha, size: f.size, url: url, source: 'github', gh_path: dir + '/' + f.name };
      });
    }));
  }

  /* ── 超管新增账号 (Edge Function: admin-create-user, email_confirm 免验证) ── */
  function openAddUserDialog() {
    var overlay = document.createElement('dialog');
    overlay.className = 'account-sheet';
    var roleOptions = ['user', 'author', 'admin', 'superadmin'].map(function (r) {
      var names = { user: '用户', author: '作者', admin: '管理员', superadmin: '超级管理员' };
      return '<option value="' + r + '">' + (names[r] || r) + '</option>';
    }).join('');
    overlay.innerHTML =
      '<div class="moment-vis-panel">' +
        '<div class="mv-head"><span class="mv-title">新增账号</span>' +
        '<button type="button" class="mv-close" data-au-close aria-label="关闭">×</button></div>' +
        '<div class="au-form">' +
          '<label>邮箱<input type="email" class="au-input" id="auEmail" required placeholder="name@example.com" autocomplete="off"></label>' +
          '<label>密码<input type="password" class="au-input" id="auPassword" required minlength="6" placeholder="至少 6 位" autocomplete="new-password"></label>' +
          '<label>昵称<input type="text" class="au-input" id="auName" placeholder="可选" autocomplete="off"></label>' +
          '<label>角色<select class="au-input" id="auRole">' + roleOptions + '</select></label>' +
        '</div>' +
        '<p class="auth-error" role="alert" id="auError" hidden></p>' +
        '<div class="mv-foot">' +
          '<button type="button" class="mv-cancel" data-au-close>取消</button>' +
          '<button type="button" class="mv-save" id="auSubmit">创建</button>' +
        '</div>' +
      '</div>';
    overlay.setAttribute('aria-label',overlay.querySelector('.mv-title').textContent);
    document.body.appendChild(overlay);
    overlay.onclose=()=>retireDialog(overlay);
    overlay.showModal();
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { overlay.classList.add('show'); });
    });
    var emailInput = overlay.querySelector('#auEmail');
    if (!smallScreen.matches) emailInput.focus();

    const dismiss = guardEditor(overlay, () => overlay.querySelector('#auSubmit').disabled)
    overlay.addEventListener('click', async function (e) {
      if (e.target === overlay || e.target.closest('[data-au-close]')) return dismiss()
      var submit = e.target.closest('#auSubmit');
      if (!submit) return;
      const role=overlay.querySelector('#auRole')
      const email=overlay.querySelector('#auEmail')
      if(!email.reportValidity() || !overlay.querySelector('#auPassword').reportValidity())return
      if(['admin','superadmin'].includes(role.value) && !await confirmChange({title:'创建管理账号',
        message:email.value+' 将获得「'+role.selectedOptions[0].textContent+'」权限。',confirmText:'创建'})) return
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
        overlay.close();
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

  async function loadMedia() {
    var request = ++mediaRequest;
    var status = document.getElementById('adminMediaStatus');
    clearError('adminMediaError');
    status.textContent = '正在读取媒体清单…';
    var authorized = Boolean(getGhToken());
    var results = await Promise.allSettled([
      repositoryMode ? [] : Admin.getMedia(),
      authorized ? loadGhMedia() : []
    ]);
    if (request !== mediaRequest) return;
    var unavailable = [];
    mediaAssets = results.flatMap(function (result, index) {
      if (result.status === 'fulfilled') return result.value;
      unavailable.push((index === 0 ? 'Supabase 清单' : 'GitHub 清单') + '：' + errorText(result.reason));
      return [];
    });
    try { await renderLocalMedia(); } catch (error) { if (request === mediaRequest) renderMedia(mediaAssets); }
    if (request !== mediaRequest) return;
    status.textContent = '已读到 ' + mediaAssets.length + ' 项。' + (!authorized ? '授权 GitHub 可查看仓库素材。' : '');
    if (!repositoryMode) {
      var usage = await Admin.publicMediaUsage().catch(function () { return null; });
      if (request === mediaRequest && usage !== null) status.textContent += ' Supabase：' + (usage / 1000000).toFixed(1) + ' / 750 MB。';
    }
    if (unavailable.length) showError(unavailable.join('；'), 'adminMediaError');
    return mediaAssets.length;
  }

  if (window.PwaSync) {
    ['queued', 'processing', 'failure', 'retrying', 'discarded', 'changed'].forEach(function (name) { window.PwaSync.on(name, function () { renderLocalMedia().catch(function () {}); }); });
    window.PwaSync.on('synced', function (detail) { if (detail.task && detail.task.type === 'repository.media') loadMedia().catch(function (error) { showError(error.message, 'adminMediaError'); }); });
  }

  var publicUploadButton = document.getElementById('adminMediaUpload');
  var publicUploadInput = document.getElementById('adminMediaInput');
  if (publicUploadButton) {
    const retry=el('mediaRetry')
    let failed=[]
    const updateQueue=()=>{
      retry.hidden=!failed.length
      el('mediaFailures').textContent=failed.map(item=>item.file.name+' · '+item.message).join('；')
      el('retryMedia').textContent='重试失败项 ('+failed.length+')'
    }
    async function uploadBatch(tasks) {
      if (!tasks.length || publicUploadButton.disabled || repositoryMode) return
      const status=el('adminMediaStatus')
      publicUploadButton.disabled=true
      retry.hidden=true
      clearError('adminMediaError')
      let completed=0
      try {
        for(const [index,item] of tasks.entries()){
          try {
            await Admin.uploadPublicMedia(item.file, {
              expectedUserId:adminProfile.id,operationId:item.id,
              onStage:stage=>{status.textContent=(index+1)+' / '+tasks.length+' · '+stage+' · '+item.file.name}
            })
            completed++
          } catch(error){
            item.message=errorText(error)
            failed.push(item)
          }
        }
        await loadMedia()
        if(completed) showToast('已上传 '+completed+' 项公开媒体。','success')
      } catch(error) { showError(errorText(error),'adminMediaError') }
      finally { updateQueue();publicUploadButton.disabled=false }
    }
    el('retryMedia').onclick=()=>uploadBatch(failed.splice(0))
    el('clearMediaFailures').onclick=()=>{failed=[];updateQueue()}
    publicUploadButton.onclick=()=>publicUploadInput.click()
    publicUploadInput.onchange=()=>{
      const tasks=Array.from(publicUploadInput.files,file=>({file,id:crypto.randomUUID()}))
      publicUploadInput.value=''
      uploadBatch(tasks)
    }
  }

  document.addEventListener('click', async function (event) {
    /* 点击弹出菜单/触发按钮以外 → 收起 */
    if (!event.target.closest('.admin-pop-menu') && !event.target.closest('[data-user-menu]')) {
      closeUserMenus(null);
    }
    var refresh = event.target.closest('[data-admin-refresh]');
    if (refresh) {
      refresh.disabled=true
      clearError()
      try {
        switch(refresh.dataset.adminRefresh) {
          case 'stats': desk.news.refresh();await refreshDashboard();break
          case 'users': await loadUsers();break
          case 'comments': if(el('articleInbox').hidden) route(); else await community.comments();break
          case 'posts': await posts.refresh();break
          case 'media': await loadMedia();break
          case 'music': clearError('adminMusicError');await loadMusicLibrary();break
          case 'platform': updatePlatformStatus();break
        }
      } catch(error) {showError(errorText(error))}
      finally {refresh.disabled=false}
      return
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
      userMenuApply.closest('.admin-pop-menu')._trigger.focus({preventScroll:true})
      closeUserMenus(null);
      const user = usersCache.find(u=>u.id===umUserId)
      if(!user) return showError('用户不在当前列表，请刷新。')
      const options=umKind==='role'?roleMenuOptions:statusMenuOptions
      const current=umKind==='role'?user.role:user.account_status
      const label=v=>options.find(o=>o.value===v)?.label || v
      if(current===umValue || !await confirmChange({title:umKind==='role'?'更改角色':'更改账号状态',
        message:(user.display_name||user.email||user.username)+' · '+label(current)+' → '+label(umValue),
        confirmText:umKind==='role'?'更改角色':'更改状态', danger:umKind==='status' && umValue!=='active'})) return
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

    async function referenceNote(button) {
      const name=button.closest('.admin-media-item').querySelector('strong').textContent
      if(studio)return studio.references(name)
      if(!ghPostsCache?.length) return '尚未读取文章引用，请先检查素材用途。'
      const refs=ghPostsCache.filter(post=>post.search.includes(name.toLowerCase()) ||
        post.search.includes(encodeURIComponent(name).toLowerCase()))
      return (refs.length ? '已读取的文章中有 '+refs.length+' 篇可能引用此文件，含「'+refs[0].title+'」。' :
        '已读取的文章中未匹配到同名文件。')+'其他页面可能仍在使用。'
    }
    var ghDeleteMedia = event.target.closest('[data-gh-media-delete]');
    if (ghDeleteMedia) {
      confirmChange({
        title: '删除仓库文件',
        message: await referenceNote(ghDeleteMedia)+'确认从当前版本移除「' + ghDeleteMedia.dataset.ghMediaDelete + '」及关联预览（如有）？文件仍保留在 Git 历史中，Pages 旧缓存可能继续可访问。',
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
        showError(errorText(error),'adminMediaError');
      } finally {
        ghDeleteMedia.disabled = false;
      }
      });
      return;
    }

    var deleteMedia = event.target.closest('[data-media-delete]');
    if (deleteMedia) {
      confirmChange({
        title: '删除媒体',
        message: '「'+deleteMedia.closest('.admin-media-item').querySelector('strong').textContent+'」的文件与记录将一并删除。'+await referenceNote(deleteMedia),
        confirmText: '删除',
        danger: true
      }).then(async function (ok) {
        if (!ok) return;
      try {
        deleteMedia.disabled = true;
        await Admin.deleteMedia(deleteMedia.dataset.mediaDelete);
        await loadMedia();
      } catch (error) {
        showError(errorText(error),'adminMediaError');
      } finally { deleteMedia.disabled=false; }
      });
    }
  });

  /* ═══════════════════════════════════════════════════════════════
     音乐管理系统
     ═══════════════════════════════════════════════════════════════ */

  var musicRows = [];
  var stagedMusicPaths = new Set();
  var musicLoaded = false;
  var musicIcon = window.adminIcon?.('music').outerHTML || '';
  var unnamedTrack = '未命名曲目';
  var musicPublications = null, liveMusic = null, musicLoadGeneration = 0;
  var publicationRoot = '/repos/' + GH_REPO + '/contents/data/published_music';
  var publicationId = /^[A-Za-z0-9_-]{1,64}$/;
  var publicationURL = new URL('../published-music.json', metadataModuleUrl).href;
  var musicPlayIcon = window.adminIcon?.('play').outerHTML || '';
  var musicPauseIcon = window.adminIcon?.('pause').outerHTML || '';
  var coverBatchBusy = false;

  function missingMusicCovers() {
    return musicRows.filter(function (track) { return !track.cover_url && !stagedMusicPaths.has(track.storage_path); });
  }

  function musicCoverNote(status) {
    return status === 'missing' ? '原音频没有内嵌封面，可手动选择图片。'
      : '原音频的内嵌封面未能解码，可手动选择图片。';
  }

  async function readMusicFile(track) {
    var url = audioLink(track.audio_url);
    if (!url) throw new Error('没有可读取的音频地址。');
    var maxBytes = 50 * 1024 * 1024;
    if (track.file_size > maxBytes) throw new Error('此音频超过 50 MiB，请手动编辑曲目信息。');
    var response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(45000) });
    if (!response.ok || /text\/html/i.test(response.headers.get('Content-Type') || '')) {
      throw new Error('原音频尚不可访问，部署后可以重试。');
    }
    if (Number(response.headers.get('Content-Length')) > maxBytes) throw new Error('此音频超过 50 MiB，请手动编辑曲目信息。');
    var file = await response.blob();
    if (file.size > maxBytes) throw new Error('此音频超过 50 MiB，请手动编辑曲目信息。');
    return file;
  }

  var musicEditIcon = window.adminIcon?.('pen-line').outerHTML || '';

  function trackTitle(track) {
    var title = (track.title || '').trim();
    var stem = (track.file_name || '').replace(/\.[^.]+$/, '');
    // Older uploads could save the filename as title even when other tags existed.
    return !title || title === track.file_name || title === stem || title === stem.replace(/_/g, ' ') ? unnamedTrack : title;
  }

  function trackArtist(track) {
    return track.artist && track.artist !== '未知艺术家' ? track.artist : '未知歌手';
  }

  function audioLink(value) {
    if (!value) return '';
    try {
      var url = new URL(value, location.origin);
      if (!url.username && !url.password && (url.protocol === 'https:' || url.protocol === 'http:' && url.origin === location.origin)) return url.href;
    } catch (_) {}
    return '';
  }

  function coverLink(value) {
    if (/^data:image\/(jpeg|png|webp|gif|avif|bmp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value || '')) return value;
    return audioLink(value);
  }

  function musicArt(value) {
    var cover = coverLink(value);
    return musicIcon + (cover ? '<img src="' + escapeHtml(cover) + '" alt="" decoding="async">' : '');
  }

  function musicPublicationPath(track) {
    if (!publicationId.test(track.id)) throw new Error('曲目编号不符合发布要求。');
    return publicationRoot + '/' + track.id + '.json';
  }

  async function readMusicPublication(track) {
    try { return await ghFetch(musicPublicationPath(track) + '?ref=main', { cache: 'no-store', signal: AbortSignal.timeout(10000) }); }
    catch (error) { if (error.status === 404) return null; throw error; }
  }

  async function readMusicPublications() {
    try {
      var entries = await ghFetch(publicationRoot + '?ref=main', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (!Array.isArray(entries) || entries.length >= 1000) throw new Error('无法读取完整的发布目录。');
      return new Set(entries.filter(function (entry) { return entry.type === 'file' && /\.json$/.test(entry.name); })
        .map(function (entry) { return entry.name.slice(0, -5); }));
    } catch (error) { if (error.status === 404) return new Set(); throw error; }
  }

  async function readLiveMusic() {
    var response = await fetch(publicationURL, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(7000) });
    if (!response.ok) throw new Error('无法读取公开歌单。');
    var value = await response.json();
    if (!Array.isArray(value)) throw new Error('公开歌单格式不正确。');
    return new Set(value.map(function (track) { return track.id; }));
  }

  function publicationLabel(track) {
    var available = liveMusic && liveMusic.has('library:' + track.id);
    if (!musicPublications) return available ? '已上线' : '状态未知';
    if (musicPublications.has(track.id)) return available ? '已上线' : liveMusic ? '待部署上线' : '已提交上线';
    return available ? '待部署下线' : '未上线';
  }

  function musicManifestTrack(track) {
    var url = audioLink(track.audio_url);
    if (!url || new URL(url).search || new URL(url).hash) throw new Error('曲目需要无访问令牌的公开音频地址。');
    var cover = coverLink(track.cover_url);
    if (cover && !cover.startsWith('data:') && (new URL(cover).search || new URL(cover).hash)) cover = '';
    return { id: 'library:' + track.id, name: trackTitle(track), artist: trackArtist(track), album: track.album || '', url: url, cover: cover };
  }

  async function writeMusicPublication(track, entry, data) {
    if (!getGhToken()) throw new Error('请先关闭编辑面板，点击音乐库右上角的 GitHub 图标授权。');
    var body = { branch: 'main', message: data ? 'Publish player track' : 'Unpublish player track' };
    if (entry) body.sha = entry.sha;
    if (data) {
      var content = JSON.stringify(data) + '\n';
      if (entry && base64Decode(entry.content) === content) return;
      body.content = base64Encode(content);
    }
    await ghFetch(musicPublicationPath(track), {
      method: data ? 'PUT' : 'DELETE', signal: AbortSignal.timeout(20000), headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
  }

  el('musicFilter').onchange=()=>renderMusic()
  function renderMusic() {
    var library = document.getElementById('adminMusicLibrary');
    if (!library || !musicLoaded) return;
    var missingCovers = missingMusicCovers().length;
    document.getElementById('adminMusicRepairCovers').setAttribute('aria-disabled', String(coverBatchBusy || !missingCovers));
    document.getElementById('adminMusicMissingCovers').textContent = missingCovers || '';
    var query = document.getElementById('adminMusicSearch').value.trim().toLowerCase();
    var filtered = musicRows.filter(function (track) {
      return (!el('musicFilter').value || publicationLabel(track)===el('musicFilter').value) && !stagedMusicPaths.has(track.storage_path) && [trackTitle(track), trackArtist(track), track.album].join(' ').toLowerCase().includes(query);
    });
    if (!filtered.length) {
      library.innerHTML = '<div class="music-empty music-library-empty">' + musicIcon + '<strong>' + (query || el('musicFilter').value ? '没有匹配的曲目' : '还没有上传音乐') +
        '</strong><span>' + (query || el('musicFilter').value ? '试试其他曲名、歌手或专辑。' : '上传音频后，曲目和内嵌封面会显示在这里。') + '</span></div>';
      return;
    }
    var focus = document.activeElement.closest('[data-music-action]');
    var focusId = focus && library.contains(focus) && focus.closest('[data-music-id]').dataset.musicId;
    library.innerHTML = filtered.map(function (track) {
      var status = publicationLabel(track);
      var active = track.id === playingId;
      var playing = active && !player.paused;
      var title = escapeHtml(trackTitle(track)), artist = escapeHtml(trackArtist(track)), album = escapeHtml(track.album || '—');
      var extension = (track.file_name || '').match(/\.(mp3|m4a|ogg|flac|wav)$/i)?.[1].toUpperCase();
      var previewLabel = playing ? '暂停预听' : '预听';
      return '<article class="music-row' + (active ? ' is-preview' : '') + '" data-music-id="' + escapeHtml(track.id) + '">' +
        '<div class="music-art' + (!track.cover_url ? ' is-missing' : '') + '" aria-hidden="true">' + musicArt(track.cover_url) + '</div>' +
        '<div class="music-info"><strong class="music-track-title" title="' + title + '">' + title + '</strong>' +
        '<span class="music-track-artist" title="' + artist + '">' + artist + '</span></div>' +
        '<span class="music-track-album" title="' + album + '">' + album + '</span>' +
        '<span class="music-track-duration">' + (track.duration ? formatDuration(track.duration) : '—') + '</span>' +
        '<div class="music-row-state"><span class="music-track-publication' + (status === '已上线' ? ' is-published' : '') + '">' + status + '</span>' +
        (extension ? '<span class="music-format">' + extension + '</span>' : '') + '</div>' +
        '<div class="music-track-actions">' +
        '<button type="button" class="btn music-icon-button" data-music-action="play" aria-pressed="' + playing + '" aria-label="' + previewLabel + '" title="' + previewLabel + '">' + (playing ? musicPauseIcon : musicPlayIcon) + '</button>' +
        '<button type="button" class="btn music-icon-button" data-music-action="edit" aria-label="编辑" title="编辑曲目与封面"' + (coverBatchBusy ? ' disabled' : '') + '>' + musicEditIcon + '</button></div></article>';
    }).join('');
    if (focusId) {
      var target = Array.from(library.children).find(function (row) { return row.dataset.musicId === focusId; });
      if (target) target.querySelector('[data-music-action="' + focus.dataset.musicAction + '"]').focus({ preventScroll: true });
    }
  }

  async function loadMusicLibrary() {
    var library = document.getElementById('adminMusicLibrary');
    if (!library) return false;
    var generation = ++musicLoadGeneration;
    try {
      var { data, error } = await window.blogSupabase.from('music_library')
        .select('id,file_name,title,artist,album,duration,file_size,storage_path,audio_url,cover_url')
        .eq('user_id', adminProfile.id).order('created_at', { ascending: false });
      if (error) throw error;
      if (generation !== musicLoadGeneration) return false;
      musicRows = data || [];
      musicLoaded = true;
      var bytes = 0, duration = 0;
      musicRows.forEach(function (track) { bytes += Number(track.file_size) || 0; duration += Number(track.duration) || 0; });
      document.getElementById('adminMusicTotalCount').textContent = musicRows.length;
      document.getElementById('adminMusicTotalSize').textContent = musicRows.length ? formatFileSize(bytes) : '';
      document.getElementById('adminMusicTotalDuration').textContent = duration ? formatDuration(duration) : '';
      renderMusic();
      var statuses = await Promise.allSettled([readMusicPublications(), readLiveMusic()]);
      if (generation === musicLoadGeneration) {
        musicPublications = statuses[0].status === 'fulfilled' ? statuses[0].value : null;
        liveMusic = statuses[1].status === 'fulfilled' ? statuses[1].value : null;
        renderMusic();
      }
      return true;
    } catch (error) {
      if (!musicLoaded) library.innerHTML = '<p class="music-empty">音乐库未能加载，请点击刷新重试。</p>';
      showError(errorText(error), 'adminMusicError');
      return false;
    }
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

  function queueMusicFile(file) {
    var row = document.createElement('article');
    row.className = 'music-row music-upload-row';
    row.dataset.uploading = '';
    row.innerHTML = '<div class="music-art" aria-hidden="true">' + musicArt(null) + '</div>' +
      '<div class="music-upload-info"><strong class="music-track-title">新曲目</strong>' +
      '<span class="music-upload-status" role="status"></span><div class="music-upload-meter" hidden>' +
      '<progress max="100" value="0" aria-label="音频上传进度"></progress><span class="music-upload-percent" aria-hidden="true">0%</span></div></div>' +
      '<div class="music-upload-actions" hidden><button type="button" class="btn music-icon-button" title="关闭上传提示" aria-label="关闭上传提示">' +
      (window.adminIcon?.('x').outerHTML || '') + '</button></div>';
    var title = row.querySelector('.music-track-title');
    var status = row.querySelector('.music-upload-status');
    var meter = row.querySelector('.music-upload-meter');
    var progress = meter.querySelector('progress');
    var actions = row.querySelector('.music-upload-actions');
    title.title = file.name;
    status.textContent = '排队中 · ' + file.name;
    actions.firstElementChild.onclick = function () {
      var next = row.nextElementSibling?.querySelector('.music-upload-actions:not([hidden]) button');
      row.remove();
      (next || document.getElementById('adminMusicUploadBtn')).focus();
    };
    document.getElementById('adminMusicUploadQueue').appendChild(row);
    return {
      file: file,
      row: row,
      status: function (text) { status.textContent = text; },
      track: function (track) {
        title.textContent = trackTitle(track);
        row.querySelector('.music-art').innerHTML = musicArt(track.cover_url);
        progress.setAttribute('aria-label', '上传进度：' + trackTitle(track));
      },
      progress: function (value) {
        meter.hidden = false;
        progress.value = value;
        progress.nextElementSibling.textContent = value + '%';
      },
      finish: function (text, failed) {
        delete row.dataset.uploading;
        meter.hidden = true;
        actions.hidden = false;
        status.dataset.state = failed ? 'failed' : 'complete';
        status.textContent = text;
      }
    };
  }

  async function checkMusicPlayable(url) {
    var response = await fetch(url, { method: 'HEAD', credentials: 'omit', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(7000) });
    var mime = (response.headers.get('Content-Type') || '').split(';')[0].trim();
    if (!response.ok || !/^(?:audio\/[\w.+-]+|application\/(?:ogg|octet-stream))$/i.test(mime)) {
      throw new Error('公开音频暂不可播放。');
    }
  }

  async function ensureMusicPlayable(track) {
    var url = new URL(musicManifestTrack(track).url);
    var pagesOrigin = new URL(window.BLOG_PAGES_MEDIA_ORIGIN || 'https://blog-go3.pages.dev').origin;
    var attempts = url.origin === pagesOrigin && url.pathname.startsWith('/media/user-audio/') ? 12 : 1;
    for (var attempt = 1; ; attempt++) {
      try { await checkMusicPlayable(url.href); return; }
      catch (error) {
        if (attempt >= attempts) throw new Error(attempts > 1 ? '音频尚未在 Pages 就绪。' : '无法确认公开音频可播放。');
        await new Promise(function (resolve) { setTimeout(resolve, 10000); });
      }
    }
  }

  async function finishMusicUpload(task, track, uploader) {
    task.row.querySelector('.retry-publication')?.remove();
    task.track(track);
    task.status('音频已保存，正在确认可播放并提交上线…');
    try {
      await uploader.publishTrack(track, {
        ensurePlayable: ensureMusicPlayable,
        readPublication: readMusicPublication,
        toManifest: musicManifestTrack,
        writePublication: writeMusicPublication
      });
      musicPublications ||= new Set();
      musicPublications.add(track.id);
      task.finish('已提交加入播放器 · 站点部署后可播放');
    } catch (error) {
      task.finish('音频已保存，加入播放器未完成。' + errorText(error), true);
      const retry = document.createElement('button');
      retry.className = 'btn retry-publication';
      retry.textContent = '重试加入播放器';
      retry.onclick = async () => {
        retry.disabled = true;
        try {
          if ((await Auth.user())?.id !== adminProfile.id || !await Admin.isAdmin()) throw Error('请使用原管理员账号重试。');
          if (!await loadMusicLibrary()) return;
          const current = musicRows.find(item=>item.id===track.id && item.storage_path===track.storage_path);
          if (!current) throw Error('曲目已变化，请在音乐库中核对。');
          await finishMusicUpload(task, current, uploader);
        } catch(e) {showError(errorText(e),'adminMusicError')}
        finally {retry.disabled=false}
      };
      task.row.querySelector('.music-upload-info').appendChild(retry);
    }
    renderMusic();
  }

  async function uploadMusicFile(task, getGitBlobs) {
    var file = task.file;
    try {
      var storage = window.BlogStorage.from('user-audio');
      var pages = storage.provider === 'github-pages';
      var ext = (file.name.match(/\.([^.]+)$/) || [])[1]?.toLowerCase();
      if (!Object.hasOwn(musicFileTypes, ext)) throw new Error('请选择 MP3、M4A、OGG、FLAC 或 WAV 文件。');
      if (!file.size) throw new Error('文件为空，请重新选择。');
      var maxMiB = pages ? 25 : 50;
      if (file.size > maxMiB * 1024 * 1024) throw new Error('单个音频最大 ' + maxMiB + ' MiB。');
      if (!/^audio\//i.test(file.type)) file = new File([file], file.name, { type: musicFileTypes[ext], lastModified: file.lastModified });

      task.status('正在查重 · ' + file.name);
      var fingerprints = await import(uploadModuleUrl.href);
      var bytes = await file.arrayBuffer();
      var hash = await fingerprints.digest(bytes);
      var storagePath = adminProfile.id + '/sha256-' + hash + '.' + fingerprints.audioExtension(bytes, ext);
      var library = window.blogSupabase.from('music_library');
      var columns = 'id,title,artist,album,file_name,cover_url,storage_path,audio_url,duration,file_size';
      var { data: candidates, error: checkError } = await library.select(columns)
        .eq('user_id', adminProfile.id).eq('file_size', file.size);
      if (checkError) throw new Error('无法查重，请重新选择文件重试。' + errorText(checkError));
      var duplicate = await fingerprints.findDuplicate(candidates || [], storagePath, bytes, hash, pages ? getGitBlobs : null);
      if (duplicate) {
        await finishMusicUpload(task, duplicate, fingerprints);
        return;
      }
      bytes = null;

      task.status('读取曲目信息…');
      var metadata = {};
      try { metadata = await (await import(metadataModuleUrl.href)).extract(file); }
      catch (error) { console.warn('音频标签读取失败，曲目信息可在上传后编辑。', error); }
      var record = {
        user_id: adminProfile.id, file_name: file.name, title: metadata.title?.slice(0, 250) || unnamedTrack,
        artist: metadata.artist?.slice(0, 250) || null, album: metadata.album?.slice(0, 250) || null,
        duration: metadata.duration || 0, file_size: file.size, storage_path: storagePath,
        audio_url: storage.getPublicUrl(storagePath).data.publicUrl, cover_url: metadata.coverDataUrl || null, source: 'upload'
      };
      task.track(record);
      task.status('正在上传音频…');
      task.progress(0);
      var uploaded = await storage.upload(storagePath, file, {
        // The path contains the file's SHA-256, so a safe retry reuses identical bytes.
        cacheControl: '3600', upsert: pages,
        onUploadProgress: function (event) {
          if (event.total) task.progress(Math.min(100, Math.round(event.loaded / event.total * 100)));
        }
      });
      if (uploaded.error) {
        var failure = uploaded.error;
        if (pages && [401, 403].includes(failure.status)) throw new Error('请用有仓库写权限的账号重新授权 GitHub。');
        // A concurrent upload or retry can already own this object. Never replace it.
        if (pages || ![409, '409', 'Duplicate'].includes(failure.statusCode || failure.status || failure.error)
          || await fingerprints.remoteDigest(record.audio_url, file.size) !== hash) throw failure;
      }
      task.progress(100);
      task.status('正在保存曲目信息…');
      // Keep the shared object if insertion fails: retry reuses its path and another tab may already reference it.
      var { data: inserted, error: dbError } = await library.upsert(record, {
        onConflict: 'user_id,storage_path', ignoreDuplicates: true
      }).select('id');
      if (dbError) throw new Error('曲目信息未能保存。重新选择同一文件可重试，不会再存一份。' + errorText(dbError));
      var savedTrack = inserted?.length ? { id: inserted[0].id, ...record } : null;
      if (!savedTrack) {
        // Another upload may have inserted the same file while this one was in progress.
        var existing = await library.select(columns).eq('user_id', adminProfile.id).eq('storage_path', storagePath).single();
        if (existing.error) throw existing.error;
        savedTrack = existing.data;
      }
      stagedMusicPaths.add(savedTrack.storage_path);
      musicRows = [savedTrack].concat(musicRows.filter(function (track) { return track.storage_path !== storagePath; }));
      renderMusic();
      try { await finishMusicUpload(task, savedTrack, fingerprints); }
      finally {
        stagedMusicPaths.delete(savedTrack.storage_path);
        renderMusic();
      }
    } catch (error) {
      task.finish('未完成 · ' + errorText(error), true);
    }
  }

  var musicLibrary = document.getElementById('adminMusicLibrary');
  if (musicLibrary) {
    var byId = function (id) { return document.getElementById('adminMusic' + id); };
    var editor = byId('Editor'), form = byId('EditForm'), player = byId('Preview');
    var playingId, editingTrack, draftCover, draftDuration, publication, publicationKnown, editTrigger;
    var fields = { title: byId('EditTitle'), artist: byId('EditArtist'), album: byId('EditAlbum') };

    function showNowPlaying(track) {
      var title = trackTitle(track), artist = trackArtist(track), cover = coverLink(track.cover_url);
      byId('NowPlaying').hidden = false;
      byId('NowCover').innerHTML = musicArt(cover);
      byId('NowTitle').textContent = title;
      byId('NowArtist').textContent = [artist, track.album].filter(Boolean).join(' · ');
      player.setAttribute('aria-label', '预听：' + title);
      if (navigator.mediaSession && typeof MediaMetadata === 'function') {
        try {
          navigator.mediaSession.metadata = new MediaMetadata({ title: title, artist: artist,
            album: track.album || '', artwork: cover ? [{ src: cover }] : [] });
        } catch (_) {}
      }
    }

    function setDraftCover(cover) {
      draftCover = cover;
      byId('EditCover').innerHTML = musicArt(cover);
      byId('ClearCover').disabled = !cover;
      byId('CoverState').textContent = cover ? '已设置封面' : '暂无封面，可从原音频提取';
    }

    function editMessage(text) { byId('EditMessage').textContent = text; }

    function updatePublishControl() {
      var button = byId('Publish');
      button.disabled = byId('Delete').disabled = !publicationKnown || byId('Cancel').disabled;
      button.defaultChecked = button.checked = Boolean(publication);
      button.title = publication ? '从播放器下线' : '上线到播放器';
      var live = liveMusic && liveMusic.has('library:' + editingTrack.id);
      byId('PublishStatus').textContent = !publicationKnown ? '发布状态不可用，可关闭后重试。'
        : publication ? live ? '已上线，对访客可见。' : '已提交上线，等待 Pages 部署。'
        : live ? '等待 Pages 部署下线，音频将保留。' : '未加入播放器。开关使用已保存的曲目信息。';
    }

    async function refreshPublication(track) {
      var results = await Promise.allSettled([readMusicPublication(track), readLiveMusic()]);
      if (!editor.open || editingTrack !== track) return;
      liveMusic = results[1].status === 'fulfilled' ? results[1].value : null;
      if (results[0].status !== 'fulfilled') throw results[0].reason;
      publication = results[0].value;
      publicationKnown = true;
      updatePublishControl();
    }

    async function updatePublicationStatus(track, published) {
      publication = published;
      publicationKnown = true;
      ++musicLoadGeneration;
      if (!musicPublications) musicPublications = await readMusicPublications().catch(function () { return null; });
      if (musicPublications) {
        if (published) musicPublications.add(track.id);
        else musicPublications.delete(track.id);
      }
      renderMusic();
    }

    async function editOperation(operation) {
      var controls = Array.from(form.elements).filter(function (el) { return !el.disabled; });
      controls.forEach(function (el) { el.disabled = true; });
      try { await operation(); }
      catch (error) { editMessage(errorText(error)); }
      finally {
        controls.forEach(function (el) { el.disabled = false; });
        byId('ClearCover').disabled = !draftCover;
        if (editor.open) updatePublishControl();
      }
    }

    editor.addEventListener('close', function () {
      if (!editTrigger) return;
      if (editTrigger.isConnected) editTrigger.focus();
      else {
        var row = Array.from(musicLibrary.children).find(function (item) { return item.dataset.musicId === editingTrack.id; });
        (row ? row.querySelector('[data-music-action="edit"]') : byId('Search')).focus();
      }
    });
    byId('Cancel').onclick = guardEditor(editor, () => byId('Cancel').disabled,
      () => draftCover !== (editingTrack.cover_url || null) || draftDuration !== editingTrack.duration)
    musicLibrary.addEventListener('error', function (event) {
      if (event.target.tagName === 'IMG') event.target.hidden = true;
    }, true);
    [byId('NowCover'), byId('EditCover')].forEach(function (cover) {
      cover.addEventListener('error', function (event) { event.target.hidden = true; }, true);
    });
    byId('Search').addEventListener('input', renderMusic);
    if (window.BLOG_PRIVATE_MEDIA_ONLY) ['RepairCovers', 'ChooseCover', 'ExtractCover'].forEach(function (name) { byId(name).hidden = true; });
    byId('RepairCovers').addEventListener('click', async function () {
      var tracks = missingMusicCovers();
      if (window.BLOG_PRIVATE_MEDIA_ONLY || coverBatchBusy || !tracks.length) return;
      var report = byId('CoverReport'), done = 0, saved = 0, missing = 0, unreadable = 0, failed = 0, skipped = 0;
      var firstFailure = '';
      coverBatchBusy = true;
      report.hidden = false;
      report.textContent = '正在准备读取原音频…';
      renderMusic();
      try {
        // The library and the deployed playlist have separate cover data.
        var metadata = await import(metadataModuleUrl.href);
        for (var track of tracks) {
          report.textContent = '正在补全封面 ' + (++done) + '/' + tracks.length + ' · ' + trackTitle(track);
          try {
            var result = await metadata.extractCover(await readMusicFile(track));
            if (result.coverStatus === 'missing') { missing++; continue; }
            if (!result.coverDataUrl) { unreadable++; continue; }
            var update = window.blogSupabase.from('music_library').update({ cover_url: result.coverDataUrl })
              .eq('id', track.id).eq('user_id', adminProfile.id);
            var { data, error } = await (track.cover_url === '' ? update.eq('cover_url', '') : update.is('cover_url', null)).select('id').maybeSingle();
            if (error) throw error;
            if (!data) { skipped++; continue; }
            var row = musicRows.find(function (item) { return item.id === track.id; });
            if (row) {
              row.cover_url = result.coverDataUrl;
              if (playingId === row.id) showNowPlaying(row);
            }
            saved++;
            renderMusic();
          } catch (error) {
            failed++;
            if (!firstFailure) firstFailure = errorText(error);
          }
        }
        report.textContent = '已补全 ' + saved + ' 首' + (missing ? ' · 无内嵌封面 ' + missing + ' 首' : '') +
          (unreadable ? ' · 封面无法解码 ' + unreadable + ' 首' : '') + (skipped ? ' · 跳过 ' + skipped + ' 首（封面已变更或曲目已移除）' : '') +
          (failed ? ' · 失败 ' + failed + ' 首：' + firstFailure : '');
      } catch (error) {
        report.textContent = '无法批量补全封面：' + errorText(error);
      } finally {
        coverBatchBusy = false;
        renderMusic();
      }
    });
    ['play', 'pause', 'ended'].forEach(function (type) {
      player.addEventListener(type, function () {
        musicLibrary.querySelectorAll('[data-music-action="play"]').forEach(function (button) {
          var row = button.closest('[data-music-id]');
          var active = row.dataset.musicId === playingId, playing = active && !player.paused;
          row.classList.toggle('is-preview', active);
          button.setAttribute('aria-pressed', String(playing));
          button.setAttribute('aria-label', playing ? '暂停预听' : '预听');
          button.title = button.getAttribute('aria-label');
          button.innerHTML = playing ? musicPauseIcon : musicPlayIcon;
        });
      });
    });
    musicLibrary.addEventListener('click', function (event) {
      var button = event.target.closest('[data-music-action]');
      if (!button) return;
      var track = musicRows.find(function (row) { return row.id === button.closest('[data-music-id]').dataset.musicId; });
      if (!track) return;
      if (button.dataset.musicAction === 'edit') {
        editingTrack = track;
        editTrigger = button;
        publicationKnown = false;
        publication = null;
        fields.title.value = trackTitle(track) === unnamedTrack ? '' : track.title;
        fields.artist.value = trackArtist(track) === '未知歌手' ? '' : track.artist;
        fields.album.value = track.album || '';
        for (const field of Object.values(fields)) field.defaultValue = field.value
        draftDuration = track.duration;
        setDraftCover(track.cover_url || null);
        byId('Source').textContent = '原始文件：' + track.file_name;
        editMessage('');
        updatePublishControl();
        editor.showModal();
        byId('PublishStatus').textContent = '正在读取发布状态…';
        refreshPublication(track).catch(function () { if (editor.open && editingTrack === track) updatePublishControl(); });
        return;
      }
      var url = audioLink(track.audio_url);
      if (!url) return showError('没有可播放的音频地址。', 'adminMusicError');
      clearError('adminMusicError');
      if (playingId === track.id && !player.paused) { player.pause(); return; }
      playingId = track.id;
      showNowPlaying(track);
      if (player.src !== url) player.src = url;
      player.play().catch(function (error) {
        if (error.name !== 'AbortError') showError('暂时无法预听；刚上传的音频请等待 Pages 部署。', 'adminMusicError');
      });
    });

    byId('ChooseCover').onclick = function () { byId('CoverInput').click(); };
    byId('ClearCover').onclick = function () { setDraftCover(null); editMessage('保存后移除封面。'); };
    byId('CoverInput').onchange = function (event) {
      var image = event.target.files[0];
      event.target.value = '';
      if (!image) return;
      editOperation(async function () {
        var cover = await (await import(metadataModuleUrl.href)).makeCover(image);
        if (!cover) throw new Error('无法读取这张封面。请选择不超过 12 MiB 的常见图片格式。');
        setDraftCover(cover);
        editMessage('封面已选好，保存后生效。');
      });
    };
    byId('ExtractCover').onclick = function () {
      editOperation(async function () {
        editMessage('正在读取原音频的内嵌封面…');
        var metadata = await (await import(metadataModuleUrl.href)).extractCover(await readMusicFile(editingTrack));
        if (metadata.coverDataUrl) {
          setDraftCover(metadata.coverDataUrl);
          editMessage('已提取封面，保存后生效。');
        } else editMessage(musicCoverNote(metadata.coverStatus));
      });
    };
    byId('ReadTags').onclick = function () {
      editOperation(async function () {
        editMessage('正在从原音频读取标签…');
        var metadata = await (await import(metadataModuleUrl.href)).extract(await readMusicFile(editingTrack));
        Object.keys(fields).forEach(function (key) {
          if (metadata[key]) fields[key].value = metadata[key].slice(0, 250);
        });
        if (metadata.duration) draftDuration = metadata.duration;
        if (metadata.coverDataUrl && !window.BLOG_PRIVATE_MEDIA_ONLY) setDraftCover(metadata.coverDataUrl);
        var found = metadata.title || metadata.artist || metadata.album || metadata.coverDataUrl || metadata.duration && metadata.duration !== editingTrack.duration;
        var message = found ? '已填入能读到的信息。核对后点保存，原音频不会被改写。' : '没有读到可用标签，可以手动填写。';
        editMessage(metadata.coverDataUrl ? message : message + ' ' + musicCoverNote(metadata.coverStatus));
      });
    };
    byId('Publish').onchange = function () {
      editOperation(async function () {
        var track = editingTrack, next = !publication;
        if (!getGhToken()) throw new Error('请先关闭编辑面板，点击音乐库右上角的 GitHub 图标授权。');
        editMessage(next ? '正在检查音频并提交上线…' : '正在提交下线…');
        var entry = await readMusicPublication(track);
        var manifest = next ? musicManifestTrack(track) : null;
        if (manifest) {
          try { await checkMusicPlayable(manifest.url); }
          catch (_) { throw new Error('公开音频暂不可播放。若刚上传，请等文件部署完成后再试。'); }
        }
        if (entry || next) await writeMusicPublication(track, entry, manifest);
        await updatePublicationStatus(track, next);
        editMessage(next ? '上线已提交，Pages 部署后进入公开播放器。' : '下线已提交，Pages 部署后移出播放器，音频保留。');
      });
    };
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      editOperation(async function () {
        var track = editingTrack;
        if (window.BLOG_PRIVATE_MEDIA_ONLY && draftCover && draftCover !== track.cover_url) throw new Error('新封面请先保存到服务器媒体库。');
        var changes = { title: fields.title.value.trim() || unnamedTrack, artist: fields.artist.value.trim() || null,
          album: fields.album.value.trim() || null, cover_url: draftCover, duration: draftDuration || 0 };
        var { error } = await window.blogSupabase.from('music_library').update(changes)
          .eq('id', track.id).eq('user_id', adminProfile.id).select('id').single();
        if (error) throw error;
        Object.assign(track, changes);
        if (playingId === track.id) showNowPlaying(track);
        renderMusic();
        var entry;
        try {
          entry = await readMusicPublication(track);
          if (entry) await writeMusicPublication(track, entry, musicManifestTrack(track));
        } catch (error) {
          throw new Error('音乐库已保存，公开歌单未更新。再次保存可重试。' + errorText(error));
        }
        editor.close();
        showToast(entry ? '已保存；公开歌单将在部署后更新。' : '曲目信息已保存', 'success');
        await loadMusicLibrary();
      });
    });
    byId('Delete').onclick = function () {
      var track = editingTrack;
      const current = publication
      var storage = window.BlogStorage.from('user-audio');
      var matchesStorage = function (candidate) { return audioLink(candidate.getPublicUrl(track.storage_path).data.publicUrl) === audioLink(track.audio_url); };
      if (!matchesStorage(storage)) storage = window.blogSupabase.storage.from('user-audio');
      if (!matchesStorage(storage)) { editMessage('此曲目的存储地址与当前配置不匹配，未删除文件。'); return; }
      var historyNote = storage.provider === 'github-pages' ? ' 音频会在部署后从站点下架，仓库历史仍会保留。' : ' 此操作不可撤销。';
      editOperation(async function () {
        editMessage('正在核对曲目…')
        let message = current ? '「' + trackTitle(track) + '」仍在公开歌单。本次只提交下线，部署后可再删除音频。'
          : '将删除「' + trackTitle(track) + '」及其音频。' + historyNote
        if (!current && studio) message += await studio.references(track.storage_path.split('/').pop(), track.id)
        editMessage('')
        if (!await confirmChange({
          title: current ? '先从播放器下线' : '删除音频',
          message, confirmText: current ? '提交下线' : '删除音频', danger: !current,
        })) return
        editMessage('正在核对发布版本…')
        var entry = await readMusicPublication(track);
        if (Boolean(entry) !== Boolean(current) || entry?.sha !== current?.sha) {
          publication = entry
          throw new Error('歌单已变化，本次未做修改。请核对发布状态后重试。')
        }
        if (entry) {
          await writeMusicPublication(track, entry, null);
          await updatePublicationStatus(track, false);
          editMessage('已提交下线。请等 Pages 部署后再次点击删除，本次保留音频。');
          return;
        }
        liveMusic = await readLiveMusic();
        if (liveMusic.has('library:' + track.id)) throw new Error('公开播放器仍有此曲目。等下线部署完成后，再删除文件。');
        var removed = await storage.remove([track.storage_path]);
        if (removed.error) throw removed.error;
        var { error } = await window.blogSupabase.from('music_library').delete()
          .eq('id', track.id).eq('user_id', adminProfile.id).select('id').single();
        if (error) throw new Error('音频已下架，但列表记录未能删除。请重试删除。');
        if (playingId === track.id) {
          playingId = null;
          player.pause();
          player.removeAttribute('src');
          player.load();
          byId('NowPlaying').hidden = true;
          if (navigator.mediaSession) navigator.mediaSession.metadata = null;
        }
        musicRows = musicRows.filter(function (row) { return row.id !== track.id; });
        editor.close();
        renderMusic();
        showToast('曲目已删除', 'success');
        await loadMusicLibrary();
      });
    };
  }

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

  async function showLimitedWorkspace() {
    if (getGhToken() && retryLoad.hidden) loadingText.textContent = '正在确认媒体管理权限…';
    try {
      if (await openRepositoryMedia()) return;
    } catch (error) {
      if (repositoryMode) return showError(error.message, 'adminMediaError');
      showError(error.message, 'repositoryAuthError');
    }
    show(unauthorized);
  }

  whenAuthReady(function () {
    loadingText.textContent = '正在验证登录状态…';
    (window.Auth ? window.Auth.user() : Promise.resolve(null)).then(async function (user) {
      if (!user) return showLimitedWorkspace();
      try {
        if (retryLoad.hidden) loadingText.textContent = '正在确认管理权限…';
        adminProfile = await Admin.profile();
        if (!adminProfile || adminProfile.role !== 'superadmin' || adminProfile.account_status !== 'active') {
          el('adminGateTitle').textContent='当前账号无完整管理权限'
          return showLimitedWorkspace();
        }
        var meta = user.user_metadata || {};
        var ghName = meta.user_name || meta.preferred_username || '';
        var name = ghName || adminProfile.github_username || adminProfile.display_name || user.email;
        var avatar = adminProfile.avatar_url || adminProfile.github_avatar_url || meta.avatar_url || '';
        var nameEl = document.getElementById('adminUserName');
        var emailEl = document.getElementById('adminUserEmail');
        if (nameEl) nameEl.textContent = name;
        if (emailEl) emailEl.textContent = user.email;
        if (avatar) {
          const avatarEl = new Image();
          avatarEl.alt = '';
          avatarEl.onload = () => document.querySelector('.desk-avatar').replaceChildren(avatarEl);
          window.BlogAvatar.set([avatarEl], user.id, avatar);
        }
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
              var tasks = files.map(queueMusicFile);
              var gitBlobs;
              var getGitBlobs = function () {
                return gitBlobs ||= window.GitHubMedia.list().then(function (entries) {
                  return new Map(entries.map(function (entry) { return [entry.url, entry.sha]; }));
                }).catch(function () { return new Map(); });
              };
              for (var task of tasks) await uploadMusicFile(task, getGitBlobs);
              await loadMusicLibrary();
            } finally {
              musicInput.value = '';
              musicUploadBtn.disabled = false;
            }
          });
        }

        startWorkspace()
      } catch (error) {
        el('adminGateTitle').textContent='后台加载失败，请重试'
        showError(errorText(error), 'repositoryAuthError');
        return showLimitedWorkspace();
      }
    }).catch(async function () {
      el('adminGateTitle').textContent='暂时无法验证登录状态'
      return showLimitedWorkspace();
    });
  });
})();
