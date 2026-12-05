(function () {
  'use strict';
  const selectors = '[data-server-media]';
  if (!document.querySelector(selectors)) return;
  const formats = { 'image/webp': 'img', 'video/mp4': 'video', 'audio/mpeg': 'audio' };
  const dialog = document.createElement('dialog');
  dialog.className = 'server-media-dialog';
  dialog.setAttribute('aria-labelledby', 'server-media-title');
  dialog.innerHTML = '<div class="server-media-heading"><h2 id="server-media-title">公开媒体</h2><button type="button" data-close aria-label="关闭">×</button></div>' +
    '<p role="status" data-status></p><div data-preview></div><progress data-progress aria-label="媒体处理进度" hidden></progress><input type="file" data-photo accept="image/*,.heic,.heif" hidden>' +
    '<div class="server-media-result" data-result hidden><label for="server-media-reference">文章引用</label><textarea id="server-media-reference" rows="3" readonly></textarea></div>' +
    '<div class="server-media-actions"><button type="button" data-retry-photo hidden>通过私有媒体库重试</button><button type="button" data-local hidden>选择本机图片</button><button type="button" data-choose hidden>服务器媒体库 / 视频</button><button type="button" data-auth hidden>授权 GitHub</button>' +
    '<button type="button" data-publish hidden>确认公开发布</button><button type="button" data-copy hidden>复制文章引用</button></div>';
  document.body.append(dialog);
  const el = (name) => dialog.querySelector('[data-' + name + ']');
  const reference = dialog.querySelector('textarea');
  let popup, nonce, trigger, target, selected, objectUrl, context, transfer, retryPhoto, bridgeTimer, busy = false;
  const forMoment = () => trigger && trigger.dataset.serverMediaPurpose === 'moment';
  const contextReady = () => trigger.isConnected && !trigger.closest('[hidden]') &&
    trigger.dispatchEvent(new CustomEvent('server-media:before-publish', {bubbles:true, cancelable:true, detail:context}));
  const say = (message) => { el('status').textContent = message; };
  function reset() {
    if (transfer) transfer.abort();
    transfer = retryPhoto = null;
    clearTimeout(bridgeTimer);
    el('retry-photo').hidden = true;
    el('photo').value = '';
    el('local').disabled = el('choose').disabled = false;
    el('local').hidden = !forMoment();
    el('choose').textContent = forMoment() ? '服务器媒体库 / 视频' : '打开服务器媒体库';
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    if (popup && !popup.closed) popup.close();
    selected = objectUrl = popup = nonce = null;
    el('preview').replaceChildren();
    ['auth','publish','copy','result','progress'].forEach((name) => { el(name).hidden = true; });
    el('choose').hidden = false;
  }
  function openPicker(file) {
    reset();
    retryPhoto = file || null;
    nonce = crypto.randomUUID();
    const url = new URL(target);
    url.hash = new URLSearchParams({parent:location.origin, pick:nonce, ...(file ? {upload:'photo'} : {})}).toString();
    popup = window.open(url.href, '_blank');
    if (file) {
      el('retry-photo').hidden = false;
      if (popup) {
        say('正在连接私有媒体库，准备上传刚才选中的照片…');
        bridgeTimer = setTimeout(() => say('还未连上私有媒体库。请在 iPhone 上用有媒体库权限的账号连接 Tailscale，再点「通过私有媒体库重试」，不用重新选图。'), 8000);
        return;
      }
    }
    say(popup ? '请在新标签页上传或选择副本。选定后回到这里确认发布。' : '浏览器拦截了新标签页。允许弹窗后重试。');
  }
  document.addEventListener('click', (event) => {
    const button = event.target.closest(selectors);
    if (!button) return;
    trigger = button;
    target = button.dataset.serverMedia;
    context = {};
    if (forMoment() && !contextReady()) return;
    reset();
    dialog.showModal();
    if (forMoment() && button.dataset.serverMediaAction === 'photo') {
      say('从本机选择图片，先保存原件，再预览公开版。');
      el('photo').click();
    } else openPicker();
  });
  el('choose').onclick = () => openPicker();
  el('retry-photo').onclick = () => {
    if (retryPhoto && contextReady()) openPicker(retryPhoto);
  };
  el('local').onclick = () => el('photo').click();
  el('photo').onchange = async () => {
    const file = el('photo').files[0];
    if (!file || !forMoment() || transfer || busy || !contextReady()) return;
    reset();
    if (!file.size || file.size > 250 * 1024 * 1024) { say('请选择非空且不超过 250 MiB 的图片。'); return; }
    const job = transfer = new AbortController();
    const headers = {'X-Levia-Photo':'1'};
    const progress = el('progress');
    const timeout = setTimeout(() => job.abort(), 18 * 60 * 1000);
    el('local').disabled = el('choose').disabled = true;
    progress.hidden = false; progress.max = 1; progress.value = 0;
    say('正在把图片原件上传到私有服务器…');
    try {
      const url = new URL('/photo-upload', target);
      url.searchParams.set('name', file.name);
      const connectionError = () => Object.assign(new Error('当前页面没能连上私有媒体库。已保留选中的照片，可点「通过私有媒体库重试」。'), {retryInPicker:true});
      const receipt = await new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open('POST', url.href);
        request.timeout = 15 * 60 * 1000;
        request.setRequestHeader('X-Levia-Photo', '1');
        let connecting = true;
        const connectTimeout = setTimeout(() => request.abort(), 12000);
        request.onloadend = () => clearTimeout(connectTimeout);
        request.upload.onprogress = e => {
          if (!e.loaded) return;
          connecting = false; clearTimeout(connectTimeout);
          if (e.lengthComputable) progress.value = e.loaded / e.total;
        };
        request.onload = () => {
          if (request.status === 403) return reject(connectionError());
          if (![200,201].includes(request.status)) return reject(new Error(request.responseText || '上传失败，请重试。'));
          try { resolve(JSON.parse(request.responseText)); } catch (error) { reject(error); }
        };
        request.onerror = request.ontimeout = () => reject(connectionError());
        request.onabort = () => reject(connecting && !job.signal.aborted ? connectionError() : new Error('上传已取消。'));
        job.signal.addEventListener('abort', () => request.abort(), {once:true});
        request.send(file);
      });
      if (!/^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(receipt.receipt)) throw new Error('服务器未返回有效的上传凭据。');
      if (!receipt.queued) throw new Error('原件已保存，处理队列已满。稍后重选同一张图片即可重试，不会重复保存原件。');
      const read = path => fetch(new URL('/photo-' + path + '/' + receipt.receipt, target), {
        headers, signal:job.signal, cache:'no-store', credentials:'omit', redirect:'error'
      }).catch(() => { throw connectionError(); }).then(response => {
        if (!response.ok) throw new Error('原件已保存，暂时无法读取公开版。请重试或打开服务器媒体库。');
        return response;
      });
      say('原件已保存，正在生成公开预览…'); progress.removeAttribute('value');
      for (let attempt = 0; attempt < 120; attempt++) {
        const data = await (await read('status')).json();
        if (data.status === 'failed') throw new Error(data.reason || '原件已保存，无法生成公开版。');
        if (data.status === 'ready') {
          const blob = await (await read('copy')).blob();
          if (blob.type !== 'image/webp' || !blob.size || blob.size > 25 * 1024 * 1024) throw new Error('服务器未返回有效的公开图片。');
          if (transfer === job) {
            if (!contextReady()) throw new Error('原件已保存，但动态编辑已关闭或登录状态已变更。');
            previewCopy({blob, name:file.name});
          }
          return;
        }
        if (data.status !== 'pending') break;
        await new Promise(resolve => setTimeout(resolve, 1000));
        if (job.signal.aborted) break;
      }
      throw new Error('原件已保存，预览仍在处理。可稍后重选图片或从服务器媒体库继续。');
    } catch (error) {
      if (transfer === job) {
        if (error.retryInPicker && !job.signal.aborted) {
          retryPhoto = file;
          el('retry-photo').hidden = false;
        }
        say(job.signal.aborted ? '上传或处理超时，请重试。' : error.message);
      }
    } finally {
      clearTimeout(timeout);
      if (transfer === job) {
        transfer = null; progress.hidden = true;
        el('local').disabled = el('choose').disabled = false;
      }
    }
  };
  el('close').onclick = () => { if (!busy) dialog.close(); };
  dialog.addEventListener('cancel', (event) => { if (busy) event.preventDefault(); });
  dialog.addEventListener('close', reset);
  window.addEventListener('message', async (event) => {
    const data = event.data;
    if (!dialog.open || busy || !popup || event.source !== popup || event.origin !== new URL(target).origin ||
        !data || data.nonce !== nonce) return;
    if (data.type === 'levia:photo-ready' && retryPhoto && contextReady()) {
      clearTimeout(bridgeTimer);
      const child = popup, pick = nonce, file = retryPhoto;
      say('正在把选中的照片交给私有媒体库…');
      try {
        // A different origin cannot upload the original file handle granted by the system picker.
        const bytes = await file.arrayBuffer();
        if (popup !== child || nonce !== pick || child.closed || !contextReady()) return;
        child.postMessage({type:'levia:photo-upload', nonce:pick, name:file.name, bytes}, event.origin, [bytes]);
        say('照片正在私有媒体库上传和处理，完成后会回到这里预览。');
      } catch (_) {
        if (popup === child && nonce === pick) say('无法读取这张照片。请重新选图或在私有媒体库上传。');
      }
      return;
    }
    if (data.type === 'levia:photo-error' && retryPhoto) {
      if (typeof data.message === 'string') say(data.message.slice(0,240));
      return;
    }
    if (data.type !== 'levia:media-picked' || !(data.blob instanceof Blob) ||
        !formats[data.blob.type] || !data.blob.size || data.blob.size > 25 * 1024 * 1024 ||
        (data.poster && (!(data.poster instanceof Blob) || data.poster.type !== 'image/webp' || data.poster.size > 1024 * 1024))) return;
    if (forMoment() && data.blob.type === 'audio/mpeg') {
      say('动态附件支持图片和视频。请在服务器媒体库重新选择。');
      return;
    }
    if (forMoment() && !contextReady()) return;
    clearTimeout(bridgeTimer);
    popup.close(); popup = retryPhoto = null;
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
    say(`已选中 ${preview.alt} · ${(data.blob.size / 1024 / 1024).toFixed(2)} MiB${data.hdr ? ' · HDR' : ''}。确认后，此副本会进入公开 GitHub 仓库及 Pages；原件继续留在私有服务器。${forMoment() ? '以后从动态移除或设为私密，不会撤回已公开的副本。' : ''}`);
  }
  el('auth').onclick = async () => {
    el('auth').disabled = true;
    try { await window.GitHubMedia.authorize(); el('auth').hidden = true; say('授权成功，请确认公开发布。'); }
    catch (error) { say(error.message); }
    finally { el('auth').disabled = false; }
  };
  el('publish').onclick = async () => {
    if (!selected || busy) return;
    if (forMoment() && !contextReady()) { say('动态编辑已关闭或登录状态已变更。请回到动态重新添加。'); return; }
    busy = true;
    ['close','local','choose','retry-photo','publish','auth'].forEach((name) => { el(name).disabled = true; });
    const progress = el('progress');
    try {
      if (!await window.GitHubMedia.session()) { el('auth').hidden = false; say('请先授权 GitHub，再确认发布。'); return; }
      if (forMoment() && !contextReady()) { say('登录状态或动态编辑已变更，请重新打开。'); return; }
      say('正在校验容量并提交公开副本…'); progress.removeAttribute('value'); progress.hidden = false;
      const {url,poster} = await window.GitHubMedia.publishServerCopy(selected.blob, ({loaded,total}) => { progress.max = total; progress.value = loaded; }, selected.poster);
      const type = formats[selected.blob.type];
      if (forMoment()) {
        const origin = window.BLOG_PAGES_MEDIA_ORIGIN || 'https://blog-go3.pages.dev';
        const asset = new URL(url, origin);
        if (poster) asset.hash = 'poster=' + new URL(poster, origin).pathname.split('/').pop();
        if (!contextReady()) { say('副本已提交，但动态编辑已关闭。重新打开动态后可再次选用同一副本。'); return; }
        trigger.dispatchEvent(new CustomEvent('server-media:published', {bubbles:true, detail:{url:asset.href, blob:selected.blob}}));
        dialog.close();
        return;
      }
      reference.value = type === 'img' ? '![图片说明](' + url + ')' : '{{< ' + type + ' src="' + url + '"' + (poster ? ' poster="' + poster + '"' : '') + ' >}}';
      el('result').hidden = el('copy').hidden = false; el('publish').hidden = true;
      say('已提交，等待 Pages 部署。复制引用并粘贴到文章的 Markdown 正文即可。');
      reference.focus(); reference.select();
    } catch (error) {
      if (error.status === 401 || error.status === 403) el('auth').hidden = false;
      say(error.message + ' 原件仍保存在服务器。');
    } finally {
      busy = false; progress.hidden = true;
      ['close','local','choose','retry-photo','publish','auth'].forEach((name) => { el(name).disabled = false; });
    }
  };
  el('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(reference.value); say('已复制文章引用。'); }
    catch (_) { reference.focus(); reference.select(); say('浏览器未允许自动复制，请手动复制选中的引用。'); }
  };
})();
