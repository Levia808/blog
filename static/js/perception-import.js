// Only imported by the film administrator. Persisted jobs and film data stay on the service.
const labels = {
  QUEUED: '排队中',
  ENRICHING: '后台补全中',
  PAUSED: '已暂停',
  PAUSING: '正在暂停',
  COMPLETED: '已完成',
  NEEDS_ATTENTION: '待处理',
  RESOLVING: '核对影片',
  NEEDS_SELECTION: '选择版本',
  ALREADY_EXISTS: '已收藏',
  FETCHING_METADATA: '读取资料',
  FETCHING_MEDIA: '准备双面海报',
  PREPARING_VISUALS: '提取侧脊颜色',
  VALIDATING: '校验中',
  READY_TO_IMPORT: '可导入',
  PARTIALLY_COMPLETED: '部分就绪',
  IMPORTED: '待发布',
  FAILED: '未完成',
  CANCELLED: '已取消',
};
const fields = {
  id: '影片编号',
  kind: '作品类型',
  front: '正面',
  back: '背面',
  posters: '双面海报',
  edition: '发行版本',
  editionDate: '发行日期',
  editionRuntime: '版本片长',
  note: '列表短文案',
  detail: '观影手记',
  relatedArticles: '相关文章',
  favorite: '收藏标记',
  watchedAt: '观影日期',
  hidden: '显示状态',
  fieldLocks: '字段保护',
  backdrops: '剧照',
  spineTitle: '侧脊文字',
  spineColor: '侧脊色',
  textColor: '文字色',
  wearIntensity: '材质',
  paperWear: '纸张设置',
  title: '片名',
  year: '年份',
  director: '导演',
  imdbId: 'IMDb ID',
  tmdbId: 'TMDB ID',
  originalTitle: '原片名',
  englishTitle: '英文名',
  alternativeTitles: '别名',
  overview: '简介',
  releaseDate: '上映日期',
  tagline: '标语',
  credits: '演职员',
  genres: '类型',
  runtime: '时长',
  originalLanguage: '原声',
  countries: '地区',
  companies: '制作公司',
  ratings: '评分',
  links: '资料链接',
  trailers: '预告片',
  'visual.spineColor': '侧脊色',
  'visual.textColor': '文字色',
  'visual.medium': '介质',
  'visual.wearIntensity': '材质',
  visual: '侧脊配色',
};
const faces = { front: '正面', back: '背面' };
const previewable = (j) => ['READY_TO_IMPORT', 'PARTIALLY_COMPLETED'].includes(j.status);
const ready = (j) => previewable(j) && j.canConfirm !== false;
const active = (j) =>
  [
    'QUEUED',
    'RESOLVING',
    'FETCHING_METADATA',
    'FETCHING_MEDIA',
    'PREPARING_VISUALS',
    'VALIDATING',
    'ENRICHING',
    'PAUSING',
  ].includes(j.status);
const retryable = (j) => (j.status === 'FAILED' && j.retryable !== false) || (ready(j) && j.mediaFailure);
const pending = (j) => j.status === 'IMPORTED' && !j.published;
function show(v) {
  if (Array.isArray(v)) return v.map(show).filter(Boolean).join(' / ');
  if (v && typeof v === 'object')
    return v.name || v.label || Object.values(v).map(show).filter(Boolean).join(' · ');
  return v ?? '';
}
function el(name, content = '', cls = '') {
  const node = document.createElement(name);
  if (cls) node.className = cls;
  if (content !== undefined) node.textContent = content;
  return node;
}
function button(label, fn, cls = 'btn') {
  const b = el('button', label, cls);
  b.type = 'button';
  b.onclick = fn;
  return b;
}
function check(label, checked = false, toggle = false) {
  const line = el('label', '', 'film-admin-check'),
    box = el('input');
  box.type = 'checkbox';
  if (toggle) {
    line.classList.add('form-switch');
    box.className = 'form-check-input';
    box.setAttribute('role', 'switch');
  }
  box.checked = checked;
  line.append(box, label);
  return line;
}
function thumbnail(src, alt) {
  const img = el('img');
  img.alt = alt;
  img.decoding = 'async';
  img.loading = 'lazy';
  img.src = src;
  return img;
}
function details(parent, title) {
  const d = el('details');
  const summary = el('summary', title);
  if (window.adminIcon) summary.append(window.adminIcon('chevron-down'));
  d.append(summary);
  parent.append(d);
  return d;
}
function anchor(label, url) {
  const a = el('a', label);
  if (/^https:\/\//.test(url)) {
    a.href = url;
    a.rel = 'noopener noreferrer';
    a.target = '_blank';
  }
  return a;
}
export { filmApi, labels, active, fields };
const remote = !!document.querySelector('.film-admin[data-film-remote]');
const editor = remote ? crypto.randomUUID() : null;
async function filmApi(name, p = {}, signal, group = 'import') {
  const local = location.origin === 'http://127.0.0.1:1313' && sessionStorage.getItem('journal-local');
  const token = local || (await window.Auth?.session())?.access_token;
  if (!token) throw Error('需要管理员登录。');
  const base = remote ? 'https://blog-music-api.onrender.com' : local ? 'http://127.0.0.1:4197' : '';
  const response = await fetch(base + '/api/journal/' + group + name, {
    credentials: 'omit',
    redirect: 'error',
    method: 'POST',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(remote ? 90000 : 45000)]) : AbortSignal.timeout(120000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ id: 'import', ...p, ...(remote ? { editor } : {}) }),
  }).catch((error) => {
    if (!remote || signal?.aborted) throw error;
    throw Error('影视服务暂时无法连接，请稍后重试或选择手动录入。');
  });
  const result = await response.json().catch(() => null);
  if (remote && !response.ok) {
    const message = response.status === 401 || response.status === 403
      ? '请重新登录博客超级管理员账号。'
      : '影视服务暂不可用，请稍后重试或选择手动录入。';
    throw Object.assign(Error(result?.error || message), { status: response.status });
  }
  if (!result || !response.ok) throw Error(result?.error || '影视服务不可用，已保存的任务可稍后继续。');
  return result;
}
export function filmImport(root, host) {
  function api(name, options, signal) {
    if (remote && (name === 'Start' || name === 'Search')) options.catalog = host.catalog();
    return filmApi(name, options, signal);
  }
  const get = (k) => root.querySelector('[data-' + k + ']'),
    modes = root.closest('.film-admin').querySelector('.fi-modes'),
    single = modes.querySelector('[data-single]'),
    multi = modes.querySelector('[data-batch-mode]'),
    query = get('query'),
    lines = get('lines'),
    list = root.querySelector('#fi-options'),
    more = get('more'),
    reselect = get('reselect'),
    searchButton = get('search-film'),
    previews = new Map();
  const results = get('results'),
    feedback = get('feedback'),
    guide = get('guide'),
    singleGuide = remote ? '同名电影可加年份，如「沙丘 2021」。也支持 TMDB ID 和 IMDb 链接，结果临时保留。' : guide.textContent,
    error = get('error');
  let submitting = null,
    canPublish = false,
    batch = false,
    seq = 0,
    timer,
    controller,
    searching = false,
    poll,
    options = [],
    cursor = -1,
    jobs = [],
    locked = false,
    fixture = false,
    localPreview = false,
    automatic, base, alternate,
    edits = new Map();
  const actions = get('actions');
  function problem(message = '') {
    error.hidden = !message;
    error.textContent = message;
  }
  const guard = (fn) => async (e) => {
    if (locked) return;
    const b = e?.currentTarget;
    try {
      if (b) b.disabled = true;
      problem();
      await fn(e);
    } catch (err) {
      if (err.name !== 'AbortError') problem(err.message);
    } finally {
      if (b === get('search-film')) countLines();
      else if (b && b !== get('publish')) b.disabled = false;
    }
  };
  function clearOptions() {
    list.replaceChildren();
    list.hidden = more.hidden = true;
    results.hidden = false;
    reselect.textContent = '重选版本';
    searchButton.textContent = batch ? '解析片单' : '搜索';
    query.setAttribute('aria-expanded', 'false');
    query.removeAttribute('aria-activedescendant');
    root.removeAttribute('data-no-match');
    cursor = -1;
    options = [];
  }
  function stop() {
    submitting = null;
    results.inert = false;
    seq++;
    clearTimeout(timer);
    clearTimeout(poll);
    controller?.abort();
    searching = false;
    clearOptions();
  }
  function hide() {
    root.hidden = true;
    clearTimeout(poll);
  }
  function countLines() {
    const entries = lines.value.split(/\r?\n/).map(s => s.trim().normalize('NFKC')).filter(Boolean);
    const count = new Set(entries).size;
    const duplicates = entries.length - count;
    const tooLong = entries.some(s => s.length > 500);
    get('line-count').textContent = [
      duplicates ? '重复 ' + duplicates + ' 行' : '',
      tooLong ? '每行限 500 字' : '',
      count + ' / 25 部',
    ].filter(Boolean).join(' · ');
    lines.setAttribute('aria-invalid', count > 25 || tooLong);
    searchButton.disabled = host.offline || (batch ? !count || count > 25 || tooLong : !query.value.trim());
    get('resume').hidden = batch || !!query.value.trim() || !get('resumable').childElementCount;
  }
  function mode(isBatch, restore = false) {
    if (locked) return;
    const previous = restore ? alternate : null;
    // Keep unfinished edits with their own results, without carrying paid generation consent across modes.
    if (isBatch !== batch) alternate = { jobs, automatic, base, edits };
    stop();
    batch = isBatch;
    automatic = previous?.automatic;
    base = previous?.base;
    edits = previous?.edits || new Map();
    get('generate').checked = get('cost').checked = false;
    feedback.textContent = '';
    problem();
    single.setAttribute('aria-pressed', !batch);
    multi.setAttribute('aria-pressed', batch);
    lines.parentElement.hidden = !batch;
    query.parentElement.hidden = batch;
    get('batch-options').hidden = !batch;
    searchButton.textContent = batch ? '解析片单' : '搜索';
    guide.textContent = batch ? '每行一个片名、ID 或链接。相同的行会自动合并，解析后可逐项核对。' : fixture ? '使用本地示例片库。同名电影可以加年份区分。' : singleGuide;
    countLines();
    draw(previous?.jobs || []);
    if (previous?.jobs.length) guard(update)();
    else if (restore && !batch && query.value.trim()) guard(submitSearch)();
    (batch ? lines : query).focus({ preventScroll: true });
  }
  function artwork(preview) {
    const art = el('span', '', 'fm-art');
    if (preview) art.append(thumbnail('data:image/webp;base64,' + preview, ''));
    else if (window.adminIcon) art.append(window.adminIcon('film'));
    return art;
  }
  function candidate(item, fn) {
    const b = button('', guard(fn), 'fi-choice');
    const copy = el('span', '', 'fi-name');
    const title = el('strong', item.title);
    title.append(el('time', item.year || '年份未知'));
    copy.append(title);
    const subtitle = [item.originalTitle !== item.title && item.originalTitle, show(item.director)]
      .filter(Boolean).join(' · ');
    if (subtitle) copy.append(el('small', subtitle));
    const meta = el('span', '', 'fi-id');
    if (host.inCollection(item.tmdbId)) meta.append(el('small', '已在片库', 'fi-known'));
    meta.append(el('small', 'TMDB ' + item.tmdbId));
    b.append(artwork(item.preview || previews.get(item.tmdbId)), copy, meta);
    if (window.adminIcon) b.append(window.adminIcon('chevron-right'));
    return b;
  }
  function highlight(index) {
    cursor = index;
    options.forEach((b, i) => b.setAttribute('aria-selected', i === index));
    query.setAttribute('aria-activedescendant', options[index].id);
    options[index].scrollIntoView({ block: 'nearest' });
    searchButton.textContent = '选择';
  }
  function choices(container, items, fn, combo = false, selected = -1) {
    const limit = selected < 5 ? 5 : items.length;
    for (const [index, item] of items.entries()) {
      const b = candidate(item, () => fn(item));
      if (combo) {
        b.role = 'option';
        b.setAttribute('aria-selected', 'false');
        b.id = 'film-choice-' + index;
        b.tabIndex = -1;
        options.push(b);
      }
      b.hidden = index >= limit;
      container.append(b);
    }
    if (!combo) {
      if (items.length > limit) container.append(button('显示其余 ' + (items.length - limit) + ' 部', (event) => {
        const extra = container.querySelectorAll('.fi-choice[hidden]');
        for (const b of extra) b.hidden = false;
        extra[0].focus();
        event.currentTarget.remove();
      }));
      return;
    }
    more.hidden = items.length <= limit;
    more.textContent = '显示其余 ' + Math.max(0, items.length - limit) + ' 部';
    if (selected >= 0) highlight(selected);
  }
  function expandOptions() {
    more.hidden = true;
    for (const b of options) b.hidden = false;
  }
  more.onclick = () => {
    const first = options.findIndex(b => b.hidden);
    expandOptions();
    query.focus({ preventScroll: true });
    highlight(first);
  };
  function showMatches(items, message, selected = -1) {
    feedback.textContent = message || '找到 ' + items.length + ' 部电影，选择要添加的版本';
    list.hidden = false;
    searchButton.textContent = '收起';
    query.setAttribute('aria-expanded', 'true');
    choices(list, items, (item) => {
      query.focus({ preventScroll: true });
      if (item.tmdbId === jobs[0]?.chosenId) return dismissMatches();
      return start(item.tmdbId);
    }, true, selected);
  }
  function dismissMatches() {
    stop();
    feedback.textContent = '';
    query.focus({ preventScroll: true });
  }
  reselect.onclick = () => {
    if (!list.hidden) return dismissMatches();
    const { candidates, chosenId } = jobs[0];
    results.hidden = true;
    reselect.textContent = '返回预览';
    query.focus({ preventScroll: true });
    showMatches(candidates, '', candidates.findIndex(item => item.tmdbId === chosenId));
  };
  function submitSearch() {
    if (batch) return start();
    if (options.length) return;
    if (!query.value.trim()) throw Error('请先填写片名、ID 或链接。');
    if (
      submitting || searching ||
      jobs.some((j) => j.input === query.value.trim() && (active(j) || ready(j) || pending(j)))
    )
      return;
    change();
    clearTimeout(timer);
    return search();
  }
  async function search() {
    const input = query.value.trim();
    if (!input || locked) return;
    const n = seq;
    controller = new AbortController();
    searching = true;
    feedback.textContent = remote ? '正在检索 TMDB，首次连接可能需要几十秒…' : '正在检索…';
    try {
      const r = await api('Search', { input, instant: true }, controller.signal);
      if (n !== seq) return;
      if (['UNIQUE_MATCH', 'ALREADY_EXISTS'].includes(r.status)) {
        const f = r.candidates[0];
        feedback.textContent = [f.title, f.originalTitle, f.year, '正在准备资料'].filter(Boolean).join(' · ');
        return await start(null, false, true);
      }
      if (!r.candidates.length) {
        feedback.textContent = r.message || '没找到电影，可以换个片名或手动录入。';
        if (r.status === 'NO_MATCH') root.setAttribute('data-no-match', '');
        return;
      }
      showMatches(r.candidates, r.message);
      const thumbs = await api('Thumbs', { input }, controller.signal).catch(() => []);
      if (n === seq)
        thumbs.forEach((v, i) => {
          if (v.preview && v.tmdbId === r.candidates[i]?.tmdbId) {
            previews.set(v.tmdbId, v.preview);
            options[i]?.firstElementChild.replaceWith(artwork(v.preview));
          }
        });
    } catch (e) {
      if (seq === n) {
        feedback.textContent = '';
        problem(e.message);
      }
    } finally {
      if (seq === n) searching = false;
    }
  }
  function change() {
    previews.clear();
    const old = automatic;
    automatic = null;
    stop();
    problem();
    draw([]);
    feedback.textContent = '';
    countLines();
    if (old && (active(old) || previewable(old)))
      api('Control', { job: old.id, op: 'cancel' }).catch(() => {});
    if (!batch && query.value.trim()) timer = setTimeout(search, 330);
  }
  async function start(choice, refresh = false, auto = false) {
    const input = (batch ? lines : query).value.trim();
    if (!input) throw Error(batch ? '请先输入片单，每行一部。' : '请先填写片名、ID 或链接。');
    if (
      !choice &&
      !refresh &&
      (submitting === input ||
        (!batch &&
          jobs.length === 1 &&
          jobs[0].input === input &&
          (active(jobs[0]) || ready(jobs[0]) || pending(jobs[0]))))
    )
      return;
    stop();
    problem();
    const n = seq;
    if (jobs.length) results.inert = true;
    if (!auto) feedback.textContent = batch ? '正在解析片单…' : '正在核对影片…';
    submitting = input;
    if (remote) base = host.catalog().films;
    let r;
    try {
      r = await api('Start', {
        input,
        choice,
        refresh,
        requestId: crypto.randomUUID(),
        progressive: !remote,
        parallel: batch ? +get('concurrency').value : undefined,
      });
    } catch (err) {
      if (seq !== n) return;
      feedback.textContent = '';
      throw err;
    } finally {
      if (seq === n) {
        results.inert = false;
        submitting = null;
      }
    }
    if (seq !== n) {
      if (auto) api('Control', { job: r[0].id, op: 'cancel' }).catch(() => {});
      return;
    }
    automatic = auto ? r[0] : null;
    draw(r);
    host.sync();
  }
  async function update() {
    const n = seq,
      ids = jobs.map((j) => j.id);
    const known = Object.fromEntries(jobs.map((j) => [j.id, j.rev]));
    let r;
    try {
      r = await api('Status', { ids, known });
    } catch (error) {
      if (remote && [401, 403, 404, 410].includes(error.status)) {
        if (n === seq) draw([]);
      } else if (n === seq && !root.hidden && jobs.some(active)) poll = setTimeout(guard(update), 3500);
      throw error;
    }
    if (n !== seq) return;
    const wasActive = jobs.some(active);
    draw(jobs.map((j) => r.jobs.find((v) => v.id === j.id && v.rev > j.rev) || j));
    if (wasActive && !jobs.some(active)) host.sync();
  }
  async function control(j, op, choice) {
    const n = seq;
    const r = await api('Control', { job: j.id, op, choice });
    if (n === seq) draw(jobs.map((v) => (v.id === r.id && r.rev >= v.rev ? r : v)));
    host.sync();
  }
  function mediaWarning(box, text, retry) {
    const warning = el('div', '', 'fi-warning');
    warning.setAttribute('role', 'alert');
    warning.append(el('p', text), button('重新选择海报', retry));
    box.querySelector('.fi-warning')?.remove();
    box.prepend(warning);
    warning.scrollIntoView({ block: 'nearest' });
  }
  async function media(j, side, op, params = {}) {
    const n = seq;
    const e = edits.get(j.id);
    if (e?.[side]?.locked || (op === 'swap' && e?.back?.locked)) throw Error('请先解除该面的锁定。');
    feedback.textContent = '正在核对图片与授权…';
    let r;
    try {
      r = await api('Media', { job: j.id, rev: j.rev, side, op, ...params });
    } catch (err) {
      if (n !== seq) return;
      const box = results.querySelector('[data-job="' + j.id + '"]');
      if (box && /相同或过于相似|不同构图|近似重复/.test(err.message)) {
        const options = box.querySelector('.fi-media');
        mediaWarning(box, err.message, () => {
          for (let fold = options; fold && fold !== box; fold = fold.parentElement)
            if (fold.tagName === 'DETAILS') fold.open = true;
          const target = options.querySelector(
            op === 'upload' ? 'input[type=file][data-side="' + side + '"]' : '.fi-pool',
          );
          if (op === 'upload' && target) {
            target.closest('details').open = true;
            target.focus();
            target.click();
          } else {
            const next = target?.querySelector('button:enabled') || options.querySelector('summary');
            next?.focus();
            (target || options).scrollIntoView({ block: 'center' });
          }
        });
        return;
      }
      throw err;
    } finally {
      if (n === seq) feedback.textContent = '';
    }
    if (op === 'upload' && e?.[side]) e[side].locked = true;
    if (n === seq) {
      draw(jobs.map((v) => (v.id === r.id ? r : v)));
      const box = results.querySelector('[data-job="' + j.id + '"]');
      const options = box?.querySelector('.fi-media');
      if (options) {
        const parent = options.parentElement.closest('details');
        if (parent) parent.open = true;
        if (!j.posterConflict) options.open = true;
        else {
          box.scrollIntoView({ block: 'nearest' });
          if (jobs.length === 1) get('confirm').focus({ preventScroll: true });
          host.toast('两面海报已通过校验，请确认影片资料。');
        }
      }
      host.sync();
    }
  }
  function input(parent, label, type = 'text') {
    const l = el('label', label),
      i = el('input');
    i.type = type;
    l.append(i);
    parent.append(l);
    return i;
  }
  function uploadPosters(options, currentJob, edit) {
    const upload = details(options, '从本地选择海报文件');
    const credit = input(upload, '公开署名'),
      license = input(upload, '授权依据'),
      allowed = check('确认素材属于本片且允许存储和公开展示');
    upload.append(allowed);
    for (const [side, label] of Object.entries(faces)) {
      const file = input(upload, '上传' + label, 'file');
      file.dataset.side = side;
      file.accept = 'image/jpeg,image/png,image/webp';
      file.disabled = !edit[side];
      file.onchange = guard(async () => {
        const image = file.files[0];
        file.value = '';
        if (!image) return;
        if (
          !allowed.firstChild.checked ||
          !credit.value.trim() ||
          !license.value.trim() ||
          image.size > 16 * 1024 * 1024
        )
          throw Error('请填写署名、授权依据，确认权限并选择 16 MiB 内的图片。');
        const bytes = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result.split(',')[1]);
          reader.onerror = reject;
          reader.readAsDataURL(image);
        });
        const current = await currentJob();
        if (!file.isConnected) return;
        await media(current, side, 'upload', {
          bytes,
          mime: image.type,
          allowed: true,
          credit: credit.value,
          license: license.value,
        });
      });
    }
  }
  function posterRepair(box, j) {
    const targets = Object.keys(faces).filter((k) => j.selection?.[k]);
    const chosen = targets.includes('back') ? 'back' : targets[0];
    if (!chosen) return;
    const pair = el('div', '', 'fi-pair fi-repair-pair');
    const controls = el('div', '', 'fi-repair-actions');
    const picker = el('div', '', 'fi-media fi-repair');
    const online = el('div');
    online.hidden = true;
    const pool = el('div', '', 'fi-pool');
    const hint = el('p', '', 'hint');
    hint.setAttribute('role', 'status');
    const uploadActions = Object.fromEntries(targets.map((k) => [k, true]));
    let side = chosen;
    let job = j;
    let loading;
    const candidates = () =>
      (job.found || []).filter((row) => !Object.values(job.selection).includes(row.sourceId));
    const display = () => {
      for (const b of controls.querySelectorAll('button'))
        b.setAttribute('aria-pressed', String(b.dataset.side === side));
      pool.replaceChildren();
      for (const row of candidates()) {
        const figure = el('figure');
        const use = button(
          '用作' + faces[side],
          guard(() => media(job, side, 'choose', { sourceId: row.sourceId })),
        );
        use.disabled = !!loading;
        use.className = 'fi-repair-choice';
        use.setAttribute('aria-label', '用作' + faces[side] + '，候选 ' + (pool.childElementCount + 1));
        use.prepend(thumbnail('data:image/webp;base64,' + row.preview, ''));
        figure.append(use, el('figcaption', [row.credit, row.language].filter(Boolean).join(' · ')));
        pool.append(figure);
      }
    };
    const refresh = button(
      '重新搜索候选',
      guard(async () => {
        if (loading) return;
        hint.textContent = '正在查找不同构图的海报…';
        const n = seq;
        try {
          loading = new AbortController();
          for (const b of pool.querySelectorAll('button')) b.disabled = true;
          const updated = await api(
            'Media',
            { job: job.id, rev: job.rev, side, op: 'refetch' },
            loading.signal,
          );
          if (n !== seq || !box.isConnected || updated.rev <= job.rev) return;
          job = updated;
          jobs = jobs.map((v) => (v.id === job.id ? job : v));
          box.dataset.rev = job.rev;
          hint.textContent = candidates().length
            ? '请选择一张替换' + faces[side] + '。'
            : '没有更多候选，可上传授权图片。';
          host.sync();
        } catch (error) {
          hint.textContent =
            error.name === 'AbortError' ? '已停止搜索。' : error.message + ' 也可以上传授权图片。';
        } finally {
          loading = null;
          display();
        }
      }),
    );
    for (const k of targets) {
      const row = j.found?.find((r) => r.sourceId === j.selection[k]);
      const figure = el('figure');
      if (row) figure.append(thumbnail('data:image/webp;base64,' + row.preview, faces[k] + '海报'));
      figure.append(el('figcaption', faces[k]));
      pair.append(figure);
      const change = button('重选' + faces[k], () => {
        side = k;
        online.hidden = false;
        display();
        if (!candidates().length && !loading) refresh.click();
        else if (!loading) hint.textContent = '请选择一张替换' + faces[side] + '。';
      });
      change.setAttribute('aria-pressed', 'false');
      change.dataset.side = k;
      if (k === chosen) change.dataset.default = '';
      controls.append(change);
    }
    const intro = el('div');
    intro.append(
      el('strong', j.core.title + ' · ' + j.core.year),
      el('p', '更换其中一面，另一面和影片资料会保留。', 'hint'),
      controls,
    );
    const top = el('div', '', 'fi-repair-top');
    top.append(pair, intro);
    uploadPosters(
      picker,
      async () => {
        // Local files take priority over a slow candidate search. Recover its latest
        // revision if the server already returned the new candidates.
        if (loading) {
          loading.abort();
          const {
            jobs: [latest],
          } = await api('Status', { ids: [job.id] });
          if (!latest?.posterConflict) throw Error('任务已更新，请从任务中心重新打开。');
          job = latest;
        }
        return job;
      },
      uploadActions,
    );
    online.append(hint, pool, refresh);
    picker.append(online);
    if (remote) picker.append(el('p', '更换候选后请重新核对海报许可。', 'hint'));
    else if (j.previewOnly) picker.append(el('p', 'TMDB 海报仅供本机临时预览，公开使用权限待核验。', 'hint'));
    box.append(top, picker);
  }
  function preview(box, j) {
    const f = j.film,
      editing = previewable(j);
    const edit = edits.get(j.id) || {
      id: j.id,
      values: {},
      locks: [],
      fields: j.changes?.filter((c) => c.selected).map((c) => c.key),
    };
    if (j.changes) edit.fields = (edit.fields || []).filter((key) => j.changes.some((c) => c.key === key));
    edit.rev = j.rev;
    edits.set(j.id, edit);
    const summary = el('div', '', 'fi-summary'),
      pair = el('div', '', 'fi-pair'),
      info = el('div', '', 'fi-copy');
    const images = {};
    for (const [side, name] of Object.entries(faces)) {
      const m = f.visual.posters[side],
        row = j.found?.find((x) => x.sourceId === m.sourceId);
      const fig = el('figure');
      const img = row
        ? thumbnail('data:image/webp;base64,' + row.preview, f.title + ' · ' + name)
        : m.url
          ? thumbnail(host.image(m), name)
          : el('span', side === 'front' ? f.title : '资料模板');
      fig.append(img, el('figcaption', name + (m.url ? '' : '待补全')));
      images[side] = img;
      pair.append(fig);
    }
    const spine = el('div', f.title, 'fi-spine');
    spine.setAttribute('aria-hidden', 'true');
    spine.style.background = f.visual.spineColor;
    spine.style.color = f.visual.textColor;
    pair.append(spine);
    const title = el('h5', f.title);
    if (f.year) title.append(el('time', f.year));
    info.append(title);
    if (f.originalTitle && f.originalTitle !== f.title) info.append(el('p', f.originalTitle));
    const facts = [show(f.director), f.runtime && f.runtime + ' 分钟', show(f.genres)].filter(Boolean);
    if (facts.length) info.append(el('p', facts.join(' · ')));
    if (f.overview && jobs.length === 1) info.append(el('p', f.overview, 'fi-synopsis'));
    if (j.missing?.length) info.append(el('small', '待补全 · ' + j.missing.join('、')));
    summary.append(pair, info);
    box.append(summary);
    if (remote && Object.values(f.visual.posters).some((m) => m.previewOnly)) {
      // A new selection requires a fresh, film-specific rights confirmation.
      const selection = JSON.stringify(j.selection);
      if (edit.selection !== selection) edit.allowArt = false;
      edit.selection = selection;
      const approval = check('已确认所选海报可存储并公开展示，随资料保存', edit.allowArt);
      approval.firstChild.onchange = (event) => { edit.allowArt = event.target.checked; };
      info.append(approval, el('p', '不勾选时只导入资料，保留已有海报。', 'hint'));
    }
    if (j.previewOnly && f.cover) info.append(el('p', '海报仅供本机临时预览，公开使用权限待核验。', 'hint'));
    if (!j.canConfirm && !j.existing) info.append(el('p', '需要正面海报，请重试或上传授权图片。', 'hint'));
    if (j.warnings?.length) info.append(el('p', show(j.warnings), 'hint'));
    if (j.changes && editing) {
      const delta = details(box, '核对更新 · 默认只补全空缺');
      for (const c of j.changes) {
        const l = check(
          (fields[c.key] || c.key) + '　' + (show(c.old) || '空') + ' → ' + show(c.value),
          edit.fields.includes(c.key),
        );
        l.firstChild.onchange = (e) => {
          edit.fields = edit.fields.filter((v) => v !== c.key);
          if (e.target.checked) edit.fields.push(c.key);
        };
        delta.append(l);
      }
      if (!j.changes.length) delta.append(el('p', '基础资料没有差异。'));
    }
    const doc = details(box, '影片资料与来源');
    const table = el('dl');
    doc.append(table);
    const item = (key, value) => {
      if (show(value)) table.append(el('dt', key), el('dd', show(value)));
    };
    for (const k of [
      'overview',
      'tagline',
      'englishTitle',
      'alternativeTitles',
      'releaseDate',
      'countries',
      'originalLanguage',
      'companies',
      'edition',
      'editionRuntime',
      'editionDate',
    ])
      item(fields[k] || { edition: '版本', editionRuntime: '版本片长', editionDate: '版本日期' }[k], f[k]);
    for (const [k, label] of Object.entries({
      writers: '编剧',
      cast: '主演',
      cinematographers: '摄影',
      editors: '剪辑',
      composers: '配乐',
    }))
      item(label, f.credits?.[k]);
    item(
      '评分',
      f.ratings
        ?.map(
          (r) => r.provider + ' ' + r.value + ' / ' + r.scale + ' · ' + r.voteCount + ' 票 · ' + r.fetchedAt,
        )
        .join('  ') || '暂无可核验评分',
    );
    item('剧照', j.stills?.length ? j.stills.length + ' 张候选' : '暂无授权剧照');
    for (const a of [...(f.links || []), ...(f.trailers || []), ...(j.stills || [])])
      doc.append(anchor(a.label || a.title, a.url));
    const records = details(doc, '字段来源与授权');
    for (const [k, v] of Object.entries(j.provenance))
      records.append(
        el(
          'p',
          (fields[k] || k) +
            ' · ' +
            (v.provider === 'fixture' ? '本地测试' : v.provider || '人工') +
            ' · ' +
            v.fetchedAt,
        ),
      );
    for (const r of j.found || []) {
      const role = Object.keys(faces).find((side) => j.selection?.[side] === r.sourceId);
      const record = el(
        'p',
        [role ? faces[role] : '候选', r.credit, r.license, r.width + ' × ' + r.height].join(' · '),
      );
      if (!fixture && r.url) record.append(' ', anchor('查看原图来源', r.url));
      records.append(record);
    }
    if (!editing) return;
    const options = details(box, '双面海报与侧脊设置');
    options.className = 'fi-media';
    const panel = el('div', '', 'fi-settings');
    options.append(panel);
    for (const [side, label] of Object.entries(faces)) {
      const m = f.visual.posters[side],
        group = el('div');
      panel.append(group);
      group.append(el('strong', label));
      if (m.locked && !j.selection?.[side]) {
        group.append(el('p', '已锁定，请在原条目中解锁。'));
        continue;
      }
      if (m.url && j.existing) {
        const l = check('替换已保存的' + label, edit.replace?.includes(side));
        l.firstChild.onchange = (e) => {
          edit.replace = (edit.replace || []).filter((v) => v !== side);
          if (e.target.checked) edit.replace.push(side);
        };
        if (j.selection?.[side] && j.replaceable?.includes(side)) group.append(l);
      }
      const v = (edit[side] ||= { fit: m.fit, x: m.focalPoint.x, y: m.focalPoint.y, locked: m.locked });
      const lock = check('锁定' + label, v.locked, true);
      lock.firstChild.onchange = (e) => (v.locked = e.target.checked);
      const fit = el('select', '', 'form-select');
      fit.add(new Option('完整显示', 'contain'));
      fit.add(new Option('裁切', 'cover'));
      fit.value = v.fit;
      const apply = () => {
        images[side].style.objectFit = v.fit;
        images[side].style.objectPosition = v.x * 100 + '% ' + v.y * 100 + '%';
      };
      fit.onchange = () => {
        v.fit = fit.value;
        apply();
      };
      const name = el('label', '画幅');
      name.append(fit);
      group.append(lock, name);
      for (const axis of ['x', 'y']) {
        const line = el('label', axis === 'x' ? '横向焦点' : '纵向焦点'),
          slider = el('input');
        Object.assign(slider, { type: 'range', min: 0, max: 1, step: 0.01, value: v[axis] });
        slider.oninput = () => {
          v[axis] = +slider.value;
          apply();
        };
        line.append(slider);
        group.append(line);
      }
      apply();
      group.append(
        button(
          '重搜' + label,
          guard(() => media(j, side, 'refetch')),
        ),
      );
    }
    const pool = el('div', '', 'fi-pool');
    options.append(pool);
    for (const row of j.found || []) {
      const fig = el('figure');
      fig.append(thumbnail('data:image/webp;base64,' + row.preview, row.credit));
      for (const [side, label] of Object.entries(faces)) {
        const b = button(
          '用作' + label,
          guard(() => media(j, side, 'choose', { sourceId: row.sourceId })),
        );
        b.disabled = !edit[side] || Object.values(j.selection || {}).includes(row.sourceId);
        fig.append(b);
      }
      pool.append(fig);
    }
    if (j.selection?.front && j.selection?.back)
      options.append(
        button(
          '交换正反面',
          guard(() => media(j, 'front', 'swap')),
        ),
      );
    uploadPosters(options, () => j, edit);
    const form = details(box, '手动调整与字段锁定');
    for (const [key, label] of Object.entries({
      title: '片名',
      overview: '简介',
      edition: '发行版本',
      editionDate: '版本发行日期',
      editionRuntime: '版本片长',
      spineColor: '侧脊色',
      textColor: '文字色',
    })) {
      const row = el('div', '', 'fi-line'),
        color = key.endsWith('Color');
      const field = input(
        row,
        label,
        color ? 'color' : key === 'editionRuntime' ? 'number' : key === 'editionDate' ? 'date' : 'text',
      );
      field.value = edit.values[key] ?? (color ? f.visual[key] : f[key]) ?? '';
      const lock = check('锁定', edit.locks.includes(key), true);
      row.append(lock);
      if (j.protected?.[key]) {
        field.disabled = true;
        lock.firstChild.disabled = true;
        lock.firstChild.checked = true;
      }
      lock.firstChild.onchange = (e) => {
        edit.locks = edit.locks.filter((v) => v !== key);
        if (e.target.checked) edit.locks.push(key);
      };
      field.oninput = () => {
        if (field.value) edit.values[key] = field.value;
        else delete edit.values[key];
        if (color) spine.style[key === 'spineColor' ? 'background' : 'color'] = field.value;
      };
      form.append(row);
    }
  }
  function renderJob(j) {
    const box = el('div', '', 'fi-job'),
      line = el('div', '', 'fi-line');
    box.dataset.job = j.id;
    box.dataset.rev = j.rev;
    line.append(
      el('strong', j.input),
      el('small', j.published ? '已提交' : j.duplicateOf ? '重复输入' : labels[j.status]),
    );
    if (pending(j)) {
      line.append(
        button(
          '撤回暂存',
          guard(async () => {
            if (!(await window.BlogDialog.confirm({title:'撤回暂存？',confirmText:'撤回',danger:true,message:'从待发布列表撤回《' + j.film.title + '》？保留图片，不影响已有收藏。'}))) return;
            const r = await api('Discard', { job: j.id, rev: j.rev });
            draw(jobs.map((v) => (v.id === r.id ? r : v)));
            host.sync();
          }),
        ),
      );
    }
    if (active(j) || j.status === 'NEEDS_SELECTION' || previewable(j) || j.status === 'FAILED')
      line.append(
        button(
          active(j) ? '取消' : '跳过',
          guard(() => control(j, 'cancel')),
        ),
      );
    box.append(line);
    if (!batch && jobs.length === 1 && ready(j)) {
      line.classList.add('fi-ready');
      if (j.candidates?.length > 1) {
        const refresh = button('刷新资料', guard(() => start(j.chosenId, true)), 'fi-refresh');
        if (window.adminIcon) {
          refresh.title = '刷新资料';
          refresh.setAttribute('aria-label', '刷新资料');
          refresh.replaceChildren(window.adminIcon('refresh-cw'));
        }
        line.prepend(refresh);
      }
    }
    if (active(j)) {
      if (j.core) {
        const body = el('div', '', 'fi-progress');
        for (const row of (j.found || []).slice(0, 2))
          body.append(thumbnail('data:image/webp;base64,' + row.preview, '正在准备的海报'));
        const copy = el('div');
        copy.append(
          el('strong', [j.core.title, j.core.year].join(' · ')),
          el(
            'p',
            [j.core.originalTitle, show(j.core.director), j.core.runtime && j.core.runtime + ' 分钟']
              .filter(Boolean)
              .join(' · '),
          ),
          el('p', j.core.overview || '', 'hint'),
        );
        body.append(copy);
        box.append(body);
      }
      const p = el('progress');
      p.setAttribute('aria-label', labels[j.status]);
      box.append(p);
    }
    if (j.message && !ready(j)) box.append(el('p', j.message, 'hint'));
    if (j.posterConflict) {
      posterRepair(box, j);
      return box;
    }
    if (j.status === 'NEEDS_SELECTION') choices(box, j.candidates, (v) => control(j, 'select', v.tmdbId));
    if (j.status === 'ALREADY_EXISTS' && j.existing && !j.duplicateOf) {
      const f = j.candidates?.find((x) => x.tmdbId === j.chosenId) || j.core;
      box.append(el('p', [f.title, f.originalTitle, f.year].filter(Boolean).join(' · ')));
      box.append(
        button('查看现有电影', () => {
          hide();
          host.close(j.existing);
        }),
        button(
          '补全与检查更新',
          guard(() => control(j, 'update')),
        ),
      );
    }
    if (retryable(j))
      box.append(
        button(
          '重试',
          guard(() => control(j, 'retry')),
        ),
      );
    if (j.status === 'IMPORTED' && !j.film?.visual?.posters)
      box.append(el('p', [j.film.title, j.film.year, '已暂存，海报待补全'].join(' · ')));
    if ((previewable(j) || j.status === 'IMPORTED') && j.film?.visual?.posters) {
      if (jobs.length > 1) {
        const fold = details(
          box,
          j.film.title + ' · ' + j.film.year + '　' + (ready(j) ? j.message : '查看资料'),
        );
        preview(fold, j);
      } else {
        preview(box, j);
        if (line.classList.contains('fi-ready')) box.querySelector('.fi-copy').prepend(line);
      }
      if (j.editorial) box.append(el('p', j.editorial.message, 'hint'));
      if (j.editorial?.job) {
        const a = anchor('打开专题草稿', '');
        a.href = '/journal/studio.html?film=' + encodeURIComponent(j.film.id);
        box.append(a);
      }
    }
    return box;
  }
  function draw(rows) {
    clearTimeout(poll);
    if (actions.parentElement !== root) results.after(actions);
    if (rows.length !== jobs.length || !rows.some((j) => j.id === jobs[0]?.id)) results.replaceChildren();
    jobs = rows;
    const waiting = jobs.some(active),
      count = jobs.filter(ready).length,
      saved = jobs.filter(pending).length;
    if (automatic) automatic = jobs.find((j) => j.id === automatic.id);
    for (const key of edits.keys()) if (!jobs.some((j) => j.id === key)) edits.delete(key);
    const old = new Map([...results.children].map((box) => [box.dataset.job, box]));
    const nodes = jobs.map((j) => {
      const prev = old.get(j.id);
      return prev && +prev.dataset.rev === j.rev ? prev : renderJob(j);
    });
    for (const node of old.values()) if (!nodes.includes(node)) node.remove();
    nodes.forEach((node, i) => {
      if (results.children[i] !== node) results.insertBefore(node, results.children[i] || null);
    });
    feedback.textContent =
      jobs.length > 1
        ? [
            jobs.length + ' 项',
            count + ' 项就绪',
            saved ? saved + ' 项待发布' : '',
            waiting ? '正在处理' : '',
          ]
            .filter(Boolean)
            .join(' · ')
        : '';
    actions.hidden = !count && !saved;
    get('topic').hidden = remote || !count;
    get('budget').hidden = get('topic').hidden || !get('generate').checked || !root.hasAttribute('data-model');
    const copy = rows.length === 1 && results.querySelector('.fi-copy');
    if (copy) copy.closest('.fi-summary').after(actions);
    else results.after(actions);
    reselect.hidden = batch || jobs.length !== 1 || !ready(jobs[0]) || !(jobs[0].candidates?.length > 1);
    get('refresh').hidden = !reselect.hidden || batch || !query.value.trim() || !jobs.length || waiting;
    get('retry').hidden = jobs.filter(retryable).length < 2;
    searchButton.hidden = !reselect.hidden || !get('refresh').hidden;
    get('history-bar').hidden = get('retry').hidden;
    get('confirm').hidden = !count;
    get('confirm').textContent =
      jobs.length > 1 ? '暂存就绪项（' + count + '）' : jobs[0]?.existing ? '暂存补全资料' : '暂存到片库';
    get('publish').hidden = !saved || !!count;
    get('publish').textContent = localPreview ? '构建本地片架' : count ? '新增并发布' : '发布已暂存影片';
    get('destination').textContent = localPreview
      ? '仅限本地预览'
      : count
        ? '暂存后可在片库中发布'
        : '已保留待发布影片';
    if (remote) {
      const publish = host.canPublish();
      const label = batch ? '导入就绪项（' + count + '）' : jobs[0]?.existing ? '确认补全' : '确认新增';
      get('confirm').textContent = label + (publish ? '并发布' : '');
      get('confirm').dataset.publishNow = String(publish);
      get('confirm').disabled = waiting;
      get('destination').textContent = publish ? '提交到博客并构建' :
        host.dirty() ? '先加入本页，和其他修改一起保存' : '先加入本页，授权 GitHub 后保存并发布';
    }
    if (waiting && !locked && !root.hidden)
      poll = setTimeout(
        guard(() => update()),
        document.hidden ? 3200 : remote ? 850 : 250,
      );
  }
  async function confirmJobs(publish) {
    if (submitting || !list.hidden) return;
    if (publish && host.dirty()) throw Error('原编辑器有未保存的修改，请先返回处理。导入任务会保留。');
    const entries = jobs.filter(ready).map((j) => edits.get(j.id));
    const ids = jobs.filter((j) => ready(j) || pending(j)).map((j) => j.id);
    const generate = !get('topic').hidden && get('generate').checked;
    if (
      publish &&
      !localPreview &&
      !(await window.BlogDialog.confirm({title:'发布影片？',confirmText:'确认发布',message:'确认将这 ' + ids.length + ' 部影片及已审核海报提交到正式博客？请确认影片归属、署名和公开使用许可。'}))
    )
      return;
    if (
      generate &&
      !get('budget').hidden &&
      (!get('cost').checked || !(+get('limit').value > 0 && +get('total').value > 0))
    )
      throw Error('请确认单片和总预算，或关闭专题生成。');
    locked = true;
    get('confirm').disabled = get('publish').disabled = true;
    clearTimeout(poll);
    seq++;
    try {
      if (remote) {
        const publishNow = get('confirm').dataset.publishNow === 'true';
        feedback.textContent = '正在核验影片和已确认的海报…';
        const completed = await host.accept(entries, publishNow, base).finally(() => { feedback.textContent = ''; });
        automatic = null;
        const remaining = jobs.filter(j => !ids.includes(j.id));
        if (!remaining.length) {
          (batch ? lines : query).value = '';
          countLines();
        }
        draw(remaining);
        feedback.textContent = completed ? '已提交，等待博客构建。' : '已加入本页，尚未发布。';
        if (!root.hidden) (batch ? lines : query).focus({ preventScroll: true });
        return;
      }
      if (entries.length) {
        const staged = await api('Confirm', {
          entries,
          generate,
          budget: +get('limit').value,
          total: +get('total').value,
          confirmCost: get('cost').checked,
        });
        draw(jobs.map((j) => staged.find((x) => x.id === j.id) || j));
        host.toast(
          (staged.length === 1 ? '《' + staged[0].film.title + '》' : staged.length + ' 部影片') +
            '已暂存' +
            (staged[0].editorial?.message ? ' · ' + staged[0].editorial.message : ''),
        );
        host.sync();
        if (!publish && !batch && jobs.length === 1) {
          automatic = null;
          query.value = '';
          countLines();
          draw([]);
          feedback.textContent = '';
          if (!root.hidden) query.focus({ preventScroll: true });
        }
        get('generate').checked = false;
        get('budget').hidden = true;
        get('cost').checked = false;
      }
      if (publish) {
        feedback.textContent = localPreview ? '正在构建本地片架…' : '正在提交片单和海报…';
        const revs = Object.fromEntries(jobs.filter(pending).map((j) => [j.id, j.rev]));
        await api('Publish', { ids, revs, confirm: true });
        await update();
        await host.reload();
        feedback.textContent = localPreview ? '本地片架已更新。' : '已提交，等待站点构建。';
        if (localPreview) {
          const link = anchor('查看本地片架', '');
          link.href = '/perception/#film-collection';
          feedback.append(link);
        }
      }
    } finally {
      locked = false;
      get('confirm').disabled = false;
      get('publish').disabled = !canPublish;
      if (!root.hidden && jobs.some(active))
        poll = setTimeout(
          guard(() => update()),
          document.hidden ? 3200 : 250,
        );
    }
  }
  query.oninput = lines.oninput = (e) => {
    if (!e.isComposing) change();
  };
  query.oncompositionstart = stop;
  query.oncompositionend = change;
  query.onkeydown = guardKey;
  function guardKey(e) {
    if (e.isComposing || locked) return;
    if (e.key === 'Escape' && !list.hidden) {
      e.stopPropagation();
      e.preventDefault();
      dismissMatches();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (list.hidden && (e.ctrlKey || e.metaKey) && jobs.some(ready)) get('confirm').click();
      else if (cursor >= 0) options[cursor].click();
      else guard(submitSearch)();
      return;
    }
    if (!options.length || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const next = (cursor + (e.key === 'ArrowDown' ? 1 : cursor < 0 ? 0 : -1) + options.length) % options.length;
    if (options[next].hidden) expandOptions();
    highlight(next);
  }
  query.onpaste = (event) => {
    if (locked) return;
    const text = event.clipboardData?.getData('text/plain').trim();
    if (!text || !/[\r\n]/.test(text)) return;
    event.preventDefault();
    if (text.length > lines.maxLength || lines.value.trim() || query.value.trim()) {
      problem('这是多行片单，请切换到批量导入后粘贴。');
      return;
    }
    lines.value = text;
    mode(true, true);
  };
  get('manual').onclick = () => {
    if (locked) return;
    const text = root.hasAttribute('data-no-match') ? query.value.trim() : '';
    const title = text.length <= 160 && !/^(?:https?:|tmdb:|imdb:|tt\d+|\d{5,}$)/i.test(text) ? text : '';
    const match = title.match(/^(.+?)(?:\s*\(((?:18|19|20|21)\d\d)\)|\s+((?:18|19|20|21)\d\d))$/);
    if (match && (match[2] || +match[3] <= new Date().getFullYear() + 2))
      host.manual('movie', match[1], Number(match[2] || match[3]));
    else host.manual('movie', title);
  };
  multi.onclick = () => batch ? lines.focus() : mode(true, true);
  single.onclick = () => batch ? mode(false, true) : query.focus();
  get('search-film').onclick = guard(() => {
    (batch ? lines : query).focus({ preventScroll: true });
    if (options.length) return cursor < 0 ? dismissMatches() : options[cursor].click();
    return submitSearch();
  });
  get('refresh').onclick = guard(() => start(jobs[0]?.chosenId, true));
  get('retry').onclick = guard(async () => {
    for (const j of jobs.filter(retryable)) await control(j, 'retry');
  });
  get('generate').onchange = () =>
    (get('budget').hidden = !get('generate').checked || !root.hasAttribute('data-model'));
  get('confirm').onclick = guard(() => confirmJobs(false));
  get('publish').onclick = guard(() => confirmJobs(true));
  get('provider-test').onclick = guard(async () => {
    const status = get('provider-status'),
      button = get('provider-test');
    button.disabled = true;
    status.dataset.state = 'checking';
    status.textContent = '正在检查 TMDB 连接…';
    try {
      const result = await api('Connection');
      status.dataset.state = result.status;
      status.textContent = result.message;
    } catch (error) {
      status.dataset.state = 'error';
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
  let opened = false;
  function showPending(tasks) {
    const rows = get('resumable');
    const pending = tasks.filter(t => t.kind === 'import' && (previewable(t) || t.status === 'NEEDS_SELECTION')).slice(0, 3);
    const stamp = pending.map(t => t.id + ':' + t.rev).join(',');
    if (stamp === rows.dataset.stamp) return;
    rows.dataset.stamp = stamp;
    rows.replaceChildren(...pending.map(t => {
      const b = button('', guard(() => recover([t])), 'fi-choice');
      const title = el('strong', t.title, 'fi-name');
      if (t.year) title.append(el('time', t.year));
      b.append(artwork(t.thumb), title, el('small', labels[t.status]));
      if (window.adminIcon) b.append(window.adminIcon('chevron-right'));
      return b;
    }));
    get('resume').hidden = batch || !!query.value.trim() || !pending.length;
  }
  function configure(r) {
    showPending(r.tasks);
    fixture = r.fixture;
    localPreview = r.local;
    get('attribution').hidden = fixture;
    root.querySelector('.fi-advanced').hidden = fixture && !r.credentials;
    root.toggleAttribute('data-model', r.model);
    canPublish = r.publish;
    get('publish').disabled = !canPublish;
    const status = get('provider-status');
    get('provider-test').hidden = fixture;
    if (
      status.dataset.revision === r.credentials?.rev &&
      !['configured', 'fixture', 'not_configured'].includes(status.dataset.state) &&
      status.dataset.revision
    )
      return;
    if (r.credentials) status.dataset.revision = r.credentials.rev;
    status.dataset.state = fixture ? 'fixture' : r.configured ? 'configured' : 'not_configured';
    status.textContent = fixture
      ? '本地测试片库 · 不连接 TMDB'
      : r.configured
        ? 'TMDB 已配置'
        : 'TMDB 未配置 · 请先配置 API Key 或读访问令牌';
    if (!r.configured && !fixture) root.querySelector('.fi-advanced').open = true;
  }
  function open(refresh = true) {
    root.hidden = false;
    if (!opened) {
      mode(false);
      opened = true;
    } else if (refresh && jobs.length && !locked) guard(update)();
    (batch ? lines : query).focus({ preventScroll: true });
    if (remote) {
      get('provider-status').textContent = 'TMDB · 通过博客服务检索';
      get('provider-status').dataset.state = 'configured';
      get('provider-test').hidden = false;
      for (const option of [...get('concurrency').options]) if (+option.value > 2) option.remove();
      root.querySelector('.fi-advanced > summary span').textContent = 'TMDB 连接';
    } else if (host.offline) {
      guide.hidden = false;
      guide.textContent = '私有服务尚未启用，可使用手动录入。';
      query.disabled = lines.disabled = get('search-film').disabled = true;
    }
  }
  async function recover(group) {
    open(false);
    stop();
    automatic = null;
    const n = seq;
    const r = await api('Status', { ids: group.map((j) => j.id) });
    if (n !== seq) return;
    mode(group.length > 1);
    (batch ? lines : query).value = r.jobs.map((j) => j.input).join('\n');
    countLines();
    draw(r.jobs);
    if (group.length === 1 && group[0].posterConflict) {
      const primary = results.querySelector('.fi-repair-actions [data-default]');
      primary?.focus();
      primary?.click();
    }
  }
  return {
    open,
    searchTitle(title) {
      if (locked) return;
      mode(false);
      query.value = title;
      guard(submitSearch)();
    },
    hide,
    configure,
    recover,
    refreshDestination: () => {
      if (remote && jobs.length && !locked) draw(jobs);
    },
    refresh: () => (jobs.length && !locked ? update() : null),
    tracking: () => jobs.some(active),
  };
}
