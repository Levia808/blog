const songId = /^\d{1,16}$/;
const libraryId = /^library:[\da-f-]{36}$/i;
const coverData = /^data:image\/(jpeg|png|webp);base64,[a-z0-9+/]+=*$/i;
const coverFile = /^\/music-covers\/[a-f0-9]{64}\.(jpeg|png|webp|gif|avif|bmp)$/i;
const isLibrary = track => libraryId.test(track.id);
const clock = seconds => seconds ? Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') : '';

function seconds(value) {
  if (!value) return 0;
  const match = /^(\d{1,4}):([0-5]\d)$/.exec(value.replace('：', ':'));
  return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
}

function validate(album) {
  if (!album.title.trim() || !album.artist.trim()) return '请填写名称和歌手。';
  if (!Number.isInteger(album.year) || album.year < 1800 || album.year > 2200) return '请填写正确的发行年份。';
  if (album.id && !songId.test(album.id)) return '网易云专辑 ID 只能填写数字。';
  if (album.cover && !coverData.test(album.cover) && !coverFile.test(album.cover)) return '请重新选择有效的封面。';
  if (!album.tracks.length) return '请至少添加一首曲目。';
  if (album.kind === 'single' && album.tracks.length !== 1) return '单曲只保留一首歌，多首请改为专辑。';
  const ids = new Set();
  for (const [i, track] of album.tracks.entries()) {
    const prefix = '第 ' + (i + 1) + ' 首曲目';
    if (!track.name.trim() || !track.artist.trim()) return prefix + '需要曲名和歌手。';
    if (!isLibrary(track) && !songId.test(track.id)) return prefix + '需要有效的网易云单曲 ID。';
    if (ids.has(track.id)) return prefix + '已在这张唱片中。';
    if (!Number.isInteger(track.seconds) || track.seconds < 0) return prefix + '的时长请按分秒填写，如 3:56。';
    ids.add(track.id);
  }
}

async function resizeCover(file) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) {
    throw new Error('请选择 12 MB 以内的 JPG、PNG 或 WebP 图片。');
  }
  const image = await createImageBitmap(file);
  try {
    const edge = Math.min(image.width, image.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.min(640, edge);
    canvas.getContext('2d').drawImage(image, (image.width-edge)/2, (image.height-edge)/2, edge, edge, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', .82);
  } finally {
    image.close();
  }
}

export function mount(panel, api) {
  const $ = selector => panel.querySelector(selector);
  const ui = id => $('#record' + id);
  const covers = JSON.parse(ui('Covers').textContent);
  const fallback = ui('Art').src;
  const workspace = ui('Workspace');
  const error = $('#perceptionError');
  let albums = [], current, first, sha, dirty = false, busy = false;
  let library = [];

  function message(text) { ui('Status').textContent = text; }
  function problem(text = '') {
    error.textContent = text;
    error.hidden = !text;
    if (text) error.scrollIntoView({block:'nearest'});
  }
  function lock(value) {
    busy = value;
    workspace.disabled = value || !sha;
    ui('Save').disabled = ui('SaveBottom').disabled = value || !dirty || !sha;
    ui('Reload').disabled = ui('Auth').disabled = value;
  }
  function changed() {
    dirty = true;
    ui('Save').disabled = ui('SaveBottom').disabled = busy;
    message('有未发布的修改。保存后将自动重新构建博客。');
  }
  function art(album) { return album.cover || covers[album.asset] || fallback; }

  function list() {
    const query = ui('Query').value.trim().toLowerCase();
    const shown = albums.filter(a => !a.hidden);
    ui('Count').textContent = shown.length + ' 张公开 · ' + shown.reduce((n, a) => n + a.tracks.length, 0) + ' 首选曲';
    const nodes = [];
    for (const album of albums) {
      if (query && ![album.title, album.artist, ...album.tracks.map(t => t.name + ' ' + t.artist)].join(' ').toLowerCase().includes(query)) continue;
      const item = document.createElement('button');
      item.type = 'button';
      if (album === current) item.setAttribute('aria-current', 'true');
      const image = new Image();
      image.alt = '';
      image.loading = 'lazy';
      image.src = art(album);
      const content = document.createElement('span');
      const title = document.createElement('strong');
      title.textContent = album.title || '未命名';
      const meta = document.createElement('small');
      meta.textContent = [album.hidden ? '隐藏' : album === first ? '首张' : '', album.kind === 'single' ? '单曲' : album.year, album.artist].filter(Boolean).join(' · ');
      content.append(title, meta);
      item.append(image, content);
      item.onclick = () => {
        current = album;
        render();
        $('#recordList [aria-current]')?.focus({preventScroll:true});
        if (ui('Editor').getBoundingClientRect().top < 0) ui('Editor').scrollIntoView({block:'start'});
      };
      nodes.push(item);
    }
    ui('List').replaceChildren(...nodes);
    if (query && !nodes.length) ui('List').textContent = '没有匹配的唱片';
  }

  function tracks() {
    const drawings = current.tracks.map((track, i) => {
      const row = ui('TrackTemplate').content.firstElementChild.cloneNode(true);
      row.querySelector('strong').textContent = String(i + 1).padStart(2, '0') + (isLibrary(track) ? ' · 音乐库' : ' · 网易云');
      row.querySelectorAll('[data-track]').forEach(input => {
        const key = input.dataset.track;
        if (key === 'id' && isLibrary(track)) {
          input.parentElement.remove();
          return;
        }
        input.value = key === 'seconds' ? track.invalidTime ?? clock(track.seconds) : track[key];
        input.oninput = () => {
          if (key === 'seconds') {
            track.seconds = seconds(input.value.trim());
            if (Number.isNaN(track.seconds)) track.invalidTime = input.value;
            else delete track.invalidTime;
          } else track[key] = input.value;
          changed();
        };
      });
      row.querySelectorAll('[data-track-action]').forEach(button => {
        const action = button.dataset.trackAction;
        const next = i + (action === 'up' ? -1 : 1);
        button.disabled = action !== 'remove' && !current.tracks[next];
        button.onclick = () => {
          if (action === 'remove') current.tracks.splice(i, 1);
          else [current.tracks[i], current.tracks[next]] = [current.tracks[next], track];
          changed();
          tracks();
          list();
        };
      });
      return row;
    });
    ui('Tracks').replaceChildren(...drawings);
    const full = current.kind === 'single' && current.tracks.length > 0;
    ui('Manual').disabled = ui('Import').disabled = full;
    ui('AddLibrary').disabled = full || !library.length;
  }

  function render() {
    list();
    ui('Editor').hidden = !current;
    ui('Empty').hidden = Boolean(current);
    if (!current) return;
    ui('Art').src = art(current);
    ui('Visible').checked = !current.hidden;
    ui('Start').disabled = current === first || current.hidden;
    ui('Start').textContent = current === first ? '当前首张' : '设为首张';
    panel.querySelectorAll('[data-move]').forEach(button => {
      button.disabled = !albums[albums.indexOf(current) + Number(button.dataset.move)];
    });
    panel.querySelectorAll('[data-field]').forEach(input => { input.value = current[input.dataset.field] ?? ''; });
    ui('Song').value = '';
    tracks();
  }

  function revealSelection() {
    const item = $('#recordList [aria-current]');
    if (!item) return;
    const area = ui('List').getBoundingClientRect();
    const box = item.getBoundingClientRect();
    if (box.top < area.top || box.bottom > area.bottom) ui('List').scrollTop += box.top - area.top;
  }

  function updateCollection() {
    if (!first || first.hidden || !albums.includes(first)) first = albums.find(album => !album.hidden);
    ui('Query').value = '';
    changed();
    render();
    revealSelection();
  }

  ui('Query').oninput = list;
  panel.querySelectorAll('[data-field]').forEach(input => {
    input.oninput = () => {
      const key = input.dataset.field;
      current[key] = key === 'year' ? Number(input.value) : input.value;
      if (key === 'kind') tracks();
      if (['title','artist','year','kind'].includes(key)) list();
      changed();
    };
  });
  panel.querySelectorAll('[data-new]').forEach(button => {
    button.onclick = () => {
      current = {kind:button.dataset.new, title:'', artist:'', year:new Date().getFullYear(), id:'', caption:'', note:'', detail:'', tracks:[]};
      albums.push(current);
      updateCollection();
      $('[data-field="title"]').focus();
    };
  });
  panel.querySelectorAll('[data-move]').forEach(button => {
    button.onclick = () => {
      const i = albums.indexOf(current);
      const next = i + Number(button.dataset.move);
      [albums[i], albums[next]] = [albums[next], current];
      updateCollection();
    };
  });
  ui('Visible').onchange = () => { current.hidden = !ui('Visible').checked; updateCollection(); };
  ui('Start').onclick = () => { first = current; updateCollection(); };
  ui('Delete').onclick = () => {
    if (!confirm('从感知页删除「' + (current.title || '未命名') + '」及其曲目？音乐库中的原文件会保留。')) return;
    const i = albums.indexOf(current);
    albums.splice(i, 1);
    current = albums[i] || albums.at(-1);
    updateCollection();
  };
  ui('Choose').onclick = () => ui('Image').click();
  ui('Image').onchange = async () => {
    const file = ui('Image').files[0];
    if (!file) return;
    lock(true);
    problem();
    try {
      current.cover = await resizeCover(file);
      changed();
      ui('Art').src = current.cover;
      list();
    } catch (e) { problem(e.message); }
    finally { ui('Image').value = ''; lock(false); }
  };

  function addTrack(source) {
    if (source.id && current.tracks.some(t => t.id === String(source.id))) return problem('这首歌已在当前唱片中。');
    problem();
    const single = current.kind === 'single';
    if (!current.title) current.title = (single ? source.name : source.album) || source.name || '';
    if (!current.artist) current.artist = source.artist || '';
    if (!current.cover && !current.asset && (coverData.test(source.cover) || coverFile.test(source.cover))) current.cover = source.cover;
    current.tracks.push({id:String(source.id || ''), name:source.name || '', artist:source.artist || current.artist, seconds:0});
    changed();
    render();
    if (!source.name) $('#recordTracks .record-track:last-child input').focus();
  }
  ui('Manual').onclick = () => addTrack({});
  ui('AddLibrary').onclick = () => {
    const source = library.find(track => track.id === ui('Library').value);
    if (source) addTrack(source);
  };
  ui('Import').onclick = async () => {
    const raw = ui('Song').value.trim();
    const url = raw.match(/https?:\/\/[^\s]+/i)?.[0];
    if (!songId.test(raw) && !url) return problem('请粘贴网易云单曲链接或填写数字 ID。');
    lock(true);
    problem();
    ui('Import').textContent = '读取中…';
    try {
      const result = await api.playerProxyGet('/api/netease/song', url ? {url} : {id:raw});
      if (!result.track?.name || !songId.test(result.track.id)) throw new Error('没有找到这首歌。');
      addTrack(result.track);
    } catch (e) { problem('导入失败，可手动添加。' + e.message); }
    finally { ui('Import').textContent = '导入单曲'; lock(false); }
  };

  async function loadLibrary() {
    const select = ui('Library');
    try {
      const response = await fetch('/published-music.json', {cache:'no-store', signal:AbortSignal.timeout(12000)});
      if (!response.ok) throw new Error();
      library = (await response.json()).filter(isLibrary);
      select.replaceChildren(...library.map(t => new Option(t.name + ' · ' + t.artist, t.id)));
      if (!library.length) select.add(new Option('暂无已公开的音乐', ''));
    } catch {
      select.replaceChildren(new Option('音乐库读取失败，请重新加载', ''));
    }
    if (current) ui('AddLibrary').disabled = !library.length || (current.kind === 'single' && current.tracks.length > 0);
  }

  async function load() {
    if (dirty && !confirm('重新加载将舍弃尚未发布的修改，继续吗？')) return;
    problem();
    lock(true);
    message('正在读取唱片…');
    try {
      const file = await api.ghFetch(api.path, {cache:'no-store'});
      const data = JSON.parse(api.base64Decode(file.content));
      if (!file.sha || !Array.isArray(data.albums) || data.albums.some(a => !Array.isArray(a.tracks))) throw new Error('唱片数据格式不正确。');
      albums = data.albums;
      sha = file.sha;
      first = albums[data.startIndex];
      if (!first || first.hidden) first = albums.find(album => !album.hidden);
      current = first || albums[0];
      ui('Playlist').value = data.playlist || '';
      ui('Query').value = '';
      dirty = false;
      render();
      workspace.hidden = false;
      revealSelection();
      message(api.getGhToken() ? '已读取仓库版本。' : '保存前请先授权 GitHub。');
      loadLibrary();
    } catch (e) {
      message('未能读取仓库版本。');
      problem(api.getGhToken() ? e.message : '请点击「GitHub 授权」后重新加载。');
    } finally { lock(false); }
  }

  ui('Playlist').oninput = changed;
  ui('Reload').onclick = load;
  ui('Auth').onclick = async () => {
    lock(true);
    try {
      await window.GitHubMedia.authorize();
      api.updateGhAuthStatus();
      problem();
      if (!dirty) await load();
      else message('已授权，可保存当前修改。');
    } catch (e) { problem(e.message); }
    finally { lock(false); }
  };
  ui('Save').onclick = ui('SaveBottom').onclick = async () => {
    if (!dirty || busy || !sha) return;
    if (!api.getGhToken()) return problem('请先授权 GitHub，当前修改会保留。');
    for (const album of albums) {
      const issue = validate(album);
      if (!issue) continue;
      current = album;
      ui('Query').value = '';
      render();
      return problem((album.title || '未命名') + ' · ' + issue);
    }
    const playlist = ui('Playlist').value.trim();
    if (playlist && !songId.test(playlist)) return problem('歌单 ID 只能填写数字。');
    if (!first && !confirm('目前没有公开唱片，发布后感知页将显示空状态。继续发布吗？')) return;
    const json = JSON.stringify({playlist, startIndex:Math.max(0, albums.indexOf(first)), albums}, null, 2) + '\n';
    if (new TextEncoder().encode(json).length > 950000) return problem('唱片资料接近 1 MB，请缩小封面后再保存。');
    problem();
    lock(true);
    message('正在提交到 GitHub…');
    try {
      const saved = await api.ghFetch(api.path, {
        method:'PUT', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({message:'更新感知页唱片与曲目', content:api.base64Encode(json), sha})
      });
      if (!saved.content?.sha) throw new Error('未取得新版本，请核对仓库后重新加载。');
      sha = saved.content.sha;
      dirty = false;
      message('已提交 ' + saved.commit.sha.slice(0, 7) + '，站点构建完成后生效。');
      api.showToast('感知页已提交发布', 'success');
    } catch (e) {
      message('修改仍保留在本页。');
      problem(e.status === 409 ? '仓库已更新，请先复制需要保留的修改，再重新加载。' : '保存失败。' + e.message);
    } finally { lock(false); }
  };
  window.addEventListener('beforeunload', event => {
    if (dirty) { event.preventDefault(); event.returnValue = ''; }
  });
  load();
}
