import { posterEditor } from '/js/perception-posters-admin.js?v={{ .posters }}';
import { filmImport, filmApi, labels, fields, active } from '/js/perception-import.js?v={{ .importer }}';
import { filmPaper } from '/js/perception-paper-admin.js?v={{ .paper }}';

const kindLabels = { movie: '电影', series: '剧集', animation: '动画', documentary: '纪录片', short: '短片' };
const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];

function imageBlob(file, backdrop, preview = false) {
  if (!imageTypes.includes(file.type) || file.size > 25 * 1024 * 1024) {
    throw new Error('请选择 25 MiB 以内的 JPG、PNG 或 WebP 图片。');
  }
  return createImageBitmap(file).then((bitmap) => {
    const maxWidth = preview ? 400 : backdrop ? 2400 : 1400;
    const maxHeight = preview ? 600 : backdrop ? 1500 : 2100;
    const scale = Math.min(1, maxWidth / bitmap.width, maxHeight / bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return new Promise((resolve, reject) =>
      canvas.toBlob(
        (blob) => {
          if (!blob) reject(new Error('图片转换失败，请选择另一张图片。'));
          else resolve(blob);
        },
        'image/webp',
        0.84,
      ),
    );
  });
}

export function mount(panel, api) {
  const dataTools = window.PerceptionFilmsData;
  if (window.adminIcon) {
    for (const header of panel.querySelectorAll('summary'))
      if (!header.querySelector('svg')) header.append(window.adminIcon('chevron-down'));
  }
  const $ = (selector) => panel.querySelector(selector);
  const ui = (name) => $('#filmAdmin' + name);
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
  const direct = panel.hasAttribute('data-film-remote');
  // The static editor can search on Render without a persistent journal workspace.
  const offline = direct || panel.hasAttribute('data-journal-offline');
  const paper = offline ? null : filmPaper($('[data-paper]'), changed, imageBlob);
  if (offline) $('[data-paper]').hidden = true;

  const pane = $('.fm-pane'),
    back = $('[data-film-back]'),
    collection = $('.film-admin-collection'),
    main = panel.closest('#adminMain'),
    marked = new Set(),
    changedFilms = new Set(),
    originals = new WeakMap();
  const conflicts = new WeakMap();
  const images = new Map(),
    drafts = new Map(),
    rows = new WeakMap();
  const model = $('[data-model-view]');
  const compactPane = () => panel.clientWidth <= 800;
  const taskNames = {
    import: '单片导入',
    batch: '批量导入',
    extras: '扩展资料',
    fill: '自动补全',
    check: '检查更新',
    poster: '海报检索',
    draft: '资料暂存',
  };
  const attention = (j) => ['FAILED', 'NEEDS_SELECTION', 'NEEDS_ATTENTION'].includes(j.status);
  const image = (m) => images.get(m.assetId) || m.url;
  const temporary = (m) =>
    m.previewOnly || (desk.previewOnly && m.credit === 'TMDB' && m.sourceId && m.mode !== 'manual');
  let desk = { tasks: [], states: {}, preferences: {} },
    view = '',
    untouched,
    collectionScroll,
    lastFocus,
    visible = [],
    toastTimer,
    syncTimer,
    syncing,
    again = false;
  const posters = posterEditor($('[data-posters]'), {
    imageBlob,
    all: () => films,
    active: () => current,
    staged,
    changed,
    render,
    busy: () => busy,
    image,
    sync,
    temporary,
    remoteApi: direct ? (action, data) => filmApi(action, data, undefined, 'poster') : null,
  });
  const importer = filmImport($('[data-import]'), {
    offline: offline && !direct,
    catalog: () => ({ films: published }),
    inCollection: (id) => films.some(f => f.kind !== 'series' && f.tmdbId && String(f.tmdbId) === String(id)),
    canPublish: () => !dirty && !!api.getGhToken(),
    accept: acceptImports,
    manual: addManual,
    dirty: () => dirty,
    reload: load,
    sync,
    toast,
    image,
    close(id) {
      const f = films.find((v) => v.id === id);
      if (f) editFilm(f);
      else closePanel();
    },
  });
  function toast(text) {
    if (api.showToast) return api.showToast(text, 'success');
    const node = $('.fm-toast');
    clearTimeout(toastTimer);
    node.textContent = text;
    node.hidden = false;
    toastTimer = setTimeout(() => (node.hidden = true), 3600);
  }
  const handle = (fn) => async (e) => {
    const b = e?.currentTarget;
    try {
      if (b) b.disabled = true;
      await fn(e);
    } catch (error) {
      toast(error.message);
    } finally {
      if (b) b.disabled = false;
    }
  };
  function node(tag, text, cls) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  function action(parent, text, fn) {
    const b = node('button', text);
    b.type = 'button';
    b.onclick = handle(fn);
    parent.append(b);
    return b;
  }
  function stopModel() {
    model.replaceChildren();
    $('[data-three]').textContent = '打开三维预览';
  }
  function setAdding(adding, title) {
    if (adding && back.hidden) {
      // Stay in the admin route. The browser's Back and Forward traverse the same two views.
      if (!history.state?.filmAdding) history.pushState({ ...history.state, filmAdding: true }, '');

      collectionScroll = { top: main?.scrollTop, page: window.scrollY };
    }
    if (!adding && !back.hidden && history.state?.filmAdding) history.back();
    $('.fi-modes').hidden = !adding || view !== 'add';
    if (adding) panel.dataset.adding = view === 'edit' ? 'manual' : 'import';
    else delete panel.dataset.adding;
    back.hidden = !adding;
    collection.hidden = ui('Count').hidden = $('[data-film-new]').hidden = adding;
    ui('Auth').hidden = adding && Boolean(api.getGhToken());
    $('[data-tasks]').hidden = offline || adding;
    $('.fm-pane-head').hidden = adding;
    $('[data-film-heading]').textContent = adding ? title : '影视收藏';
    if (adding || collectionScroll) {
      if (main) main.scrollTop = adding ? 0 : collectionScroll.top;
      window.scrollTo(0, adding ? 0 : collectionScroll.page);
      if (!adding) collectionScroll = null;
    }
  }
  window.addEventListener('popstate', () => {
    if (panel.hidden || (location.hash && location.hash.split('/')[0] !== '#perception-films')) return;
    if (history.state?.filmAdding && back.hidden) add();
    else if (!history.state?.filmAdding && !back.hidden) closePanel();
  });
  function display(key, title, adding = false) {
    if (!view || (back.hidden && !pane.contains(document.activeElement))) lastFocus = document.activeElement;
    stopModel();
    view = key;
    setAdding(adding, title);
    pane.hidden = false;
    $('[data-panel-title]').textContent = title;
    if (key !== 'add') importer.hide();
    ui('Editor').hidden = key !== 'edit';
    $('[data-center]').hidden = key !== 'tasks';
    $('[data-neighbors]').hidden = true;
    pane.scrollTop = 0;
    collection.inert = compactPane();
    if (!adding) $('[data-panel-title]').focus({ preventScroll: true });
  }
  function closePanel() {
    if (busy) return;
    if (untouched) {
      // Leaving a blank manual form must not create an invalid catalog entry.
      posters.reset(untouched);
      films = films.filter((f) => f !== untouched);
      untouched = null;
      setFirstVisible();
      current = first || films[0] || null;
    }
    view = '';
    stopModel();
    pane.hidden = true;
    importer.hide();
    collection.inert = false;
    setAdding(false);
    list();
    const target = lastFocus?.isConnected && lastFocus !== document.body && lastFocus.getClientRects().length
      ? lastFocus : $('[data-film-new]');
    target.focus({ preventScroll: true });
  }
  function tab(name) {
    if (name !== 'look') stopModel();
    panel
      .querySelectorAll('[data-tab]')
      .forEach((b) => b.setAttribute('aria-pressed', b.dataset.tab === name));
    panel.querySelectorAll('[data-page]').forEach((el) => (el.hidden = el.dataset.page !== name));
    if (name === 'look') sleeve();
    pane.scrollTop = 0;
  }
  function editFilm(f, page = 'overview') {
    if (current !== f) for (const el of panel.querySelectorAll('[data-film-extra]')) el.open = false;
    current = f;
    display('edit', f.title || '手动新增');
    tab(page);
    render();
  }
  function add(group) {
    if (busy || !sha || !back.hidden) return;
    if (offline && !direct) return addManual();
    display('add', '添加电影', true);
    return group ? importer.recover(group) : importer.open();
  }
  function sleeve() {
    if (!current) return;
    const el = $('.fm-sleeve'),
      v = current.visual;
    el.style.background = v.spineColor || 'var(--admin-surface-3)';
    el.style.color = v.textColor || 'var(--admin-text)';
    el.children[1].textContent = v.spineTitle || current.title;
    for (const [side, i] of [
      ['front', 2],
      ['back', 0],
    ]) {
      const url = posters.url(current, side),
        face = dataTools.posters(current)[side];
      const slot = el.children[i];
      if (!url) {
        slot.textContent = side === 'back' ? '资料模板' : current.title;
        continue;
      }
      if (slot.firstElementChild?.getAttribute('src') === url) continue;
      const img = new Image();
      img.alt = side === 'front' ? '正面' : '背面';
      img.src = url;
      img.style.objectFit = face.fit;
      img.style.objectPosition = face.focalPoint.x * 100 + '% ' + face.focalPoint.y * 100 + '%';
      slot.replaceChildren(img);
    }
  }
  $('[data-three]').onclick = () => {
    if (model.childElementCount) return stopModel();
    const t = $('[data-model-template]'),
      frame = node('iframe');
    frame.title = 'VHS 三维预览';
    const pair = dataTools.posters(current);
    for (const side of ['front', 'back']) pair[side].url = posters.url(current, side);
    const film = { ...current, cover: pair.front.url, visual: { ...current.visual, posters: pair } };
    frame.onload = () => {
      if (!frame.isConnected) return;
      const doc = frame.contentDocument;
      doc.querySelector('#film-data').textContent = JSON.stringify([film]);
      const boot = doc.createElement('script');
      boot.type = 'module';
      boot.textContent =
        "const root=document.querySelector('.film-archive');root.inert=false;const {mount}=await import(root.dataset.module);await mount(root,perceptionSpace,()=>{});root.dispatchEvent(new Event('collectionshow'));root.dispatchEvent(new Event('collectionenter'));";
      doc.body.append(boot);
    };
    const source = t.content.textContent;
    const sheet = new DOMParser().parseFromString(source, 'text/html').querySelector('.film-archive')
      .dataset.sheet;
    frame.srcdoc =
      '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="' +
      t.dataset.css +
      '"><link rel="stylesheet" href="' +
      sheet +
      '"><style>*{box-sizing:border-box}body{margin:0;--swiss-bg:' +
      getComputedStyle(panel).getPropertyValue('--admin-bg') +
      ';--swiss-ink:' +
      getComputedStyle(panel).getPropertyValue('--admin-text') +
      ';--font-sans:sans-serif;--font-mono:monospace}.site-main .perception-page{inset:0}.film-archive{position:absolute;inset:0;visibility:visible;opacity:1}.disc-bar,.disc-ruler{display:none}</style><script src="' +
      t.dataset.space +
      '"></script><main class="site-main"><div class="perception-page">' +
      source +
      '</div></main>';
    model.append(frame);
    $('[data-three]').textContent = '关闭三维预览';
    frame.scrollIntoView({ block: 'center' });
  };
  function taskPanel() {
    const root = $('[data-task-list]'),
      pending = desk.tasks.filter((t) => t.status === 'IMPORTED');
    $('[data-group]').checked = !!desk.preferences.paused;
    $('[data-workers]').value = desk.preferences.parallel || 2;
    const release = $('[data-release]');
    release.hidden = !pending.length || !desk.publish;
    release.textContent = (desk.local ? '构建本地片架' : '发布已暂存影片') + '（' + pending.length + '）';
    const old = new Map([...root.children].map((el) => [el.dataset.id, el]));
    const nodes = [];
    for (const t of desk.tasks) {
      const stamp = [t.rev, t.status, t.message, t.editorial].join('/');
      if (old.get(t.id)?.dataset.stamp === stamp) {
        nodes.push(old.get(t.id));
        continue;
      }
      const row = node('article', null, 'fm-task'),
        body = node('div'),
        bar = node('div', null, 'fm-tools');
      row.dataset.id = t.id;
      row.dataset.stamp = stamp;
      const f = films.find((v) => v.id === t.filmId);
      const src = t.thumb ? 'data:image/webp;base64,' + t.thumb : f && previewUrl(f);
      if (src) {
        const img = new Image();
        img.alt = '';
        img.loading = 'lazy';
        img.src = src;
        row.append(img);
      } else row.append(node('span', f?.year || '—'));
      body.append(node('strong', t.title), node('small', taskNames[t.kind] + ' · ' + labels[t.status]));
      if (t.message && t.status !== 'IMPORTED') body.append(node('p', t.message));
      if (t.warning) body.append(node('p', t.warning));
      if (t.editorial) body.append(node('p', '专题 · ' + t.editorial));
      if (t.fields?.length) body.append(node('small', t.fields.map((k) => fields[k] || k).join('、')));
      const control = async (op) => {
        if (t.kind === 'poster') await posters.control(t.id, op);
        else await filmApi('Control', { job: t.id, op });
        await sync();
        await importer.refresh();
      };
      if (active(t) && t.status !== 'PAUSING') action(bar, '暂停', () => control('pause'));
      if (t.status === 'PAUSED') action(bar, '继续', () => control('resume'));
      if (['FAILED', 'NEEDS_ATTENTION'].includes(t.status) && t.retryable !== false)
        action(bar, '重试', () => control('retry'));
      if (t.posterConflict) action(bar, '重新选择海报', () => add([t]));
      else if (t.kind === 'poster' && f)
        action(bar, '查看候选', async () => {
          editFilm(f, 'art');
          await posters.recover(f, t);
        });
      else if (
        ['READY_TO_IMPORT', 'PARTIALLY_COMPLETED', 'NEEDS_SELECTION', 'IMPORTED', 'ALREADY_EXISTS'].includes(
          t.status,
        )
      ) {
        action(
          bar,
          t.status === 'NEEDS_SELECTION' ? '选择版本' : t.kind === 'check' ? '核对更新' : '查看任务',
          () => add(desk.tasks.filter((v) => v.batch === t.batch).sort((a, b) => a.position - b.position)),
        );
      }
      if (f) action(bar, '查看影片', () => editFilm(f));
      if (!['IMPORTED', 'COMPLETED', 'PAUSING'].includes(t.status))
        action(bar, '取消', () => control('cancel'));
      body.append(bar);
      row.append(body);
      nodes.push(row);
    }
    if (!nodes.length) nodes.push(node('p', '暂无任务。可以添加电影，或扫描收藏中的缺失资料。', 'hint'));
    for (const el of old.values()) if (!nodes.includes(el)) el.remove();
    nodes.forEach((n, i) => {
      if (root.children[i] !== n) root.insertBefore(n, root.children[i] || null);
    });
  }
  const settings = $('[data-tmdb-settings]');
  const credentialButtons = panel.querySelectorAll('[data-tmdb-open]');
  const keyInput = $('[data-tmdb-key]'),
    tokenInput = $('[data-tmdb-token]');
  const keyOnly = $('[data-tmdb-only]'),
    result = $('[data-tmdb-result]');
  const form = settings.querySelector('form');
  let revision,
    saving = false;
  for (const button of credentialButtons)
    button.onclick = () => {
      const state = desk.credentials;
      if (!state || settings.open) return;
      revision = state.rev;
      result.hidden = true;
      $('[data-tmdb-state]').textContent = [
        state.key ? 'API Key 已配置' : 'API Key 未配置',
        state.token ? '读访问令牌已配置' : '读访问令牌未配置',
      ].join('　·　');
      $('[data-tmdb-reset]').hidden = !state.custom;
      settings.showModal();
    };
  keyOnly.onchange = () => {
    tokenInput.disabled = keyOnly.checked;
    if (keyOnly.checked) tokenInput.value = '';
  };
  settings.onclose = () => {
    form.reset();
    tokenInput.disabled = false;
    result.textContent = '';
  };
  settings.oncancel = (e) => {
    if (saving) e.preventDefault();
  };
  $('[data-tmdb-close]').onclick = () => settings.close();
  $('[data-tmdb-reset]').onclick = async () => {
    if ((await window.BlogDialog.confirm({title:'清除凭证？',confirmText:'清除',danger:true,message:'清除在此保存的凭证，恢复服务启动时的配置？'}))) saveCredentials(true);
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    saveCredentials(false);
  };
  async function saveCredentials(reset) {
    if (saving) return;
    saving = true;
    const params = reset
      ? { reset: true }
      : {
          apiKey: keyInput.value.trim(),
          readToken: tokenInput.value.trim(),
          keyOnly: keyOnly.checked,
        };
    keyInput.value = tokenInput.value = '';
    for (const el of form.elements) el.disabled = true;
    result.hidden = false;
    result.textContent = reset ? '正在恢复默认配置…' : '正在验证 TMDB 连接…';
    try {
      const state = await filmApi('Credentials', { rev: revision, ...params });
      desk.credentials = state;
      desk.configured = state.key || state.token;
      importer.configure(desk);
      settings.close();
      toast(reset ? '已恢复默认配置' : 'TMDB 连接正常，配置已保存');
    } catch (error) {
      result.textContent = error.message;
    } finally {
      for (const el of form.elements) el.disabled = false;
      tokenInput.disabled = keyOnly.checked;
      saving = false;
      sync();
    }
  }
  function ingest(r) {
    const prior = desk;
    if (r.local) {
      ui('BackdropChoose').disabled = true;
      ui('BackdropChoose').closest('.film-admin-section').querySelector('p').textContent =
        '本地预览未连接公开媒体库，可在下方查看已获取的候选剧照。';
    }
    for (const t of r.tasks) t.thumb ??= prior.tasks.find((v) => v.id === t.id)?.thumb;
    desk = r;
    importer.configure(r);
    for (const button of credentialButtons) button.hidden = !r.credentials;
    $('[data-auto]').checked = r.preferences.auto;
    const count = r.tasks.filter(active).length,
      errors = r.tasks.filter(attention).length;
    $('[data-tasks] span').textContent =
      '任务中心' +
      (count ? ' · ' + count + ' 进行中' : '') +
      (errors ? ' · ' + errors + ' 待处理' : '');
    for (const [id, old] of drafts)
      if (!r.tasks.some((t) => t.id === id && t.status === 'IMPORTED')) {
        drafts.delete(id);
        const f = films.find((v) => v.id === old.film.id);
        if (!f) continue;
        if (changedFilms.has(f)) {
          if (!r.drafts.some((d) => d.film.id === f.id)) conflicts.set(f, ['暂存版本']);
          continue;
        }
        const base = published.find((v) => v.id === f.id);
        if (base) replaceFilm(f, base);
        else {
          marked.delete(f);
          films.splice(films.indexOf(f), 1);
          if (f === current) {
            current = null;
            closePanel();
          }
        }
      }
    for (const d of r.drafts) {
      drafts.set(d.id, d);
      for (const [key, base64] of Object.entries(d.images))
        images.set(key, 'data:image/webp;base64,' + base64);
      const f = films.find((v) => v.id === d.film.id);
      if (!f) {
        const newFilm = dataTools.normalizeFilm(d.film);
        films.push(newFilm);
        originals.set(newFilm, structuredClone(newFilm));
      } else replaceFilm(f, d.film);
    }
    list();
    if (view === 'tasks') taskPanel();
    if (
      current &&
      view === 'edit' &&
      !changedFilms.has(current) &&
      r.drafts.some((d) => d.film.id === current.id)
    )
      fillFields();
    if (!dirty) {
      if (r.fixture) message('');
      else if (!r.configured) message('TMDB 未配置，请先配置 API Key 或读访问令牌。', true);
      else
        message(
          r.local
            ? 'TMDB 联网预览 · 海报仅供本机临时预览，公开使用权限待核验。'
            : '',
          true,
        );
    }
  }
  function replaceFilm(f, raw) {
    const fresh = dataTools.normalizeFilm(raw),
      before = originals.get(f);
    if (!changedFilms.has(f)) {
      posters.reset(f);
      for (const k of Object.keys(f)) delete f[k];
      Object.assign(f, fresh);
    } else if (before) {
      const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
      const overlap = new Set(conflicts.get(f));
      function merge(target, from, old) {
        for (const k of new Set([...Object.keys(from), ...Object.keys(old)])) {
          if (['visual', 'fieldLocks', 'posters', 'cover'].includes(k)) continue;
          if (same(from[k], old[k]) || same(target[k], from[k])) continue;
          if (!same(target[k], old[k])) {
            overlap.add(fields[k] || k);
            continue;
          }
          if (Object.hasOwn(from, k)) target[k] = structuredClone(from[k]);
          else delete target[k];
        }
      }
      merge(f, fresh, before);
      merge(f.visual, fresh.visual, before.visual);
      if (fresh.fieldLocks || before.fieldLocks)
        merge((f.fieldLocks ||= {}), fresh.fieldLocks || {}, before.fieldLocks || {});
      const pair = dataTools.posters(f),
        next = dataTools.posters(fresh),
        prior = dataTools.posters(before);
      if (!same(next, prior)) {
        for (const side of ['front', 'back']) {
          if (same(next[side], prior[side]) || same(next[side], pair[side])) continue;
          if (same(pair[side], prior[side])) pair[side] = next[side];
          else overlap.add(fields[side]);
        }
        f.visual.posters = pair;
        f.cover = pair.front.url;
      }
      if (overlap.size) conflicts.set(f, [...overlap]);
    }
    originals.set(f, structuredClone(fresh));
  }
  async function sync() {
    if (offline || !sha || (!window.Auth && !sessionStorage.getItem('journal-local'))) return;
    if (syncing) {
      again = true;
      return syncing;
    }
    clearTimeout(syncTimer);
    const known = Object.fromEntries([...drafts].map(([id, d]) => [id, d.rev]));
    const seen = Object.fromEntries(desk.tasks.map((j) => [j.id, j.rev]));
    syncing = filmApi('Desk', { known, seen })
      .then(ingest)
      .catch((e) => {
        message(e.message);
      })
      .finally(() => {
        syncing = null;
        if (again) {
          again = false;
          sync();
        } else if (desk.tasks.some(active)) syncTimer = setTimeout(sync, document.hidden ? 5000 : 900);
      });
    return syncing;
  }
  const manage = async (options) => {
    await filmApi('Manage', options);
    await sync();
  };
  let published = [];
  $('[data-auto]').onchange = handle(async (e) => {
    const enabled = e.target.checked;
    try {
      await manage({ auto: enabled });
      toast(enabled ? '已开启自动补全，结果仅暂存。' : '已关闭自动补全。');
    } catch (err) {
      e.target.checked = !enabled;
      throw err;
    }
  });
  $('[data-sync]').onclick = sync;
  $('[data-scan]').onclick = handle(async () => {
    await manage({ op: 'scan' });
    toast('已扫描，完整条目和冷却中的任务已跳过。');
  });
  $('[data-group]').onchange = handle(async ({ target }) => {
    try {
      await manage({ paused: target.checked });
    } catch (error) {
      target.checked = !!desk.preferences.paused;
      throw error;
    }
  });
  $('[data-workers]').onchange = handle((e) => manage({ parallel: +e.target.value }));
  $('[data-tasks]').onclick = () => {
    display('tasks', '任务中心');
    taskPanel();
    sync();
  };
  $('[data-release]').onclick = handle(async () => {
    if (dirty) throw Error('请先暂存手动修改。');
    const selected = desk.tasks.filter((t) => t.status === 'IMPORTED');
    if (!desk.local && !(await window.BlogDialog.confirm({title:'提交影片？',confirmText:'确认提交',message:'确认已核验署名、公开使用权，并将这些影片提交至博客？'}))) return;
    await filmApi('Publish', {
      ids: selected.map((j) => j.id),
      revs: Object.fromEntries(selected.map((t) => [t.id, t.rev])),
      confirm: true,
    });
    await load();
    toast(desk.local ? '已构建本地片架。' : '已提交，等待站点构建。');
  });
  $('[data-stage]').onclick = handle(async () => {
    const f = current;
    if (!f.id && f.title) f.id = dataTools.slug(f.title, new Set(films.map((x) => x.id)));
    if (staged.get(f)?.backdrops?.length || staged.get(f)?.cover)
      throw Error('本地文件尚未上传，请使用媒体库保存。');
    const problem = dataTools.validateCatalog({ films: [f] }, window.BLOG_PAGES_MEDIA_ORIGIN);
    if (problem) throw Error(problem);
    const overlap = conflicts.get(f);
    if (
      overlap?.length &&
      !(await window.BlogDialog.confirm({title:'暂存本页编辑？',confirmText:'保留并暂存',message:'以下内容也有新版本，涉及' + overlap.join('、') + '。保留本页编辑并暂存？'}))
    )
      return;
    const sent = JSON.stringify(f);
    await filmApi('Edit', { film: f, base: desk.states[f.id]?.hash || null });
    if (JSON.stringify(f) === sent) {
      if (f === untouched) untouched = null;
      conflicts.delete(f);
      changedFilms.delete(f);
      dirty = changedFilms.size > 0;
      ui('Save').hidden = !dirty;
    }
    await sync();
    lock(false);
    toast('《' + f.title + '》修改已暂存');
  });
  $('[data-all]').onchange = (e) => {
    for (const f of visible) e.target.checked ? marked.add(f) : marked.delete(f);
    list();
  };
  for (const b of panel.querySelectorAll('[data-op],[data-one]'))
    b.onclick = handle(async () => {
      const op = b.dataset.one || b.dataset.op;
      if (op === 'clear') {
        marked.clear();
        list();
        return;
      }
      const ids = (b.dataset.one ? [current] : [...marked]).map((f) => f.id);
      if (ids.some(id => !id || !desk.states[id])) throw Error('请先暂存新增影片，再补全或检查资料。');
      if (op === 'retry') {
        const jobs = desk.tasks.filter(
          (t) => ids.includes(t.filmId) && t.status === 'FAILED' && t.retryable !== false,
        );
        if (!jobs.length) return toast('所选影片没有可重试的失败任务。');
        for (const t of jobs)
          await (t.kind === 'poster'
            ? posters.control(t.id, 'retry')
            : filmApi('Control', { op: 'retry', job: t.id }));
        await sync();
      } else await manage({ op, ids });
      display('tasks', '任务中心');
      taskPanel();
    });
  for (const b of panel.querySelectorAll('[data-tab]')) b.onclick = () => tab(b.dataset.tab);
  back.onclick = $('[data-close]').onclick = closePanel;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopModel();
    else if (!panel.hidden) sync();
  });
  new ResizeObserver(() => { collection.inert = compactPane() && !!view; }).observe(panel);
  new MutationObserver(() => {
    if (panel.hidden) stopModel();
    else sync();
  }).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  document.addEventListener('keydown', (e) => {
    if (panel.hidden || e.isComposing || e.defaultPrevented || document.querySelector('dialog[open]')) return;
    // Let an open native picker or the workspace menu handle its own shortcuts.
    if (e.target.closest(':is(option,select:open,.desk-menu)')) return;
    if (e.key === 'Escape' && view) {
      e.preventDefault();
      const section = e.target.closest('.film-admin details[open]');
      if (section) {
        section.open = false;
        section.querySelector('summary').focus();
        return;
      }
      closePanel();
    }
    if (e.metaKey || e.altKey || e.ctrlKey || e.target.closest('input,textarea,select,[contenteditable]'))
      return;
    if (e.key === '/') {
      e.preventDefault();
      if (view === 'add') return $('[data-import] label:not([hidden]) > :is([data-query],[data-lines])').focus();
      if (!back.hidden) {
        tab('overview');
        return $('[data-film-field="title"]').focus();
      }
      if (view && compactPane()) closePanel();
      ui('Query').focus();
    }
    if (e.key === 'n') {
      e.preventDefault();
      add();
    }
  });
  if (offline)
    for (const e of panel.querySelectorAll(
      '[data-stage],[data-auto],[data-scan],[data-tasks],[data-one],[data-op]:not([data-op="clear"])',
    ))
      (e.closest('label') || e).hidden = true;
  function message(value, passive = false) {
    ui('Status').textContent = value;
    ui('Status').toggleAttribute('data-passive', passive);
  }
  function problem(value = '') {
    error.textContent = value;
    error.hidden = !value;
    if (value) error.scrollIntoView({ block: 'nearest' });
  }
  function lock(value) {
    busy = value;
    workspace.disabled = value || !sha;
    $('.fi-modes').inert = value || !sha;
    back.disabled = $('[data-film-new]').disabled = value || !sha;
    ui('Save').disabled = ui('SaveBottom').disabled = value || !dirty || !sha;
    ui('Reload').disabled = ui('Auth').disabled = value;
  }
  function changed(f = current) {
    if (f === untouched) untouched = null;
    if (f && films.includes(f)) changedFilms.add(f);
    dirty = true;
    ui('Save').hidden = false;
    if (current && view === 'edit') sleeve();
    if (back.hidden) list();
    else updateEditorStatus();
    ui('Save').disabled = ui('SaveBottom').disabled = busy;
    message('有未保存的修改，切换影片会保留本页编辑。', true);
  }
  function cleanup(film) {
    for (const url of objectUrls.get(film) || []) URL.revokeObjectURL(url);
    objectUrls.delete(film);
    staged.delete(film);
  }
  function previewUrl(film) {
    const pending = staged.get(film);
    if (pending?.cover) return pending.cover.url;
    const src = posters.front(film) || '';
    // A local Hugo build already has a copy of the site's uploaded artwork.
    if (['localhost', '127.0.0.1'].includes(location.hostname) && src.startsWith('https:') &&
        dataTools.mediaUrl(src, window.BLOG_PAGES_MEDIA_ORIGIN)) return new URL(src).pathname;
    return src;
  }

  const query = ui('Query'), filter = $('[data-filter]'), genre = $('[data-genre]'), sort = $('[data-sort]');
  const normalize = (s) => s.normalize('NFKC').toLowerCase().trim();
  const names = new Intl.Collator('zh-CN', { numeric: true });
  const orders = {
    '-1': (a, b) => b.year - a.year,
    '1': (a, b) => a.year - b.year,
    added: (a, b) => (Date.parse(b.addedAt) || 0) - (Date.parse(a.addedAt) || 0),
    watched: (a, b) => (b.watchedAt || '').localeCompare(a.watchedAt || ''),
    name: (a, b) => names.compare(a.title, b.title),
  };
  query.addEventListener('input', list);
  filter.onchange = genre.onchange = sort.onchange = list;
  $('[data-reset]').onclick = () => {
    query.value = filter.value = genre.value = '';
    list();
    query.focus();
  };
  $('[data-empty-add]').onclick = () => {
    const title = query.value.trim();
    add();
    if (title && view === 'add') importer.searchTitle(title);
  };
  $('[data-export]').onclick = () => {
    const lines = ordered().filter(f => marked.has(f)).map(f => [f.title, f.year].filter(Boolean).join(' '));
    const file = new Blob([lines.join('\n') + '\n'], { type: 'text/plain;charset=utf-8' });
    const link = node('a');
    link.href = URL.createObjectURL(file);
    link.download = '影视片单.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  const ordered = () => orders[sort.value] ? [...films].sort(orders[sort.value]) : films;
  function updateGenres() {
    const values = [...new Set(films.flatMap(f => f.genres))].sort(names.compare);
    // Keep the active filter even if editing removes its last match.
    if (genre.value && !values.includes(genre.value)) values.push(genre.value);
    const prev = genre.value;
    if (values.length === genre.length - 1 && values.every((v, i) => genre.options[i + 1].value === v)) return;
    genre.replaceChildren(genre.options[0], ...values.map(v => new Option(v, v)));
    genre.value = prev;
  }
  function gaps(f, pair) {
    const missing = new Set(desk.states[f.id]?.gaps);
    for (const side of ['front', 'back']) {
      if (pair[side].url) missing.delete(side);
      else missing.add(side);
    }
    if (f.overview) missing.delete('overview');
    else missing.add('overview');
    return [...missing].map(k => ({ front: '正面海报', back: '背面海报', medium: '介质' })[k] || fields[k] || k);
  }
  function updateEditorStatus() {
    const i = visible.indexOf(current);
    $('[data-neighbors]').hidden = view !== 'edit' || i < 0 || visible.length < 2;
    $('[data-prev]').disabled = i <= 0;
    $('[data-next]').disabled = i < 0 || i + 1 === visible.length;
    if (view !== 'edit' || !current) return;
    const edited = changedFilms.has(current);
    $('[data-edit-state]').textContent = edited ? '未保存' :
      desk.tasks.some(t => t.filmId === current.id && t.status === 'IMPORTED') ? '待发布' : '';
    if (back.hidden) $('[data-panel-title]').textContent = current.title || '未命名影片';
    const missing = gaps(current, dataTools.posters(current));
    $('[data-gaps]').textContent = missing.length ? '缺少' + missing.join('、') : '';
    $('.fm-enrich').hidden = !back.hidden || (!missing.length && offline);
    $('[data-one=scan]').hidden = offline || !missing.length;
  }
  function stepFilm(direction) {
    const next = visible[visible.indexOf(current) + direction];
    if (!next) return;
    editFilm(next);
    const button = $(direction < 0 ? '[data-prev]' : '[data-next]');
    if (!button.disabled) button.focus({ preventScroll: true });
    if (!collection.inert) rows.get(next)?.scrollIntoView({ block: 'nearest' });
  }
  $('[data-prev]').onclick = () => stepFilm(-1);
  $('[data-next]').onclick = () => stepFilm(1);
  function marker(name, text) {
    const el = node('span');
    if (!window.adminIcon) return node('span', text);
    el.title = text;
    el.role = 'img';
    el.setAttribute('aria-label', text);
    el.append(window.adminIcon(name));
    return el;
  }

  function list() {
    const terms = normalize(query.value).split(/\s+/).filter(Boolean);
    const filtered = terms.length || filter.value || genre.value;
    const root = ui('List');
    const nodes = [];
    visible = [];
    updateGenres();
    for (const film of ordered()) {
      if (genre.value && !film.genres.includes(genre.value)) continue;
      if (terms.length) {
        const text = normalize([
          film.title, film.englishTitle, film.originalTitle, ...(film.alternativeTitles || []),
          film.id, film.tmdbId, film.imdbId, ...film.director, ...film.genres, kindLabels[film.kind], film.year,
        ].join(' '));
        if (!terms.every(term => text.includes(term))) continue;
      }
      const pair = dataTools.posters(film),
        tasks = desk.tasks.filter((j) => j.filmId === film.id);
      const draft = tasks.some((j) => j.status === 'IMPORTED'),
        running = tasks.find(active),
        problem = tasks.find(attention);
      const locked =
        Object.values(film.fieldLocks || {}).some(Boolean) || pair.front.locked || pair.back.locked;
      const restricted = [pair.front, pair.back].some(temporary);
      const missing = gaps(film, pair), incomplete = !!missing.length, unsaved = changedFilms.has(film);
      if (filter.value && !{
        incomplete, complete: !incomplete, draft, attention: problem || restricted, locked,
        missing: !pair.front.url || !pair.back.url, unsaved, public: !film.hidden, hidden: film.hidden,
        favorite: film.favorite, watched: film.watchedAt,
      }[filter.value]) continue;
      visible.push(film);
      const src = previewUrl(film);
      const status = unsaved ? '未保存' : restricted ? '授权待核验' : problem ? labels[problem.status] :
        running ? labels[running.status] : draft ? '待发布' : missing.length > 1 ? '缺 ' + missing.length + ' 项' :
        incomplete ? '缺' + missing[0] : '完整';
      let row = rows.get(film);
      if (!row) {
        row = node('div', null, 'fm-row');
        row.innerHTML =
          '<label><input type="checkbox" class="form-check-input"></label><button type="button"><span class="fm-art"></span><strong class="fm-name"></strong><small class="fm-original"></small><span class="fm-year"></span><span class="fm-credit"></span><span class="fm-duration"></span><span class="fm-state"></span></button>';
        row.querySelector('button').onclick = () => editFilm(film);
        row.querySelector('input').onchange = (e) => {
          e.target.checked ? marked.add(film) : marked.delete(film);
          list();
        };
        rows.set(film, row);
      }
      const checkbox = row.querySelector('input');
      checkbox.checked = marked.has(film);
      checkbox.setAttribute('aria-label', '选择' + film.title);
      row.querySelector('button').setAttribute('aria-current', view === 'edit' && current === film);
      const box = row.querySelector('.fm-art');
      if (src && box.firstElementChild?.getAttribute('src') !== src) {
        const img = new Image();
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.onerror = () => {
          if (img.parentNode !== box) return;
          box.textContent = film.title || 'VHS';
          box.style.background = 'var(--admin-surface-2)';
          box.style.color = 'var(--admin-text)';
        };
        img.src = src;
        box.replaceChildren(img);
      } else if (!src) {
        box.style.background = film.visual.spineColor || 'var(--admin-surface-3)';
        box.style.color = film.visual.textColor || 'var(--admin-text)';
        box.textContent = film.title || 'VHS';
      }
      const original = film.originalTitle || film.englishTitle;
      const values = [
        film.title || '未命名影片',
        original && original !== film.title ? original : kindLabels[film.kind],
        film.year || '—',
        film.director.join(' / ') || '—',
        film.runtime ? film.runtime + ' 分钟' : '—',
      ];
      const state = row.querySelector('.fm-state');
      const flags = [
        film.hidden ? ['hidden', '前台隐藏'] : film === first ? ['pin', '默认影片'] : null,
        film.favorite && ['heart', '已收藏'],
        locked && ['lock', '已锁定'],
      ].filter(Boolean);
      const stamp = [status, ...missing, ...flags].join('/');
      if (state.dataset.status !== stamp) {
        state.dataset.status = stamp;
        state.title = missing.length ? '缺少' + missing.join('、') : status;
        state.replaceChildren(...flags.map(pair => marker(...pair)), node('span', status, 'fm-progress'));
      }
      row.toggleAttribute('data-incomplete', !!problem || restricted || !pair.front.url || !pair.back.url);
      row.toggleAttribute('data-film-pending', unsaved || draft);
      row.querySelectorAll('strong,small,.fm-year,.fm-credit,.fm-duration').forEach((el, i) => {
        if (el.textContent !== String(values[i])) el.title = el.textContent = values[i];
      });
      nodes.push(row);
    }
    const keep = new Set(nodes);
    for (const el of [...root.children]) if (!keep.has(el)) el.remove();
    nodes.forEach((el, i) => {
      if (root.children[i] !== el) root.insertBefore(el, root.children[i] || null);
    });
    const selected = visible.filter(f => marked.has(f)).length;
    const outside = marked.size - selected;
    $('[data-all]').disabled = !visible.length;
    $('[data-all]').checked = !!visible.length && selected === visible.length;
    $('[data-all]').indeterminate = selected > 0 && selected < visible.length;
    $('[data-bulk]').hidden = !marked.size;
    $('[data-library-tools]').hidden = !!marked.size;
    const scope = '已选 ' + marked.size + ' 部' + (outside ? '（含筛选外 ' + outside + ' 部）' : '');
    if ($('[data-bulk] b').textContent !== scope) $('[data-bulk] b').textContent = scope;
    $('[data-op=retry]').hidden = offline || !desk.tasks.some(t => t.status === 'FAILED' &&
      t.retryable !== false && [...marked].some(f => f.id && f.id === t.filmId));
    $('[data-export]').disabled = [...marked].some(f => !f.title);
    $('[data-reset]').hidden = !filtered;
    const count = (filtered ? visible.length + ' / ' : '') + films.length + ' 部';
    if (ui('Count').textContent !== count) ui('Count').textContent = count;
    $('.fm-columns').hidden = !visible.length;
    ui('Empty').hidden = !!visible.length;
    if (!visible.length) {
      $('#filmAdminEmpty span').textContent = films.length ? '没有符合条件的影片' : '片库为空';
      const search = terms.length && !filter.value && !genre.value && (!offline || direct);
      $('[data-empty-add]').hidden = !!films.length && !search;
      $('[data-empty-add]').textContent = search ? '用此片名搜索新电影' : '添加电影';
    }
    updateEditorStatus();
  }
  function drawBackdrops() {
    const pending = staged.get(current);
    const entries = [
      ...(current.backdrops || []).map((url, index) => ({ url, index, local: false })),
      ...(pending?.backdrops || []).map((image, index) => ({ url: image.url, index, local: true })),
    ];
    ui('Backdrops').replaceChildren(
      ...entries.map((entry) => {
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
            objectUrls.set(
              current,
              urls.filter((url) => url !== entry.url),
            );
            pending.backdrops.splice(entry.index, 1);
          } else current.backdrops.splice(entry.index, 1);
          changed();
          drawBackdrops();
        });
        wrapper.append(image, remove);
        return wrapper;
      }),
    );
  }

  const fieldNames = fields;
  function fillFields() {
    const film = current;
    posters.show(film);
    paper?.show(film, film && previewUrl(film)).catch((e) => problem(e.message));
    ui('Editor').hidden = !film || view !== 'edit';

    if (!film) return;
    const task = desk.tasks.find((t) => t.filmId === film.id && t.status === 'IMPORTED');
    const stored = task && drafts.get(task.id);
    $('[data-journal-state]').textContent =
      desk.tasks.find((t) => t.filmId === film.id && t.editorial)?.editorial ||
      (desk.local
        ? '此本地预览仅管理影片和海报，专题编辑需连接独立的私有工作区。'
        : '在独立工作区编辑与审核专题。');
    const notes = $('[data-notes]');
    const summary = node('details');
    const header = node('summary', '资料来源与演职员');
    if (window.adminIcon) header.append(window.adminIcon('chevron-down'));
    summary.append(header);
    summary.append(
      node(
        'p',
        [
          film.countries?.join(' / '),
          film.originalLanguage,
          film.credits?.cast?.map((v) => v.name).join('、'),
        ]
          .filter(Boolean)
          .join(' · ') || '暂无扩展资料',
      ),
    );
    for (const [key, record] of Object.entries(stored?.sources || {}))
      summary.append(
        node(
          'p',
          (fieldNames[key] || key) +
            ' · ' +
            (record?.provider || record?.mode || '人工') +
            ' · ' +
            (record?.fetchedAt || ''),
        ),
      );
    notes.replaceChildren(summary);
    const other = $('[data-other-media]');
    other.replaceChildren();
    for (const v of [...(film.trailers || []), ...(stored?.stills || [])]) {
      if (!/^https:\/\//.test(v.url)) continue;
      const a = node('a', v.title || '预告片');
      a.href = v.url;
      a.rel = 'noopener noreferrer';
      a.target = '_blank';
      other.append(a);
    }
    const fields = {
      overview: film.overview,
      edition: film.edition,
      editionRuntime: film.editionRuntime,
      editionDate: film.editionDate,
      id: film.id,
      tmdbId: film.tmdbId || '',
      title: film.title,
      originalTitle: film.originalTitle || '',
      year: film.year,
      kind: film.kind,
      runtime: film.runtime || '',
      director: (film.director || []).join('\n'),
      genres: (film.genres || []).join('、'),
      note: film.note || '',
      detail: film.detail || '',
      watchedAt: film.watchedAt || '',
      visible: !film.hidden,
      favorite: !!film.favorite,
      relatedArticles: (film.relatedArticles || []).join('\n'),
      links: (film.links || []).map((link) => link.label + ' | ' + link.url).join('\n'),
    };
    panel.querySelectorAll('[data-film-field]').forEach((input) => {
      input.checked = input.type === 'checkbox' ? Boolean(fields[input.dataset.filmField]) : false;
      if (input.type !== 'checkbox') input.value = fields[input.dataset.filmField] ?? '';
    });
    panel.querySelectorAll('[data-film-visual]').forEach((input) => {
      input.value =
        input.dataset.filmVisual === 'spineTitle'
          ? film.visual?.spineTitle || ''
          : (film.visual?.[input.dataset.filmVisual] ??
            (input.dataset.filmVisual === 'wearIntensity'
              ? 0.12
              : input.dataset.filmVisual === 'spineColor'
                ? '#454545'
                : '#e3e0d8'));
    });
    const locks = $('[data-field-locks]');
    locks.replaceChildren();
    for (const [key, label] of Object.entries({
      title: '片名',
      originalTitle: '原名',
      runtime: '片长',
      director: '导演',
      genres: '类型',
      links: '链接',
      overview: '简介',
      edition: '版本',
      editionRuntime: '版本时长',
      editionDate: '版本日期',
      spineColor: '侧脊色',
      textColor: '文字色',
      wearIntensity: '材质',
    })) {
      const line = document.createElement('label'),
        box = document.createElement('input');
      line.className = 'film-admin-check form-switch';
      box.className = 'form-check-input';
      box.setAttribute('role', 'switch');
      box.type = 'checkbox';
      box.checked = !!film.fieldLocks?.[key];
      box.dataset.lockField = key;
      box.onchange = () => {
        (film.fieldLocks ||= {})[key] = box.checked;
        changed();
      };
      line.append(box, '锁定' + label);
      locks.append(line);
    }
    const image = ui('CoverPreview');
    const source = previewUrl(film);
    image.hidden = !source;
    image.onerror = () => {
      image.hidden = true;
      ui('CoverPlaceholder').hidden = false;
    };
    if (source) image.src = source;
    else image.removeAttribute('src');
    ui('CoverPlaceholder').hidden = Boolean(source);
    ui('Start').disabled = film.hidden || film === first;
    ui('Start').textContent = film === first ? '当前默认影片' : '设为默认影片';
    panel.querySelector('[data-film-action="move-up"]').disabled = !films[films.indexOf(film) - 1];
    panel.querySelector('[data-film-action="move-down"]').disabled = !films[films.indexOf(film) + 1];
    drawBackdrops();
    sleeve();
  }

  function render() {
    list();
    fillFields();
  }

  function setFirstVisible() {
    if (!first || first.hidden || !films.includes(first)) first = films.find((film) => !film.hidden) || null;
  }

  function parseLines(value) {
    return value
      .split(/\r?\n/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  function parseLinks(value) {
    return parseLines(value).map((line) => {
      const divider = line.indexOf('|');
      if (divider < 0) return { label: '', url: line };
      return { label: line.slice(0, divider).trim(), url: line.slice(divider + 1).trim() };
    });
  }

  panel.querySelectorAll('[data-film-field]').forEach((input) => {
    input.addEventListener('input', () => {
      if (!current) return;
      const key = input.dataset.filmField;
      const lockBox = $('[data-lock-field="' + key + '"]');
      if (lockBox) {
        lockBox.checked = true;
        (current.fieldLocks ||= {})[key] = true;
      }
      if (key === 'visible') {
        current.hidden = !input.checked;
        setFirstVisible();
        fillFields();
      } else if (input.type === 'checkbox') current[key] = input.checked;
      else if (key === 'editionRuntime') current[key] = input.value ? Number(input.value) : null;
      else if (key === 'year' || key === 'runtime') current[key] = Number(input.value) || 0;
      else if (key === 'director') current.director = parseLines(input.value);
      else if (key === 'genres')
        current.genres = input.value
          .split(/[、,，]/)
          .map((value) => value.trim())
          .filter(Boolean);
      else if (key === 'relatedArticles') current.relatedArticles = parseLines(input.value);
      else if (key === 'links') current.links = parseLinks(input.value);
      else current[key] = input.value.trim();
      if (!offline && ['title', 'director', 'originalTitle', 'tmdbId', 'id', 'year', 'kind'].includes(key))
        posters.edited(current);
      if (key === 'id') paper?.show(current, previewUrl(current)).catch((e) => problem(e.message));
      changed();
    });
  });

  panel.querySelectorAll('[data-film-visual]').forEach((input) => {
    input.addEventListener('input', () => {
      if (!current) return;
      const lockBox = $('[data-lock-field="' + input.dataset.filmVisual + '"]');
      if (lockBox) {
        lockBox.checked = true;
        (current.fieldLocks ||= {})[input.dataset.filmVisual] = true;
      }
      current.visual ||= { medium: 'vhs', wearIntensity: 0.12 };
      current.visual[input.dataset.filmVisual] =
        input.dataset.filmVisual === 'wearIntensity'
          ? Math.max(0, Math.min(0.4, Number(input.value) || 0))
          : input.value;
      changed();
    });
  });

  panel.querySelectorAll('[data-film-new]').forEach((button) => {
    button.addEventListener('click', () => {
      add();
    });
  });
  function addManual(kind = 'movie', title = '', year = new Date().getFullYear()) {
    current = {
      id: '',
      tmdbId: '',
      title,
      originalTitle: '',
      director: [],
      year,
      kind,
      runtime: 0,
      genres: [],
      note: '',
      detail: '',
      hidden: false,
      favorite: false,
      watchedAt: null,
      cover: '',
      backdrops: [],
      relatedArticles: [],
      links: [],
      visual: { medium: 'vhs', wearIntensity: 0.12 },
    };
    films.push(current);
    untouched = current;
    posters.added(current);
    if (!first) first = current;
    display('edit', kind === 'series' ? '添加剧集' : '手动添加电影', true);
    tab('overview');
    render();
    $('[data-film-field="title"]').focus({ preventScroll: true });
  }
  panel.querySelectorAll('[data-film-new-kind]').forEach((button) => {
    button.onclick = () => addManual(button.dataset.filmNewKind);
  });
  ui('Journal')?.addEventListener('click', () => {
    if (offline) return problem('影视私有服务待配置。');
    if (!current?.id) return problem('请先保存影片。');
    const dialog = document.createElement('dialog');
    dialog.className = 'film-journal-editor';
    const editor = document.createElement('iframe');
    editor.title = '影视杂志编辑';
    editor.src = '/journal/studio.html?film=' + encodeURIComponent(current.id);
    dialog.append(editor);
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      editor.contentWindow.postMessage('journal-close', location.origin);
    });
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  });
  ui('Start').addEventListener('click', () => {
    if (!current.hidden) first = current;
    changed();
    render();
  });
  panel.querySelectorAll('[data-film-action="move-up"], [data-film-action="move-down"]').forEach((button) => {
    button.addEventListener('click', () => {
      const index = films.indexOf(current);
      const next = index + (button.dataset.filmAction === 'move-up' ? -1 : 1);
      if (!films[next]) return;
      [films[index], films[next]] = [films[next], films[index]];
      changed();
      render();
    });
  });
  panel.querySelector('[data-film-action="delete"]').addEventListener('click', async () => {
    const target = current;
    if (untouched) return closePanel();
    if (
      !(await window.BlogDialog.confirm({title:'删除影片？',confirmText:'删除',danger:true,message:'从影视收藏中删除「' + (current.title || '未命名影片') + '」？已上传的图片会保留在媒体库中。'}))
    )
      return;
    if (target !== current || !films.includes(target)) return;
    posters.reset(current);
    cleanup(current);
    marked.delete(current);
    changedFilms.delete(current);
    films.splice(films.indexOf(current), 1);
    if (first === current) first = null;
    current = films[0] || null;
    setFirstVisible();
    changed();
    render();
    closePanel();
  });

  ui('CoverChoose').addEventListener('click', () => {
    if (!offline) return ui('CoverInput').click();
    $('[data-posters]').scrollIntoView({ block: 'start' });
    $('[data-credit]').focus({ preventScroll: true });
  });
  ui('CoverInput').addEventListener('change', () => {
    const file = ui('CoverInput').files[0];
    if (!file || !current) return;
    if (dataTools.posters(current).front.locked) return problem('请先解锁正面海报。');
    try {
      if (!imageTypes.includes(file.type) || file.size > 25 * 1024 * 1024)
        throw new Error('请选择 25 MiB 以内的 JPG、PNG 或 WebP 图片。');
      const pending = staged.get(current) || { cover: null, backdrops: [] };
      if (pending.cover) URL.revokeObjectURL(pending.cover.url);
      const url = URL.createObjectURL(file);
      pending.cover = { file, url };
      current.posterDerivatives = false;
      delete current.collectionPoster;
      const urls = objectUrls.get(current) || [];
      objectUrls.set(current, urls.concat(url));
      staged.set(current, pending);
      changed();
      render();
    } catch (e) {
      problem(e.message);
    } finally {
      ui('CoverInput').value = '';
    }
  });
  ui('BackdropChoose').addEventListener('click', () => ui('BackdropInput').click());
  ui('BackdropInput').addEventListener('change', () => {
    if (!current) return;
    try {
      const files = [...ui('BackdropInput').files];
      if (files.some((file) => !imageTypes.includes(file.type) || file.size > 25 * 1024 * 1024))
        throw new Error('每张剧照需为 25 MiB 以内的 JPG、PNG 或 WebP 图片。');
      const pending = staged.get(current) || { cover: null, backdrops: [] };
      const urls = objectUrls.get(current) || [];
      for (const file of files) {
        const url = URL.createObjectURL(file);
        pending.backdrops.push({ file, url });
        urls.push(url);
      }
      objectUrls.set(current, urls);
      staged.set(current, pending);
      changed();
      drawBackdrops();
    } catch (e) {
      problem(e.message);
    } finally {
      ui('BackdropInput').value = '';
    }
  });

  async function uploadPending() {
    const batch = [];
    const references = [];
    const prints = new Map();
    const storage = window.GitHubMedia?.from('media');
    for (const film of films) {
      const pending = staged.get(film);
      await posters.prepare(film, batch);
      let cover;
      const id =
        film.id ||
        dataTools.slug(film.title, new Set(films.filter((item) => item !== film).map((item) => item.id)));
      for (const [field, entries] of [
        ['cover', pending?.cover ? [pending.cover] : []],
        ['backdrops', pending?.backdrops || []],
      ]) {
        for (let index = 0; index < entries.length; index += 1) {
          const entry = entries[index];
          const blob = await imageBlob(entry.file, field === 'backdrops');
          const filename = field + '-' + crypto.randomUUID().replaceAll('-', '') + '.webp';
          const path = 'perception-films/' + id + '/' + filename;
          batch.push({
            path,
            file: new File([blob], filename, { type: 'image/webp' }),
            options: { upsert: false },
          });
          if (field === 'cover') cover = batch.at(-1);
          references.push({ film, field, path });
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
      if (direct) throw Error('请刷新后台以加载影视媒体发布组件。');
      const result = await storage.uploadBatch(batch);
      if (result.error) throw result.error;
    }
    for (const reference of references) {
      const url = storage.getPublicUrl(reference.path).data.publicUrl;
      if (reference.field === 'cover') {
        reference.film.cover = url;
        const pair = dataTools.posters(reference.film);
        pair.front = dataTools.posters({ cover: url }).front;
        reference.film.visual.posters = pair;
      } else {
        reference.film.backdrops ||= [];
        reference.film.backdrops.push(url);
      }
    }
    for (const [film, print] of prints) film.collectionPoster = print;
    return batch;
  }

  async function acceptImports(entries, publish, base) {
    if (busy || !sha || !entries.length) throw Error('请等待片单加载完成。');
    const publishNow = publish && !dirty && !!api.getGhToken();
    const next = films.slice(), prepared = [];
    lock(true);
    problem();
    try {
      // Validate the entire selection before touching the collection or the GitHub branch.
      for (const entry of entries) {
        const { film, files, existing } = await filmApi('Prepare', { entry });
        const fresh = dataTools.normalizeFilm(film);
        const old = existing && films.find((f) => f.id === existing);
        if (existing && (!old || changedFilms.has(old) || existing !== fresh.id ||
          JSON.stringify(base.find((f) => f.id === existing)) !== JSON.stringify(published.find((f) => f.id === existing))))
          throw Error('《' + fresh.title + '》已更改，请先保存本页修改后重新检索。');
        if (next.some((f) => f !== old && (f.id === fresh.id ||
          (fresh.tmdbId && f.kind !== 'series' && String(f.tmdbId) === String(fresh.tmdbId)) ||
          (fresh.imdbId && f.imdbId === fresh.imdbId))))
          throw Error('《' + fresh.title + '》已在本页，请先核对收藏或跳过该项。');
        prepared.push({ old, fresh });
        await posters.adopt(fresh, files, old);
        if (old) next[next.indexOf(old)] = fresh;
        else next.push(fresh);
      }
      const invalid = dataTools.validateCatalog({ films: next }, window.BLOG_PAGES_MEDIA_ORIGIN);
      if (invalid) throw Error(invalid);
    } catch (e) {
      for (const { fresh } of prepared) posters.reset(fresh);
      throw e;
    } finally {
      lock(false);
    }
    films = next;
    for (const { old, fresh } of prepared) {
      if (old) {
        if (old === current) current = fresh;
        if (old === first) first = fresh;
        if (marked.delete(old)) marked.add(fresh);
        posters.reset(old);
      }
      changed(fresh);
    }
    current ||= prepared[0].fresh;
    setFirstVisible();
    render();
    if (publishNow) await save();
    if (dirty && !publishNow) message(api.getGhToken() ? '已加入本页，请保存并发布。' : '已加入本页，请先授权 GitHub，再保存并发布。');
    return !dirty;
  }

  async function load() {
    if (dirty && !(await window.BlogDialog.confirm({title:'放弃修改？',confirmText:'重新加载',danger:true,message:'重新加载会舍弃尚未保存的修改，继续吗？'}))) return;
    problem();
    lock(true);
    message('正在读取影视资料…');
    try {
      const { source, sha: version } = await readCatalog(api);
      if (!version || !Array.isArray(source.films)) throw new Error('影视数据格式不正确。');
      films.forEach((f) => {
        posters.reset(f);
        cleanup(f);
      });
      untouched = null;
      published = structuredClone(source.films);
      marked.clear();
      changedFilms.clear();
      drafts.clear();
      for (const url of images.values()) if (url.startsWith('blob:')) URL.revokeObjectURL(url);
      images.clear();
      films = source.films.map(dataTools.normalizeFilm);
      for (const f of films) originals.set(f, structuredClone(f));
      sha = version;
      const normalized = dataTools.normalizeCatalog(source);
      first =
        films[normalized.startIndex] && !films[normalized.startIndex].hidden
          ? films[normalized.startIndex]
          : films.find((film) => !film.hidden) || null;
      current = first || films[0] || null;
      dirty = false;
      ui('Save').hidden = true;
      importer.refreshDestination();
      render();
      workspace.hidden = false;
      message(
        offline ? '' : '正在同步影视任务…',
        true,
      );
      await sync();
    } catch (e) {
      message('未能读取影视资料。');
      problem(e.message);
    } finally {
      lock(false);
    }
  }

  async function save() {
    if (!dirty || busy || !sha) return;
    if (drafts.size) return problem('请先在任务中心核对并发布暂存项，避免覆盖尚未发布的版本。');
    if (!api.getGhToken()) return problem('请先授权 GitHub，当前修改会保留。');
    const ids = new Set();
    for (const film of films) {
      if (!film.id && film.title) film.id = dataTools.slug(film.title, ids);
      ids.add(film.id);
    }
    const validation = dataTools.validateCatalog(
      { films, startIndex: first ? films.indexOf(first) : 0 },
      window.BLOG_PAGES_MEDIA_ORIGIN,
    );
    if (validation) {
      current = films.find((film) => validation.startsWith((film.title || '未命名影片') + ' · ')) || current;
      render();
      return problem(validation);
    }
    if (!films.some((film) => !film.hidden) && !(await window.BlogDialog.confirm({title:'保存空片库？',confirmText:'继续保存',message:'目前没有公开影片，前台将显示空状态。继续保存吗？'})))
      return;
    problem();
    lock(true);
    let restore;
    try {
      if (
        films.some((f) => Object.values(f.visual?.posters || {}).some((m) => m.assetId)) &&
        !(await window.BlogDialog.confirm({title:'发布影片？',confirmText:'确认发布',message:'已核对两个印刷面的影片归属、构图差异、署名、存储与公开许可，确认发布？'}))
      )
        return;
      paper?.cancel();
      if (
        films.some((f) => staged.has(f)) &&
        !(await window.BlogDialog.confirm({title:'核对图片授权',confirmText:'确认授权',message:'已确认上传的封面和剧照属于本片，允许存储及公开展示？'}))
      )
        return;
      const working = films.map((f) => structuredClone(f));
      restore = () =>
        films.forEach((f, i) => {
          for (const key in f) delete f[key];
          Object.assign(f, working[i]);
        });
      const batch = await uploadPending();
      // This point is reached only after the explicit publication and artwork rights prompt.
      if (direct) for (const film of films) {
        for (const face of Object.values(film.visual?.posters || {})) delete face.previewOnly;
      }
      const invalid = dataTools.validateCatalog({ films }, window.BLOG_PAGES_MEDIA_ORIGIN);
      if (invalid) throw Error(invalid);
      const json =
        JSON.stringify({ startIndex: first ? Math.max(0, films.indexOf(first)) : 0, films }, null, 2) + '\n';
      if (new TextEncoder().encode(json).length > 950000)
        throw new Error('影视资料接近 1 MB，请压缩封面后再保存。');
      message('正在提交影视资料到 GitHub…');
      const saved = window.GitHubMedia?.saveFilms
        ? await window.GitHubMedia.saveFilms(json, batch, sha)
        : await api.ghFetch(api.path, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: '更新感知页影视收藏', content: api.base64Encode(json), sha }),
          });
      if (!saved.content?.sha) throw new Error('未取得新版本，请核对仓库后重新加载。');
      sha = saved.content.sha;
      restore = null;
      published = JSON.parse(json).films;
      for (const film of films) {
        paper?.complete(film);
        if (staged.has(film)) cleanup(film);
      }
      for (const film of films) posters.reset(film, direct ? images : null);
      dirty = false;
      changedFilms.clear();
      importer.refreshDestination();
      render();
      ui('Save').hidden = true;
      message('已提交 ' + saved.commit.sha.slice(0, 7) + '，站点构建完成后生效。');
      api.showToast('影视收藏已提交', 'success');
    } catch (e) {
      restore?.();
      message('修改仍保留在本页。');
      problem(e.status === 409 ? '仓库已更新，请重新加载后重做冲突修改。' : '保存失败。' + e.message);
    } finally {
      lock(false);
    }
  }

  ui('Reload').addEventListener('click', load);
  ui('Auth').addEventListener('click', async () => {
    lock(true);
    try {
      await window.GitHubMedia.authorize();
      api.updateGhAuthStatus();
      ui('Auth').hidden = !back.hidden && Boolean(api.getGhToken());
      problem();
      if (!dirty && !untouched) await load();
      else message('已授权，可保存当前修改。');
    } catch (e) {
      problem(e.message);
    } finally {
      lock(false);
    }
  });
  ui('Save').addEventListener('click', save);
  ui('SaveBottom').addEventListener('click', save);
  window.addEventListener('beforeunload', (event) => {
    if (dirty) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  return load();
}
