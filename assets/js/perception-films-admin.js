import {posterEditor} from '/js/perception-posters-admin.js?v=dual-3';
import {filmImport} from '/js/perception-import.js';
import {filmPaper} from '/js/perception-paper-admin.js';

const kindLabels = {movie:'电影', series:'剧集', animation:'动画', documentary:'纪录片', short:'短片'};
const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];

function imageBlob(file, backdrop, preview = false) {
  if (!imageTypes.includes(file.type) || file.size > 25 * 1024 * 1024) {
    throw new Error('请选择 25 MiB 以内的 JPG、PNG 或 WebP 图片。');
  }
  return createImageBitmap(file).then(bitmap => {
    const maxWidth = preview ? 400 : backdrop ? 2400 : 1400;
    const maxHeight = preview ? 600 : backdrop ? 1500 : 2100;
    const scale = Math.min(1, maxWidth / bitmap.width, maxHeight / bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return new Promise((resolve, reject) => canvas.toBlob(blob => {
      if (!blob) reject(new Error('图片转换失败，请选择另一张图片。'));
      else resolve(blob);
    }, 'image/webp', .84));
  });
}

export function mount(panel, api) {
  const dataTools = window.PerceptionFilmsData;
  const $ = selector => panel.querySelector(selector);
  const ui = name => $('#filmAdmin' + name);
  const workspace = ui('Workspace');
  const error = ui('Error');
  let films = [];
  let current = null;
  let first = null;
  let sha = '';
  let dirty = false;
  let busy = false;
  const staged = new WeakMap();
  const objectUrls = new WeakMap();
  const offline = panel.hasAttribute('data-journal-offline');
  const paper = offline ? null : filmPaper($('[data-paper]'), changed, imageBlob);
  if (offline) $('[data-paper]').hidden = true;

  const posters=posterEditor($('[data-posters]'),{imageBlob,all:()=>films,active:()=>current,staged,changed,render,busy:()=>busy});
  const importer=filmImport($('[data-import]'),{
    offline, manual:addManual, dirty:()=>dirty, reload:load,
    close(id){
      if(id)current=films.find(f=>f.id===id)||current;
      render();
      ui('Editor').scrollIntoView({block:'nearest'});
    }
  });
  function message(value) { ui('Status').textContent = value; }
  function problem(value = '') {
    error.textContent = value;
    error.hidden = !value;
    if (value) error.scrollIntoView({block:'nearest'});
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
    message('有未保存的修改。保存后将提交影视资料并触发博客构建。');
  }
  function cleanup(film) {
    for (const url of objectUrls.get(film) || []) URL.revokeObjectURL(url);
    objectUrls.delete(film);
    staged.delete(film);
  }
  function previewUrl(film) {
    const pending = staged.get(film);
    if (pending?.cover) return pending.cover.url;
    return posters.front(film) || '';
  }

  function list() {
    const query = ui('Query').value.trim().toLowerCase();
    const visible = films.filter(film => !film.hidden);
    ui('Count').textContent = visible.length + ' 部公开 · 共 ' + films.length + ' 部';
    const items = [];
    for (const film of films) {
      const search = [film.title, film.originalTitle, ...(film.director || []), ...(film.genres || [])].join(' ').toLowerCase();
      if (query && !search.includes(query)) continue;
      const button = document.createElement('button');
      button.type = 'button';
      if (film === current) button.setAttribute('aria-current', 'true');
      const image = new Image();
      image.alt = '';
      image.loading = 'lazy';
      const source = previewUrl(film);
      image.hidden = !source;
      if (source) image.src = source;
      else image.removeAttribute('src');
      const content = document.createElement('span');
      const title = document.createElement('strong');
      const meta = document.createElement('small');
      title.textContent = film.title || '未命名影片';
      meta.textContent = [film.hidden ? '隐藏' : film === first ? '默认' : '', kindLabels[film.kind] || '电影', film.year, (film.director || []).join(' / ')].filter(Boolean).join(' · ');
      content.append(title, meta);
      button.append(image, content);
      button.addEventListener('click', () => {
        importer.hide();
        current = film;
        render();
        panel.querySelector('#filmAdminList [aria-current]')?.focus({preventScroll:true});
        if (ui('Editor').getBoundingClientRect().top < 0) ui('Editor').scrollIntoView({block:'start'});
      });
      items.push(button);
    }
    ui('List').replaceChildren(...items);
    if (query && !items.length) ui('List').textContent = '没有匹配的影片。';
  }

  function drawBackdrops() {
    const pending = staged.get(current);
    const entries = [
      ...(current.backdrops || []).map((url, index) => ({url, index, local:false})),
      ...(pending?.backdrops || []).map((image, index) => ({url:image.url, index, local:true}))
    ];
    ui('Backdrops').replaceChildren(...entries.map(entry => {
      const wrapper = document.createElement('div');
      wrapper.className = 'film-admin-backdrop';
      const image = new Image();
      image.alt = entry.local ? '待上传剧照' : '已保存剧照';
      image.src = entry.url;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '移除';
      remove.setAttribute('aria-label', '移除剧照 ' + (entry.index + 1));
      remove.addEventListener('click', () => {
        if (entry.local) {
          const urls = objectUrls.get(current) || [];
          URL.revokeObjectURL(entry.url);
          objectUrls.set(current, urls.filter(url => url !== entry.url));
          pending.backdrops.splice(entry.index, 1);
        } else current.backdrops.splice(entry.index, 1);
        changed();
        drawBackdrops();
      });
      wrapper.append(image, remove);
      return wrapper;
    }));
  }

  function fillFields() {
    const film = current;
    posters.show(film);
    paper?.show(film, film && previewUrl(film)).catch(e => problem(e.message));
    ui('Editor').hidden = !film || !$('[data-import]').hidden;
    ui('Empty').hidden = Boolean(film) || !$('[data-import]').hidden;
    if (!film) return;
    const fields = {
      overview:film.overview,edition:film.edition,editionRuntime:film.editionRuntime,editionDate:film.editionDate,
      id:film.id, tmdbId:film.tmdbId || '', title:film.title, originalTitle:film.originalTitle || '', year:film.year,
      kind:film.kind, runtime:film.runtime || '', director:(film.director || []).join('\n'), genres:(film.genres || []).join('、'),
      note:film.note || '', detail:film.detail || '', watchedAt:film.watchedAt || '', visible:!film.hidden,
      favorite:!!film.favorite, relatedArticles:(film.relatedArticles || []).join('\n'),
      links:(film.links || []).map(link => link.label + ' | ' + link.url).join('\n')
    };
    panel.querySelectorAll('[data-film-field]').forEach(input => {
      input.checked = input.type === 'checkbox' ? Boolean(fields[input.dataset.filmField]) : false;
      if (input.type !== 'checkbox') input.value = fields[input.dataset.filmField] ?? '';
    });
    panel.querySelectorAll('[data-film-visual]').forEach(input => {
      input.value = film.visual?.[input.dataset.filmVisual] ?? (input.dataset.filmVisual === 'wearIntensity' ? .12 : input.dataset.filmVisual === 'spineColor' ? '#454545' : '#e3e0d8');
    });
    const locks=$('[data-field-locks]');
    locks.replaceChildren();
    for(const [key,label] of Object.entries({title:'片名',overview:'简介',edition:'版本',editionRuntime:'版本时长',editionDate:'版本日期',spineColor:'侧脊色',textColor:'文字色',wearIntensity:'材质'})){
      const line=document.createElement('label'),box=document.createElement('input');
      line.className='film-admin-check';box.type='checkbox';box.checked=!!film.fieldLocks?.[key];
      box.dataset.lockField=key;
      box.onchange=()=>{(film.fieldLocks||={})[key]=box.checked;changed()};
      line.append(box,'锁定'+label);locks.append(line);
    }
    const image = ui('CoverPreview');
    const source = previewUrl(film);
    image.hidden = !source;
    if(source)image.src=source;else image.removeAttribute('src');
    ui('CoverPlaceholder').hidden = Boolean(source);
    ui('Start').disabled = film.hidden || film === first;
    ui('Start').textContent = film === first ? '当前默认影片' : '设为默认影片';
    panel.querySelector('[data-film-action="move-up"]').disabled = !films[films.indexOf(film) - 1];
    panel.querySelector('[data-film-action="move-down"]').disabled = !films[films.indexOf(film) + 1];
    drawBackdrops();
  }

  function render() {
    list();
    fillFields();
  }

  function setFirstVisible() {
    if (!first || first.hidden || !films.includes(first)) first = films.find(film => !film.hidden) || null;
  }

  function parseLines(value) { return value.split(/\r?\n/).map(item => item.trim()).filter(Boolean); }
  function parseLinks(value) {
    return parseLines(value).map(line => {
      const divider = line.indexOf('|');
      if (divider < 0) return {label:'', url:line};
      return {label:line.slice(0, divider).trim(), url:line.slice(divider + 1).trim()};
    });
  }

  panel.querySelectorAll('[data-film-field]').forEach(input => {
    input.addEventListener('input', () => {
      if (!current) return;
      const key = input.dataset.filmField;
      const lockBox=$('[data-lock-field="'+key+'"]');
      if(lockBox){lockBox.checked=true;(current.fieldLocks||={})[key]=true}
      if (key === 'visible') {
        current.hidden = !input.checked;
        setFirstVisible();
        render();
      } else if (input.type === 'checkbox') current[key] = input.checked;
      else if (key === 'editionRuntime') current[key] = input.value ? Number(input.value) : null;
      else if (key === 'year' || key === 'runtime') current[key] = Number(input.value) || 0;
      else if (key === 'director') current.director = parseLines(input.value);
      else if (key === 'genres') current.genres = input.value.split(/[、,，]/).map(value => value.trim()).filter(Boolean);
      else if (key === 'relatedArticles') current.relatedArticles = parseLines(input.value);
      else if (key === 'links') current.links = parseLinks(input.value);
      else current[key] = input.value.trim();
      if (!offline && ['title','director','originalTitle','tmdbId','id','year','kind'].includes(key)) posters.edited(current);
      if (key === 'id') paper?.show(current, previewUrl(current)).catch(e => problem(e.message));
      changed();
      if (['title','originalTitle','year','kind','director','genres'].includes(key)) list();
    });
  });

  panel.querySelectorAll('[data-film-visual]').forEach(input => {
    input.addEventListener('input', () => {
      if (!current) return;
      const lockBox=$('[data-lock-field="'+input.dataset.filmVisual+'"]');
      if(lockBox){lockBox.checked=true;(current.fieldLocks||={})[input.dataset.filmVisual]=true}
      current.visual ||= {medium:'vhs', wearIntensity:.12};
      current.visual[input.dataset.filmVisual] = input.dataset.filmVisual === 'wearIntensity'
        ? Math.max(0, Math.min(.4, Number(input.value) || 0)) : input.value;
      changed();
    });
  });

  panel.querySelectorAll('[data-film-new]').forEach(button => {
    button.addEventListener('click', () => {
      ui('Editor').hidden=true;ui('Empty').hidden=true;importer.open();
    });
  });
  function addManual() {
      current = {id:'', tmdbId:'', title:'', originalTitle:'', director:[], year:new Date().getFullYear(), kind:'movie', runtime:0, genres:[], note:'', detail:'', hidden:false, favorite:false, watchedAt:null, cover:'', backdrops:[], relatedArticles:[], links:[], visual:{medium:'vhs', wearIntensity:.12}};
      films.push(current);
      posters.added(current);
      if (!first) first = current;
      changed();
      render();
      panel.querySelector('[data-film-field="title"]').focus();
  }
  panel.querySelectorAll('[data-film-new-kind]').forEach(button => {
    button.addEventListener('click', () => {
      importer.hide();
      current = {id:'', tmdbId:'', title:'', originalTitle:'', director:[], year:new Date().getFullYear(), kind:button.dataset.filmNewKind, runtime:0, genres:[], note:'', detail:'', hidden:false, favorite:false, watchedAt:null, cover:'', backdrops:[], relatedArticles:[], links:[], visual:{medium:'vhs', wearIntensity:.12}};
      films.push(current);
      posters.added(current);
      if (!first) first = current;
      changed();
      render();
      panel.querySelector('[data-film-field="title"]').focus();
    });
  });

  ui('Query').addEventListener('input', list);
  ui('Journal')?.addEventListener('click', () => {
    if (offline) return problem('影视私有服务待配置。');
    if (!current?.id) return problem('请先保存影片。');
    const dialog = document.createElement('dialog');
    dialog.className = 'film-journal-editor';
    const editor = document.createElement('iframe');
    editor.title = '影视杂志编辑';
    editor.src = '/journal/studio.html?film=' + encodeURIComponent(current.id);
    dialog.append(editor);
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      editor.contentWindow.postMessage('journal-close', location.origin);
    });
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  });
  ui('Start').addEventListener('click', () => { if (!current.hidden) first = current; changed(); render(); });
  panel.querySelectorAll('[data-film-action="move-up"], [data-film-action="move-down"]').forEach(button => {
    button.addEventListener('click', () => {
      const index = films.indexOf(current);
      const next = index + (button.dataset.filmAction === 'move-up' ? -1 : 1);
      if (!films[next]) return;
      [films[index], films[next]] = [films[next], films[index]];
      changed();
      render();
    });
  });
  panel.querySelector('[data-film-action="delete"]').addEventListener('click', () => {
    if (!confirm('从影视收藏中删除「' + (current.title || '未命名影片') + '」？已上传的图片会保留在媒体库中。')) return;
    posters.reset(current);
    cleanup(current);
    films.splice(films.indexOf(current), 1);
    if (first === current) first = null;
    current = films[0] || null;
    setFirstVisible();
    changed();
    render();
  });

  ui('CoverChoose').addEventListener('click', () => {
    if (!offline) return ui('CoverInput').click();
    $('[data-posters]').scrollIntoView({block:'start'});
    $('[data-credit]').focus({preventScroll:true});
  });
  ui('CoverInput').addEventListener('change', () => {
    const file = ui('CoverInput').files[0];
    if (!file || !current) return;
    if(dataTools.posters(current).front.locked) return problem('请先解锁正面海报。');
    try {
      if (!imageTypes.includes(file.type) || file.size > 25 * 1024 * 1024) throw new Error('请选择 25 MiB 以内的 JPG、PNG 或 WebP 图片。');
      const pending = staged.get(current) || {cover:null, backdrops:[]};
      if (pending.cover) URL.revokeObjectURL(pending.cover.url);
      const url = URL.createObjectURL(file);
      pending.cover = {file, url};
      current.posterDerivatives = false;
      delete current.collectionPoster;
      const urls = objectUrls.get(current) || [];
      objectUrls.set(current, urls.concat(url));
      staged.set(current, pending);
      changed();
      render();
    } catch (e) { problem(e.message); }
    finally { ui('CoverInput').value = ''; }
  });
  ui('BackdropChoose').addEventListener('click', () => ui('BackdropInput').click());
  ui('BackdropInput').addEventListener('change', () => {
    if (!current) return;
    try {
      const files = [...ui('BackdropInput').files];
      if (files.some(file => !imageTypes.includes(file.type) || file.size > 25 * 1024 * 1024)) throw new Error('每张剧照需为 25 MiB 以内的 JPG、PNG 或 WebP 图片。');
      const pending = staged.get(current) || {cover:null, backdrops:[]};
      const urls = objectUrls.get(current) || [];
      for (const file of files) {
        const url = URL.createObjectURL(file);
        pending.backdrops.push({file, url});
        urls.push(url);
      }
      objectUrls.set(current, urls);
      staged.set(current, pending);
      changed();
      drawBackdrops();
    } catch (e) { problem(e.message); }
    finally { ui('BackdropInput').value = ''; }
  });

  async function uploadPending() {
    const batch = [];
    const references = [];
    const prints = new Map();
    const storage = window.GitHubMedia?.from('media');
    for (const film of films) {
      const pending = staged.get(film);
      await posters.prepare(film,batch);
      let cover;
      const id = film.id || dataTools.slug(film.title, new Set(films.filter(item => item !== film).map(item => item.id)));
      for (const [field, entries] of [['cover', pending?.cover ? [pending.cover] : []], ['backdrops', pending?.backdrops || []]]) {
        for (let index = 0; index < entries.length; index += 1) {
          const entry = entries[index];
          const blob = await imageBlob(entry.file, field === 'backdrops');
          const filename = field + '-' + crypto.randomUUID().replaceAll('-', '') + '.webp';
          const path = 'perception-films/' + id + '/' + filename;
          batch.push({path, file:new File([blob], filename, {type:'image/webp'}), options:{upsert:false}});
          if (field === 'cover') cover = batch.at(-1);
          references.push({film, field, path});
        }
      }
      try {
        const print = await paper?.prepare(film, cover, storage, batch);
        if (print) prints.set(film, print);
      } catch (e) {
        current = film;
        render();
        throw Error(film.title + ' · ' + e.message + ' 请重试保存，或关闭磨损并使用原图。');
      }
    }
    if (!batch.length) return [];
    if (!storage) throw new Error('GitHub 媒体上传组件尚未加载，请重新打开后台。');
    message('正在将封面和剧照上传到博客媒体库…');
    if (!window.GitHubMedia.saveFilms) {
      const result = await storage.uploadBatch(batch);
      if (result.error) throw result.error;
    }
    for (const reference of references) {
      const url = storage.getPublicUrl(reference.path).data.publicUrl;
      if (reference.field === 'cover') {
        reference.film.cover = url;
        const pair=dataTools.posters(reference.film);
        pair.front=dataTools.posters({cover:url}).front;
        reference.film.visual.posters=pair;
      }
      else {
        reference.film.backdrops ||= [];
        reference.film.backdrops.push(url);
      }
    }
    for (const [film, print] of prints) film.collectionPoster = print;
    return batch;
  }

  async function load() {
    if (dirty && !confirm('重新加载会舍弃尚未保存的修改，继续吗？')) return;
    problem();
    lock(true);
    message('正在读取影视资料…');
    try {
      const file = await api.ghFetch(api.path, {cache:'no-store'});
      const source = JSON.parse(api.base64Decode(file.content));
      if (!file.sha || !Array.isArray(source.films)) throw new Error('影视数据格式不正确。');
      films.forEach(f=>{posters.reset(f);cleanup(f)});
      films = source.films.map(dataTools.normalizeFilm);
      sha = file.sha;
      const normalized = dataTools.normalizeCatalog(source);
      first = films[normalized.startIndex] && !films[normalized.startIndex].hidden ? films[normalized.startIndex] : films.find(film => !film.hidden) || null;
      current = first || films[0] || null;
      dirty = false;
      render();
      workspace.hidden = false;
      message(api.getGhToken() ? '已读取仓库版本。' : '保存前请先授权 GitHub。');
    } catch (e) {
      message('未能读取影视资料。');
      problem(api.getGhToken() ? e.message : '请点击「GitHub 授权」后重新加载。');
    } finally { lock(false); }
  }

  async function save() {
    if (!dirty || busy || !sha) return;
    if (!api.getGhToken()) return problem('请先授权 GitHub，当前修改会保留。');
    const ids = new Set();
    for (const film of films) {
      if (!film.id && film.title) film.id = dataTools.slug(film.title, ids);
      ids.add(film.id);
    }
    const validation = dataTools.validateCatalog({films, startIndex:first ? films.indexOf(first) : 0}, window.BLOG_PAGES_MEDIA_ORIGIN);
    if (validation) {
      current = films.find(film => validation.startsWith((film.title || '未命名影片') + ' · ')) || current;
      render();
      return problem(validation);
    }
    if (!films.some(film => !film.hidden) && !confirm('目前没有公开影片，前台将显示空状态。继续保存吗？')) return;
    problem();
    lock(true);
    let restore;
    try {
      if (films.some(f=>Object.values(f.visual?.posters||{}).some(m=>m.assetId)) &&
        !confirm('已核对两个印刷面的影片归属、构图差异、署名、存储与公开许可，确认发布？')) return;
      paper?.cancel();
      if (films.some(f=>staged.has(f)) && !confirm('已确认上传的封面和剧照属于本片，允许存储及公开展示？')) return;
      const working=films.map(f=>structuredClone(f));
      restore=()=>films.forEach((f,i)=>{ for(const key in f) delete f[key];Object.assign(f,working[i]) });
      const batch=await uploadPending();
      const invalid = dataTools.validateCatalog({films}, window.BLOG_PAGES_MEDIA_ORIGIN);
      if (invalid) throw Error(invalid);
      const json = JSON.stringify({startIndex:first ? Math.max(0, films.indexOf(first)) : 0, films}, null, 2) + '\n';
      if (new TextEncoder().encode(json).length > 950000) throw new Error('影视资料接近 1 MB，请压缩封面后再保存。');
      message('正在提交影视资料到 GitHub…');
      const saved = window.GitHubMedia?.saveFilms ? await window.GitHubMedia.saveFilms(json,batch,sha) : await api.ghFetch(api.path, {
        method:'PUT', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({message:'更新感知页影视收藏', content:api.base64Encode(json), sha})
      });
      if (!saved.content?.sha) throw new Error('未取得新版本，请核对仓库后重新加载。');
      sha = saved.content.sha;
      restore=null;
      for(const film of films){paper?.complete(film);if(staged.has(film))cleanup(film)}
      films.forEach(posters.reset);
      render();
      dirty = false;
      message('已提交 ' + saved.commit.sha.slice(0, 7) + '，站点构建完成后生效。');
      api.showToast('影视收藏已提交', 'success');
    } catch (e) {
      restore?.();
      message('修改仍保留在本页。');
      problem(e.status === 409 ? '仓库已更新，请重新加载后重做冲突修改。' : '保存失败。' + e.message);
    } finally { lock(false); }
  }

  ui('Reload').addEventListener('click', load);
  ui('Auth').addEventListener('click', async () => {
    lock(true);
    try {
      await window.GitHubMedia.authorize();
      api.updateGhAuthStatus();
      problem();
      if (!dirty) await load();
      else message('已授权，可保存当前修改。');
    } catch (e) { problem(e.message); }
    finally { lock(false); }
  });
  ui('Save').addEventListener('click', save);
  ui('SaveBottom').addEventListener('click', save);
  window.addEventListener('beforeunload', event => {
    if (dirty) { event.preventDefault(); event.returnValue = ''; }
  });
  load();
}
