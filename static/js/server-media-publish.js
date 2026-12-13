(function () {
  'use strict';
  const selectors = '[data-server-media]';
  if (!document.querySelector(selectors)) return;
  const formats = { 'image/png': 'img', 'image/webp': 'img', 'video/mp4': 'video', 'audio/mpeg': 'audio' };
  const dialog = document.createElement('dialog');
  dialog.className = 'server-media-dialog';
  dialog.setAttribute('aria-labelledby', 'server-media-title');
  const panel = document.createElement('div');
  panel.innerHTML = '<div class="server-media-heading"><h2 id="server-media-title">公开媒体</h2><button type="button" data-close aria-label="关闭">×</button></div>' +
    '<div class="server-media-content"><div data-preview></div><div class="server-media-detail"><p role="status" data-status></p><p data-note hidden></p><progress data-progress aria-label="媒体处理进度" hidden></progress></div></div>' +
    '<div class="server-media-result" data-result hidden><label for="server-media-reference">文章引用</label><textarea id="server-media-reference" rows="3" readonly></textarea></div>' +
    '<div class="server-media-actions"><button type="button" data-retry-photo hidden>通过私有媒体库处理</button><button type="button" data-backup hidden>备份下一张原图</button><button type="button" data-choose hidden>打开服务器媒体库</button><button type="button" data-auth hidden>授权 GitHub</button>' +
    '<button type="button" data-publish hidden>确认公开发布</button><button type="button" data-copy hidden>复制文章引用</button></div>';
  const photo = document.createElement('input');
  photo.type = 'file'; photo.accept = 'image/*,.heic,.heif'; photo.hidden = true;
  document.body.append(dialog, photo);
  const el = (name) => panel.querySelector('[data-' + name + ']');
  const reference = panel.querySelector('textarea');
  let popup, nonce, trigger, target, selected, objectUrl, context, photoIntent, localJob, privateJob, retryPhoto, bridgeTimer, busy = false;
  const forMoment = () => trigger && trigger.dataset.serverMediaPurpose === 'moment';
  const active = () => dialog.open || (panel.isConnected && !!panel.closest('[data-server-media-slot]'));
  const authorized = (button, detail) => !detail.invalid && button.isConnected && !button.closest('[hidden]') &&
    button.dispatchEvent(new CustomEvent('server-media:before-publish', {bubbles:true, cancelable:true, detail}));
  const contextReady = () => authorized(trigger, context);
  const say = (message) => { el('status').textContent = message; };
  const maxCopy = 25 * 1024 * 1024;
  let database;
  function originals(write, action) {
    if (!database) database = new Promise((resolve, reject) => {
      const request = indexedDB.open('levia-photo-originals', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('pending', {keyPath:['owner','id']}).createIndex('owner','owner');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch(error => { database = null; throw error; });
    return database.then(db => new Promise((resolve, reject) => {
      const tx = db.transaction('pending', write ? 'readwrite' : 'readonly');
      const request = action(tx.objectStore('pending'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    }));
  }
  function stopPicker() {
    clearTimeout(bridgeTimer);
    if (popup && !popup.closed) popup.close();
    popup = nonce = privateJob = null;
  }
  function reset() {
    stopPicker();
    localJob = retryPhoto = null;
    el('choose').disabled = el('backup').disabled = el('retry-photo').disabled = false;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    selected = objectUrl = null;
    el('preview').replaceChildren();
    el('status').textContent = '';
    el('note').textContent = '';
    delete panel.dataset.mediaPending;
    ['auth','publish','copy','result','progress','backup','retry-photo','note'].forEach((name) => { el(name).hidden = true; });
    el('choose').hidden = forMoment();
  }
  function closeMoment(restoreFocus = false) {
    if (!forMoment() || !context) return;
    context.invalid = true;
    if (busy) return;
    const focused = panel.contains(document.activeElement);
    reset();
    panel.remove();
    if (restoreFocus && focused && trigger.isConnected && !trigger.closest('[hidden]')) trigger.focus({preventScroll:true});
  }
  function openSurface(button, detail, slot) {
    trigger = button;
    target = button.dataset.serverMedia;
    context = detail;
    reset();
    el('close').setAttribute('aria-label', slot ? '关闭附件面板' : '关闭');
    el('publish').textContent = slot ? '公开并添加附件' : '确认公开发布';
    panel.className = slot ? 'server-media-inline' : '';
    if (slot) slot.append(panel);
    else {
      dialog.append(panel);
      dialog.showModal();
    }
  }
  async function showBackups(message) {
    const current = context, owner = current.owner;
    el('backup').hidden = true;
    say(message || '正在读取这台设备上的待备份照片…');
    try {
      const keys = await originals(false, store => store.index('owner').getAllKeys(owner));
      if (!active() || context !== current || !contextReady()) return;
      const backup = el('backup');
      say((message ? message + ' ' : '') + (keys.length ? `本设备有 ${keys.length} 张原件待备份。连接 Tailscale 后可上传。` : '本设备没有待备份的照片。'));
      backup.textContent = `备份下一张原图（${keys.length}）`;
      backup.disabled = false;
      backup.hidden = !keys.length;
      if (!backup.hidden && document.activeElement === trigger) backup.focus({preventScroll:true});
      backup.onclick = () => { if (contextReady()) openPicker({mode:'backup', key:keys[0]}); };
    } catch (_) {
      if (active() && context === current) say((message ? message + ' ' : '') + '无法读取本机待备份照片。请检查浏览器存储权限。');
    }
  }
  function openPicker(job) {
    stopPicker();
    privateJob = job;
    nonce = crypto.randomUUID();
    const url = new URL(target);
    url.hash = new URLSearchParams({parent:location.origin, pick:nonce, ...(job ? {upload:job.mode} : {})}).toString();
    popup = window.open(url.href, '_blank');
    if (!popup) { say('浏览器拦截了私有媒体库的新标签页，请允许后重试。'); return; }
    if (job) {
      const control = el(job.mode === 'backup' ? 'backup' : 'retry-photo');
      control.disabled = true;
      const recover = () => { control.disabled = false; };
      job.recover = recover;
      say('正在连接私有媒体库…');
      bridgeTimer = setTimeout(() => {
        recover();
        say('还未连上私有媒体库。请先连接 Tailscale，再点当前按钮重试。');
      }, 8000);
    } else say('请在新标签页上传或选择副本。选定后回到这里确认发布。');
  }
  document.addEventListener('click', (event) => {
    const button = event.target.closest(selectors);
    if (!button || busy || dialog.open) return;
    const detail = {};
    if (button.dataset.serverMediaPurpose !== 'moment') {
      openSurface(button, detail);
      openPicker();
      return;
    }
    if (!authorized(button, detail)) return;
    const editor = button.closest('.moments-composer, .moment-edit-panel');
    const slot = editor?.querySelector('[data-server-media-slot]');
    if (!slot) return;
    const action = button.dataset.serverMediaAction;
    if (action === 'photo') {
      photoIntent = {button, detail, slot};
      photo.value = '';
      photo.click();
    } else {
      if (slot.contains(panel) && panel.hasAttribute('data-media-pending')) {
        say('请先添加或移除当前预览，再打开媒体库或原件备份。');
        return;
      }
      openSurface(button, detail, slot);
      if (action === 'backup') showBackups();
      else openPicker();
    }
  });
  document.addEventListener('server-media:editor-closed', (event) => {
    if (photoIntent && event.target.contains(photoIntent.button)) photoIntent = null;
    if (forMoment() && event.target.contains(trigger)) closeMoment();
  });
  el('choose').onclick = () => { reset(); openPicker(); };
  el('retry-photo').onclick = () => {
    if (!retryPhoto || !contextReady()) return;
    const file = retryPhoto;
    reset();
    retryPhoto = file;
    panel.dataset.mediaPending = '';
    el('retry-photo').hidden = false;
    openPicker({mode:'photo', file});
  };
  async function makePhotoCopy(file) {
    const policy = window.MediaPolicy;
    // shortcut: unfamiliar and HDR containers stay on the private path until we can preserve their colour and animation.
    if (!policy || file.size > 32 * 1024 * 1024 || await policy.preserveOriginal(file)) return null;
    const source = URL.createObjectURL(file);
    const canvas = document.createElement('canvas');
    try {
      const image = new Image();
      image.src = source;
      await image.decode();
      [canvas.width, canvas.height] = policy.dimensions(image.naturalWidth, image.naturalHeight, 1920);
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      return await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.85));
    } finally {
      URL.revokeObjectURL(source);
      canvas.width = canvas.height = 0;
    }
  }
  photo.oncancel = () => { photoIntent = null; };
  photo.onchange = async () => {
    const file = photo.files[0], intent = photoIntent;
    photoIntent = null;
    if (!file || !intent || busy || dialog.open || !authorized(intent.button, intent.detail)) return;
    openSurface(intent.button, intent.detail, intent.slot);
    if (!file.size || file.size > 250 * 1024 * 1024) { say('请选择非空且不超过 250 MiB 的图片。'); return; }
    const job = localJob = {};
    panel.dataset.mediaPending = '';
    el('progress').removeAttribute('value');
    el('progress').hidden = false;
    say('正在生成公开预览…');
    let blob;
    try { blob = await makePhotoCopy(file); } catch (_) {}
    if (!active() || localJob !== job) return;
    localJob = null;
    el('progress').hidden = true;
    if (!contextReady()) { say('登录状态或动态编辑已变更，请重新打开。'); return; }
    if (blob && /^image\/(webp|png)$/.test(blob.type) && blob.size && blob.size <= maxCopy) {
      previewCopy({blob, name:file.name, original:file});
    } else {
      retryPhoto = file;
      el('retry-photo').hidden = false;
      if (document.activeElement === trigger) el('retry-photo').focus({preventScroll:true});
      say('这张照片无法在本机安全生成公开副本。HDR、HEIC 和动图可连接 Tailscale 后交给私有媒体库，保留原件。');
    }
  };
  el('close').onclick = () => { if (!busy) forMoment() ? closeMoment(true) : dialog.close(); };
  dialog.addEventListener('cancel', (event) => { if (busy) event.preventDefault(); });
  dialog.addEventListener('close', () => { if (!dialog.open && !forMoment()) reset(); });
  window.addEventListener('message', async (event) => {
    const data = event.data;
    if (!active() || busy || !popup || event.source !== popup || event.origin !== new URL(target).origin ||
        !data || data.nonce !== nonce) return;
    if (data.type === 'levia:photo-ready' && privateJob && !privateJob.sent && contextReady()) {
      const child = popup, pick = nonce, job = privateJob;
      // Only send a locally retained original to the authenticated private tab, never to the publication endpoint.
      job.sent = true;
      clearTimeout(bridgeTimer);
      try {
        const original = job.key ? await originals(false, store => store.get(job.key)) : {name:job.file.name, bytes:await job.file.arrayBuffer()};
        if (!original?.bytes) throw new Error();
        const {name, bytes} = original;
        if (!active() || popup !== child || nonce !== pick || child.closed || !contextReady()) return;
        child.postMessage({type:'levia:photo-upload', nonce:pick, name, bytes}, event.origin, [bytes]);
        say(job.key ? '正在把原件备份到北京服务器…' : '正在把照片交给私有媒体库处理…');
        bridgeTimer = setTimeout(() => {
          job.recover();
          say('还未收到服务器确认，可再次尝试。');
        }, 16 * 60 * 1000);
      } catch (_) {
        if (popup === child && nonce === pick) { job.recover(); say('无法读取这张照片。可重试或在私有媒体库重新选择。'); }
      }
      return;
    }
    if (data.type === 'levia:photo-saved' && privateJob?.key && privateJob.sent) {
      const key = privateJob.key, current = context;
      stopPicker();
      try {
        await originals(true, store => store.delete(key));
        if (active() && context === current) showBackups('原件已备份到北京服务器。');
      } catch (_) {
        if (active() && context === current) showBackups('服务器已收到原件，但本机记录未更新，可以安全重试。');
      }
      return;
    }
    if (data.type === 'levia:photo-error' && privateJob) {
      clearTimeout(bridgeTimer);
      privateJob.recover();
      if (typeof data.message === 'string') say(data.message.slice(0,240));
      return;
    }
    if (privateJob?.key) return;
    if (data.type !== 'levia:media-picked' || !(data.blob instanceof Blob) ||
        !formats[data.blob.type] || !data.blob.size || data.blob.size > maxCopy ||
        (data.poster && (!(data.poster instanceof Blob) || data.poster.type !== 'image/webp' || data.poster.size > 1024 * 1024))) return;
    if (forMoment() && data.blob.type === 'audio/mpeg') {
      say('动态附件支持图片和视频。请在服务器媒体库重新选择。');
      return;
    }
    if (forMoment() && !contextReady()) return;
    stopPicker(); retryPhoto = null;
    el('retry-photo').hidden = true;
    previewCopy(data);
  });
  function previewCopy(data) {
    selected = data;
    objectUrl = URL.createObjectURL(data.blob);
    const preview = document.createElement(formats[data.blob.type]);
    preview.src = objectUrl; preview.controls = true; preview.playsInline = true; preview.preload = 'metadata';
    preview.alt = typeof data.name === 'string' ? data.name.slice(0,160) : '公开图片预览';
    el('preview').replaceChildren(preview);
    el('publish').hidden = false;
    const size = data.blob.size < 1024 * 1024 ? `${Math.ceil(data.blob.size / 1024)} KiB` : `${(data.blob.size / 1024 / 1024).toFixed(2)} MiB`;
    if (forMoment()) {
      panel.dataset.mediaPending = '';
      el('close').setAttribute('aria-label', '移除待上传附件');
    }
    say(`${preview.alt} · ${size}${data.hdr ? ' · HDR' : ''}`);
    const note = el('note');
    note.textContent = '副本将公开到 Pages 和 GitHub，移除附件不会撤回公开副本。' +
      (data.original ? '原图暂存在本机，可稍后备份。' : '原件留在私有服务器。');
    note.hidden = false;
    if (forMoment() && document.activeElement === trigger) el('publish').focus({preventScroll:true});
  }
  el('auth').onclick = async () => {
    const current = context;
    el('auth').disabled = true;
    try {
      await window.GitHubMedia.authorize();
      if (active() && context === current) { el('auth').hidden = true; say('授权成功，可以继续添加附件。'); }
    } catch (error) { if (active() && context === current) say(error.message); }
    finally { el('auth').disabled = false; }
  };
  el('publish').onclick = async () => {
    if (!selected || busy) return;
    if (forMoment() && !contextReady()) { say('动态编辑已关闭或登录状态已变更。请回到动态重新添加。'); return; }
    busy = true;
    ['close','choose','retry-photo','backup','publish','auth'].forEach((name) => { el(name).disabled = true; });
    const progress = el('progress');
    let added = false;
    try {
      if (!await window.GitHubMedia.session()) { el('auth').hidden = false; say('请先授权 GitHub，再确认发布。'); return; }
      if (forMoment() && !contextReady()) { say('登录状态或动态编辑已变更，请重新打开。'); return; }
      if (selected.original && !selected.queued) {
        try {
          say('正在本机暂存原图…'); progress.removeAttribute('value'); progress.hidden = false;
          // WebKit can deny IndexedDB access to the system picker's file handle after cloning.
          const bytes = await selected.original.arrayBuffer();
          const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
          const id = Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
          await originals(true, store => store.put({owner:context.owner, id, name:selected.original.name, bytes}));
          selected.queued = true;
        } catch (_) {
          retryPhoto = selected.original;
          el('retry-photo').hidden = false;
          say('无法在这台设备暂存原件，未公开。请允许浏览器存储，或用私有媒体库上传。');
          return;
        }
      }
      if (forMoment() && !contextReady()) { say('登录状态或动态编辑已变更，请重新打开。'); return; }
      say('正在校验容量并提交公开副本…'); progress.removeAttribute('value'); progress.hidden = false;
      const {url,poster} = await window.GitHubMedia.publishServerCopy(selected.blob, ({loaded,total}) => { progress.max = total; progress.value = loaded; }, selected.poster, forMoment() ? () => {
        if (!contextReady()) throw new Error('登录状态或动态编辑已变更，请重新打开。');
      } : undefined);
      const type = formats[selected.blob.type];
      if (forMoment()) {
        const origin = window.BLOG_PAGES_MEDIA_ORIGIN || 'https://blog-go3.pages.dev';
        const asset = new URL(url, origin);
        if (poster) asset.hash = 'poster=' + new URL(poster, origin).pathname.split('/').pop();
        if (!contextReady()) { say('副本已提交，但动态编辑已关闭。重新打开动态后可再次选用同一副本。'); return; }
        trigger.dispatchEvent(new CustomEvent('server-media:published', {bubbles:true, detail:{url:asset.href, blob:selected.blob, originalQueued:!!selected.queued}}));
        added = true;
        return;
      }
      reference.value = type === 'img' ? '![图片说明](' + url + ')' : '{{< ' + type + ' src="' + url + '"' + (poster ? ' poster="' + poster + '"' : '') + ' >}}';
      el('result').hidden = el('copy').hidden = false; el('publish').hidden = true;
      const event = new CustomEvent('server-media:published', {bubbles:true, cancelable:true, detail:{type,url,poster,reference:reference.value}});
      const inserted = !trigger.dispatchEvent(event);
      say(inserted ? '已插入文章，公开副本等待 Pages 部署。' : '已提交，等待 Pages 部署。复制引用并粘贴到文章的 Markdown 正文即可。');
      reference.focus(); reference.select();
    } catch (error) {
      if (error.status === 401 || error.status === 403) el('auth').hidden = false;
      say(error.message + (selected.queued ? ' 原件仍在本设备的待备份队列。' : selected.original ? '' : ' 原件仍保存在服务器。'));
    } finally {
      busy = false; progress.hidden = true;
      if (forMoment() && (added || context.invalid)) closeMoment(added);
      ['close','choose','retry-photo','backup','publish','auth'].forEach((name) => { el(name).disabled = false; });
    }
  };
  el('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(reference.value); say('已复制文章引用。'); }
    catch (_) { reference.focus(); reference.select(); say('浏览器未允许自动复制，请手动复制选中的引用。'); }
  };
})();
