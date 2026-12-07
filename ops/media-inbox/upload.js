'use strict';
const $ = (id) => document.getElementById(id);
const bridge = new URLSearchParams(location.hash.slice(1));
const origin = bridge.get('parent');
const nonce = bridge.get('pick');
const linked = Boolean(opener && ['https://l3via.cc.cd', 'https://blog-go3.pages.dev'].includes(origin) && /^[0-9a-f-]{36}$/.test(nonce || ''));
const backupOnly = linked && bridge.get('upload') === 'backup';
const bridgePhoto = linked && (bridge.get('upload') === 'photo' || backupOnly);
let selection, timer;
const send = (type, data = {}) => opener.postMessage({type, nonce, ...data}, origin);
const reportPhotoError = (message) => {
  $('upload-status').textContent = message;
  if (opener && !opener.closed) send('levia:photo-error', {message});
};
const label = (entry) => entry.slice(66);
const endpoint = (url, entry) => url + '?entry=' + encodeURIComponent(entry);

function rowFor(entry) {
  const existing = Array.from($('recent').querySelectorAll('[data-entry]')).find(btn => btn.dataset.entry === entry);
  if (existing) return existing.closest('li');
  const row = document.createElement('li');
  const details = document.createElement('div');
  const link = document.createElement('a'); link.href = '/file/' + encodeURIComponent(entry); link.textContent = label(entry);
  const note = document.createElement('small'); note.textContent = '私有原件';
  details.append(link, note);
  const button = document.createElement('button'); button.type = 'button'; button.dataset.entry = entry; button.textContent = '查看公开版';
  row.append(details, button);
  $('recent').prepend(row);
  if ($('recent').lastElementChild.textContent === '暂无上传') $('recent').lastElementChild.remove();
  return row;
}

function upload(file, progress) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', '/upload?name=' + encodeURIComponent(file.name));
    request.timeout = 15 * 60 * 1000;
    request.upload.onprogress = (e) => { if (e.lengthComputable) progress.value = e.loaded / e.total; };
    request.onload = () => {
      if (request.status !== 200 && request.status !== 201) return reject(new Error(request.responseText || '上传失败。'));
      try { resolve(JSON.parse(request.responseText)); }
      catch (_) { reject(new Error('服务器返回了无法识别的结果，请刷新列表确认。')); }
    };
    request.onerror = request.ontimeout = () => reject(new Error('连接中断，请重试。'));
    request.send(file);
  });
}

$('upload').addEventListener('submit', (event) => {
  event.preventDefault();
  uploadFiles(Array.from($('asset').files));
});
async function uploadFiles(files, returnPhoto = false) {
  $('transfers').replaceChildren(); $('transfers').hidden = false;
  $('submit').disabled = $('asset').disabled = true;
  let entry, ok = 0;
  for (const file of files) {
    const row = document.createElement('li'); const text = document.createElement('div'); text.textContent = file.name;
    const progress = document.createElement('progress'); progress.max = 1; progress.value = 0; progress.setAttribute('aria-label', file.name + ' 上传进度');
    const state = document.createElement('small'); state.textContent = '正在上传…';
    row.append(text, progress, state); $('transfers').append(row);
    try {
      if (file.size > 250 * 1024 * 1024) throw new Error('超过 250 MiB。');
      const saved = await upload(file, progress);
      if (typeof saved?.entry !== 'string' || !/^[a-f0-9]{64}--[^/]+$/.test(saved.entry)) throw new Error('未收到有效的服务器保存回执，请重试。');
      entry = saved.entry; ok++; progress.value = 1;
      if (returnPhoto && backupOnly) send('levia:photo-saved');
      rowFor(entry); state.textContent = saved.duplicate ? '内容相同，已使用先前原件。' : saved.queued ? '原件已保存，正在准备公开版。' : '原件已保存，稍后可手动生成。';
    } catch (error) {
      state.textContent = error.message;
      if (returnPhoto) reportPhotoError(error.message);
    }
  }
  $('asset').value = ''; $('submit').disabled = $('asset').disabled = false;
  if (ok || !returnPhoto) $('upload-status').textContent = '已保存 ' + ok + ' / ' + files.length + ' 项。';
  if (entry && !(returnPhoto && backupOnly)) select(entry, returnPhoto);
}

$('recent').addEventListener('click', (e) => { if (e.target.dataset.entry) select(e.target.dataset.entry); });
function select(entry, returnPhoto) {
  clearTimeout(timer);
  selection = {entry, returnPhoto};
  $('preview').hidden = false; $('preview-title').textContent = '公开版预览 · ' + label(entry);
  $('preview-title').focus(); $('preview-media').replaceChildren();
  $('preview-status').textContent = '正在读取…'; $('prepare').hidden = $('select').hidden = true;
  refresh(selection);
}

async function refresh(pick) {
  try {
    const response = await fetch(endpoint('/status', pick.entry));
    if (!response.ok) throw new Error('读取失败，请重新选择。');
    const info = await response.json();
    if (selection !== pick) return;
    if (info.status === 'pending') {
      $('preview-status').textContent = '服务器正在准备公开副本…'; timer = setTimeout(() => refresh(pick), 2200); return;
    }
    if (info.status !== 'ready') {
      $('preview-status').textContent = info.reason || '还没有公开副本。';
      if (pick.returnPhoto) reportPhotoError(info.reason || '原件已保存。请在私有媒体库点击「生成公开版」。');
      $('prepare').textContent = info.status === 'idle' ? '生成公开版' : '重新生成'; $('prepare').hidden = false; return;
    }
    pick.info = info;
    pick.url = '/copy/' + pick.entry.slice(0,64);
    const element = document.createElement(info.mime.split('/')[0] === 'image' ? 'img' : info.mime.split('/')[0]);
    element.src = pick.url; element.alt = label(pick.entry); element.controls = true; element.preload = 'metadata';
    if (element.tagName === 'VIDEO') {
      element.playsInline = true;
      if (info.poster) element.poster = '/poster/' + pick.entry.slice(0,64);
    }
    $('preview-media').replaceChildren(element);
    $('preview-status').textContent = `${(info.size / 1024 / 1024).toFixed(2)} MiB · ${info.hdr ? 'HDR · ' : ''}${linked ? '选用后返回博客后台确认发布。' : '要发布，请从博客后台的媒体库打开此页。'}`;
    $('select').hidden = !linked;
    if (pick.returnPhoto && info.mime === 'image/webp') returnCopy(pick);
  } catch (error) { if (selection === pick) {
    $('preview-status').textContent = error.message;
    if (pick.returnPhoto) reportPhotoError(error.message);
  } }
}

$('prepare').onclick = async () => {
  const pick = selection;
  $('prepare').disabled = true;
  try {
    const response = await fetch(endpoint('/prepare', pick.entry), {method:'POST'});
    if (!response.ok) throw new Error(await response.text());
    if (pick === selection) { $('prepare').hidden = true; refresh(pick); }
  } catch (error) { if (pick === selection) $('preview-status').textContent = error.message; }
  finally { $('prepare').disabled = false; }
};
$('select').onclick = () => returnCopy(selection);
async function returnCopy(pick) {
  $('select').disabled = true;
  try {
    const response = await fetch(pick.url);
    if (!response.ok || response.headers.get('Content-Type') !== pick.info.mime) throw new Error('公开副本无法读取。');
    const blob = await response.blob();
    if (blob.size !== pick.info.size || opener.closed) throw new Error('请回到博客后台，重新打开媒体选择。');
    let poster;
    if (pick.info.poster) {
      const thumb = await fetch('/poster/' + pick.entry.slice(0,64));
      if (!thumb.ok || thumb.headers.get('Content-Type') !== 'image/webp') throw new Error('视频封面无法读取。');
      poster = await thumb.blob();
    }
    if (selection !== pick) return;
    send('levia:media-picked', {blob, poster, name:label(pick.entry), hdr:pick.info.hdr});
    $('preview-status').textContent = '已发送选中的副本；请返回博客后台确认发布。';
    opener.focus();
  } catch (error) {
    if (pick === selection) {
      $('preview-status').textContent = error.message;
      if (pick.returnPhoto) reportPhotoError(error.message);
    }
  } finally { $('select').disabled = false; }
}

if (bridgePhoto) {
  let received = false;
  window.addEventListener('message', (event) => {
    const data = event.data;
    if (received || event.source !== opener || event.origin !== origin || !data || data.nonce !== nonce || data.type !== 'levia:photo-upload') return;
    const {name, bytes} = data;
    if (!(bytes instanceof ArrayBuffer) || !bytes.byteLength || bytes.byteLength > 250 * 1024 * 1024 ||
        typeof name !== 'string' || !/^[^/\\\x00-\x1f\x7f]{1,160}\.(?:jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i.test(name)) {
      reportPhotoError('请选择不超过 250 MiB 的兼容图片。');
      return;
    }
    received = true;
    history.replaceState(null, '', location.pathname + location.search);
    uploadFiles([new File([bytes], name)], true);
  });
  $('upload-status').textContent = '正在接收在博客选中的照片…';
  send('levia:photo-ready');
}
