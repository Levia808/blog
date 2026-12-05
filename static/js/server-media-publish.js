(function () {
  'use strict';
  const selectors = '[data-server-media]';
  if (!document.querySelector(selectors)) return;
  const formats = { 'image/webp': 'img', 'video/mp4': 'video', 'audio/mpeg': 'audio' };
  const dialog = document.createElement('dialog');
  dialog.className = 'server-media-dialog';
  dialog.setAttribute('aria-labelledby', 'server-media-title');
  dialog.innerHTML = '<div class="server-media-heading"><h2 id="server-media-title">公开媒体</h2><button type="button" data-close aria-label="关闭">×</button></div>' +
    '<p role="status" data-status></p><div data-preview></div><progress data-progress aria-label="公开发布进度" hidden></progress>' +
    '<div class="server-media-result" data-result hidden><label for="server-media-reference">文章引用</label><textarea id="server-media-reference" rows="3" readonly></textarea></div>' +
    '<div class="server-media-actions"><button type="button" data-choose hidden>打开服务器媒体库</button><button type="button" data-auth hidden>授权 GitHub</button>' +
    '<button type="button" data-publish hidden>确认公开发布</button><button type="button" data-copy hidden>复制文章引用</button></div>';
  document.body.append(dialog);
  const el = (name) => dialog.querySelector('[data-' + name + ']');
  const reference = dialog.querySelector('textarea');
  let popup, nonce, target, selected, objectUrl, busy = false;
  const say = (message) => { el('status').textContent = message; };
  function reset() {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    if (popup && !popup.closed) popup.close();
    selected = objectUrl = popup = nonce = null;
    el('preview').replaceChildren();
    ['auth','publish','copy','result','progress'].forEach((name) => { el(name).hidden = true; });
    el('choose').hidden = false;
  }
  function openPicker() {
    reset();
    nonce = crypto.randomUUID();
    const url = new URL(target);
    url.hash = new URLSearchParams({ parent:location.origin, pick:nonce }).toString();
    popup = window.open(url.href, '_blank');
    say(popup ? '请在新标签页上传或选择副本。选定后回到这里确认发布。' : '浏览器拦截了新标签页。允许弹窗后重试。');
  }
  document.addEventListener('click', (event) => {
    const button = event.target.closest(selectors);
    if (!button) return;
    target = button.dataset.serverMedia;
    dialog.showModal();
    openPicker();
  });
  el('choose').onclick = openPicker;
  el('close').onclick = () => { if (!busy) dialog.close(); };
  dialog.addEventListener('cancel', (event) => { if (busy) event.preventDefault(); });
  dialog.addEventListener('close', reset);
  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!dialog.open || busy || !popup || event.source !== popup || event.origin !== new URL(target).origin ||
        !data || data.type !== 'levia:media-picked' || data.nonce !== nonce || !(data.blob instanceof Blob) ||
        !formats[data.blob.type] || !data.blob.size || data.blob.size > 25 * 1024 * 1024 ||
        (data.poster && (!(data.poster instanceof Blob) || data.poster.type !== 'image/webp' || data.poster.size > 1024 * 1024))) return;
    popup.close(); popup = null;
    selected = data;
    objectUrl = URL.createObjectURL(data.blob);
    const preview = document.createElement(formats[data.blob.type]);
    preview.src = objectUrl; preview.controls = true; preview.playsInline = true; preview.preload = 'metadata';
    preview.alt = typeof data.name === 'string' ? data.name.slice(0,160) : '公开图片预览';
    el('preview').replaceChildren(preview);
    el('publish').hidden = false;
    say(`已选中 ${preview.alt} · ${(data.blob.size / 1024 / 1024).toFixed(2)} MiB${data.hdr ? ' · HDR' : ''}。确认后，此副本会进入公开 GitHub 仓库及 Pages；原件继续留在私有服务器。`);
  });
  el('auth').onclick = async () => {
    el('auth').disabled = true;
    try { await window.GitHubMedia.authorize(); el('auth').hidden = true; say('授权成功，请确认公开发布。'); }
    catch (error) { say(error.message); }
    finally { el('auth').disabled = false; }
  };
  el('publish').onclick = async () => {
    if (!selected || busy) return;
    busy = true;
    ['close','choose','publish','auth'].forEach((name) => { el(name).disabled = true; });
    const progress = el('progress');
    try {
      if (!await window.GitHubMedia.session()) { el('auth').hidden = false; say('请先授权 GitHub，再确认发布。'); return; }
      say('正在校验容量并提交公开副本…'); progress.removeAttribute('value'); progress.hidden = false;
      const {url,poster} = await window.GitHubMedia.publishServerCopy(selected.blob, ({loaded,total}) => { progress.max = total; progress.value = loaded; }, selected.poster);
      const type = formats[selected.blob.type];
      reference.value = type === 'img' ? '![图片说明](' + url + ')' : '{{< ' + type + ' src="' + url + '"' + (poster ? ' poster="' + poster + '"' : '') + ' >}}';
      el('result').hidden = el('copy').hidden = false; el('publish').hidden = true;
      say('已提交，等待 Pages 部署。复制引用并粘贴到文章的 Markdown 正文即可。');
      reference.focus(); reference.select();
    } catch (error) {
      if (error.status === 401 || error.status === 403) el('auth').hidden = false;
      say(error.message + ' 原件仍保存在服务器。');
    } finally {
      busy = false; progress.hidden = true;
      ['close','choose','publish','auth'].forEach((name) => { el(name).disabled = false; });
    }
  };
  el('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(reference.value); say('已复制文章引用。'); }
    catch (_) { reference.focus(); reference.select(); say('浏览器未允许自动复制，请手动复制选中的引用。'); }
  };
})();
