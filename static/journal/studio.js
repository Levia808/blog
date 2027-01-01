const $ = (s) => document.querySelector(s);
const local = location.origin === 'http://127.0.0.1:1313';
const ticket = new URLSearchParams(location.hash.slice(1)).get('local');
if (local && ticket) {
  sessionStorage.setItem('journal-local', ticket);
  history.replaceState(null, '', location.pathname + location.search);
}
const id = new URLSearchParams(location.search).get('film') || 'interstellar';
const panel = $('#panel'),
  outline = $('#outline'),
  main = $('main'),
  sheet = $('#sheet'),
  drawer = $('#drawer'),
  page = $('#page');
const small = matchMedia('(max-width:1050px)');
const copy = structuredClone;
const safe = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const labels = {
  theme:'视觉主题',
  heading: '标题',
  body: '正文',
  caption: '图注',
  mediaIds: '图片',
  layout: '版式',
  sourceIds: '来源',
  section: '章节',
  author: '作者',
  mode: '生成方式',
  spoiler: '剧透',
  type: '类型',
  all: '整个模块',
};
const status = (message, error = false) => {
  $('#status').textContent = message;
  $('#status').toggleAttribute('data-error', error);
};
function handle(err) {
  status(err.message, true);
  if (drawer.open) el('p', err.message, sheet);
}
const run =
  (fn) =>
  async (...args) => {
    try {
      await fn(...args);
    } catch (e) {
      handle(e);
    }
  };
async function api(action, params = {}) {
  const token = local ? sessionStorage.getItem('journal-local') : (await parent.Auth?.session())?.access_token;
  if (!token)
    throw Error(local ? '请从私有目录的 local-login.html 打开本地编辑器' : '请从影视管理登录后打开杂志。');
  const response = await fetch((local ? 'http://127.0.0.1:4197' : '') + '/api/journal/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ id, rev, ...params }),
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok) throw Error((await response.json().catch(() => null))?.error || '影视私有服务尚未连接，请返回影视管理。');
  return action === 'asset' ? response.blob() : response.json();
}
let doc,
  rev,
  state,
  cfg,
  selected,
  tab = 'block',
  dirty = 0,
  timer,
  saving,
  previewTimer,
  renderIndex = 0,
  sourceId,
  mediaId,
  taskTimer,
  rich;
const undo = [],
  redo = [],
  objects = new Map();
const current = () => doc.blocks.find((v) => v.id === selected);
const selectOptions = (obj, v) =>
  Object.entries(Array.isArray(obj) ? Object.fromEntries(obj.map((x) => [x, x])) : obj)
    .map(
      ([k, t]) => '<option value="' + safe(k) + '" ' + (k === v ? 'selected' : '') + '>' + safe(t) + '</option>',
    )
    .join('');
const btn = (label, fn, root = panel) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.onclick = run(fn);
  root.append(b);
  return b;
};
function el(tag, text, root = panel, cls = '') {
  const n = document.createElement(tag);
  n.textContent = text;
  n.className = cls;
  root.append(n);
  return n;
}
function field(root, label, value, update, kind = 'text', choices) {
  const l = el('label', label, root);
  const n = el(kind === 'select' ? 'select' : kind === 'area' ? 'textarea' : 'input', '', l);
  n.setAttribute('aria-label', label);
  if (choices) n.innerHTML = selectOptions(choices, String(value));
  else if (kind === 'checkbox') {
    n.type = 'checkbox';
    n.checked = value;
    l.prepend(n);
  } else {
    if (kind === 'area') n.rows = 6;
    else n.type = kind;
    n.value = value ?? '';
  }
  n.oninput = () => update(kind === 'checkbox' ? n.checked : kind === 'number' ? n.valueAsNumber : n.value);
  return n;
}
function dialog(title) {
  sheet.replaceChildren();
  $('#drawer h2').textContent = title;
  if (!drawer.open) drawer.showModal();
}
function setDoc(next) {
  doc = next.doc;
  rev = next.rev;
  if (!current()) selected = doc.blocks[0]?.id;
  dirty = 0;
  status('私有草稿 · v' + rev + (state.published ? '　已发布 v' + state.published : ''));
  draw();
}
async function save(manual = false, snapshot = false) {
  clearTimeout(timer);
  if (saving) await saving;
  if (!dirty && !manual && !snapshot) return;
  const version = dirty;
  status('正在保存…');
  saving = api('save', { doc, manual, snapshot }).then((next) => {
    rev = next.rev;
    if (dirty === version) {
      for (const b of doc.blocks) {
        const stored = next.doc.blocks.find((item) => item.id === b.id);
        if (stored) {
          b.locks = stored.locks;
          b.origins = stored.origins;
        }
      }
      if(next.doc.theme){doc.theme=next.doc.theme;doc.themeLocks=next.doc.themeLocks;preview().catch(handle)}
      dirty = 0;
      status('已保存 · v' + rev);
    } else status('有新修改…');
  });
  try {
    await saving;
  } finally {
    saving = null;
  }
  if (dirty) await save();
}
function refresh() {
  drawList();
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => preview().catch(handle), 130);
  clearTimeout(timer);
  timer = setTimeout(() => save().catch(handle), 1000);
  status('未保存 · v' + rev);
}
function change(fn, redraw = false) {
  undo.push(copy(doc));
  if (undo.length > 60) undo.shift();
  redo.length = 0;
  fn();
  dirty++;
  refresh();
  if (redraw) properties();
}
function historyStep(from, to) {
  if (!from.length) return;
  to.push(copy(doc));
  doc = from.pop();
  if (!current()) selected = doc.blocks[0]?.id;
  dirty++;
  refresh();
  properties();
}
function edit(k, value, redraw = false) {
  change(() => {
    const b = current();
    b[k] = value;
    b.locks[k] = true;
    const lock = panel.querySelector('[data-lock="' + k + '"]');
    if (lock) lock.checked = true;
  }, redraw);
}
async function getImage(hash, width) {
  const key = hash + '-' + width;
  if (!objects.has(key))
    objects.set(
      key,
      api('asset', { hash, width })
        .then((blob) => URL.createObjectURL(blob))
        .catch((e) => {
          objects.delete(key);
          throw e;
        }),
    );
  return objects.get(key);
}
function position() {
  const d = page.contentDocument;
  if (!d) return;
  d.querySelectorAll('[data-active]').forEach((n) => n.removeAttribute('data-active'));
  const active = d.querySelector('[data-block="' + selected + '"]');
  if (active && !main.classList.contains('full')) active.setAttribute('data-active', '');
  return active;
}
async function preview(previewDoc=doc) {
  const n = ++renderIndex;
  const { html, files } = await api('render', { doc:previewDoc });
  if (n !== renderIndex) return;
  const d = page.contentDocument;
  if (!d.querySelector('link')) {
    d.head.innerHTML =
      '<meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/journal/reader.css"><style>[data-active]{outline:1px dashed #786951;outline-offset:-3px}.fj-nav{display:none!important}.fj-block{cursor:pointer}body{margin:0}</style>';
    d.body.className = 'fj-standalone';
    d.addEventListener('click', (e) => {
      if (e.target.closest('a')) e.preventDefault();
      const b = e.target.closest('[data-block]');
      if (!b) return;
      if (main.classList.contains('full')) {
        const a = e.target.closest('[data-still]');
        if (a) window.open(a.href, '_blank', 'noopener');
        return;
      }
      if (!e.target.closest('summary')) choose(b.dataset.block, false);
    });
  }
  const fragment = d.createElement('template');
  fragment.innerHTML = html;
  for (const img of fragment.content.querySelectorAll('img')) {
    const hash = img.getAttribute('src').split('/').pop().split('-')[0];
    const info = files[hash];
    if (!info) continue;
    const width = info.widths.find((w) => w >= Math.min(1600, page.clientWidth)) || info.widths.at(-1);
    img.removeAttribute('srcset');
    img.removeAttribute('sizes');
    const url = await getImage(hash, width);
    img.src = url;
    img.parentNode.href = url;
  }
  if (n !== renderIndex) return;
  const open = [...d.querySelectorAll('section:has(details[open])')].map((n) => n.id);
  const y = page.contentWindow.scrollY;
  d.body.replaceChildren(fragment.content);
  for (const key of open) d.querySelector('#' + key + ' details')?.setAttribute('open', '');
  position();
  page.contentWindow.scrollTo(0, y);
}
function choose(key, scroll = true) {
  selected = key;
  tab = 'block';
  drawList();
  properties();
  const active = position();
  if (scroll) active?.scrollIntoView({ block: 'start' });
  else outline.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
  if (small.matches) {
    main.classList.add('hide-left');
    main.classList.remove('hide-right');
  }
}
function move(key, to) {
  const from = doc.blocks.findIndex((b) => b.id === key);
  if (from < 0 || to < 0 || to >= doc.blocks.length || from === to) return;
  change(() => {
    doc.blocks.splice(to, 0, doc.blocks.splice(from, 1)[0]);
    selected = key;
  }, true);
  outline.querySelector('[aria-current=true]')?.focus();
}
function drawList() {
  outline.replaceChildren();
  $('#count').textContent = doc.blocks.length + ' 个模块';
  $('#undo').disabled = !undo.length;
  $('#redo').disabled = !redo.length;
  doc.blocks.forEach((b, i) => {
    const button = btn('', () => choose(b.id), outline);
    button.innerHTML =
      '<span>' +
      String(i + 1).padStart(2, '0') +
      '</span><strong>' +
      safe(cfg.types[b.type]) +
      '</strong><em>' +
      safe((b.heading || b.body).slice(0, 22)) +
      '</em>';
    button.setAttribute('aria-current', b.id === selected);
    button.title = 'Alt + ↑ / ↓ 排序';
    button.draggable = true;
    button.ondragstart = (e) => e.dataTransfer.setData('text/plain', b.id);
    button.ondragover = (e) => {
      e.preventDefault();
      button.dataset.target = '';
    };
    button.ondragleave = () => delete button.dataset.target;
    button.ondrop = (e) => {
      e.preventDefault();
      delete button.dataset.target;
      move(e.dataTransfer.getData('text/plain'), i);
    };
    button.onkeydown = (e) => {
      if (e.altKey && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        move(b.id, i + (e.key === 'ArrowUp' ? -1 : 1));
      }
    };
  });
}
function locks(b) {
  const box = el('details', '');
  el('summary', 'AI 字段保护 · ' + Object.values(b.locks).filter(Boolean).length, box);
  const grid = el('div', '', box, 'grid');
  for (const k of ['all', ...cfg.fields]) {
    field(grid, labels[k], b.locks[k], (v) => change(() => (current().locks[k] = v)), 'checkbox').dataset.lock = k;
  }
}
async function openRich() {
  if (!document.querySelector('#crepe')) {
    const style = el('link', '', document.head);
    style.id = 'crepe';
    style.rel = 'stylesheet';
    style.href = '/admin-cms/writing/workspace.css';
  }
  dialog('编辑正文');
  const root = el('div', '', sheet);
  const { rich: mount } = await import('./milkdown.js');
  rich = await mount(root, current().body);
  btn(
    '应用正文',
    () => {
      edit('body', rich.getMarkdown(), true);
      drawer.close();
    },
    sheet,
  );
}
function blockPanel(b) {
  const i = doc.blocks.indexOf(b);
  const row = el('div', '', panel, 'actions');
  btn('上移', () => move(b.id, i - 1), row).disabled = i === 0;
  btn('下移', () => move(b.id, i + 1), row).disabled = i === doc.blocks.length - 1;
  btn(
    '复制',
    () =>
      change(() => {
        const v = copy(current());
        v.id = crypto.randomUUID();
        doc.blocks.splice(i + 1, 0, v);
        selected = v.id;
      }, true),
    row,
  );
  btn(
    '删除',
    () =>
      change(() => {
        doc.blocks.splice(i, 1);
        selected = doc.blocks[Math.max(0, i - 1)]?.id;
      }, true),
    row,
  );
  const grid = el('div', '', panel, 'grid');
  field(grid, '模块类型', b.type, (v) => edit('type', v, true), 'select', cfg.types);
  field(grid, '章节归属', b.section, (v) => edit('section', v));
  field(panel, '标题', b.heading, (v) => edit('heading', v));
  field(panel, '正文 · Markdown', b.body, (v) => edit('body', v), 'area');
  btn('富文本编辑', openRich);
  btn('私人文字库', openNotes);
  field(panel, '图注', b.caption, (v) => edit('caption', v));
  field(panel, '内容身份', b.mode, (v) => edit('mode', v), 'select', cfg.modes);
  field(panel, '作者或责任方', b.author, (v) => edit('author', v));
  field(panel, '折叠剧透内容', b.spoiler, (v) => edit('spoiler', v), 'checkbox');
  locks(b);
}
async function openNotes() {
  const n = await api('note');
  dialog('私人文字库');
  el('p', '仅存于私有数据库。授权检索后，仍须在任务中单独启用个性化参考。', sheet);
  field(sheet, '全文或授权文章片段', n.text, (v) => (n.text = v), 'area').rows = 12;
  field(sheet, '标签', n.tags, (v) => (n.tags = v));
  field(sheet, '允许按主题检索', n.allow, (v) => (n.allow = v), 'checkbox');
  btn(
    '保存私人文字',
    async () => {
      await api('note', n);
      drawer.close();
    },
    sheet,
  );
}
const layoutNames = {
  preset: '封面模板',
  position: '图片位置',
  ratio: '图片比例',
  focus: '焦点',
  width: '宽度',
  span: '跨栏',
  align: '对齐',
  accent: '强调色',
  balance: '图文比例',
  legend: '图注位置',
  gap: '留白',
};
const values = {
  monument: '大标题',
  cinema: '宽银幕',
  split: '电影片头',
  photo: '摄影优先',
  asymmetric: '不对称',
  left: '左侧',
  right: '右侧',
  top: '上',
  bottom: '下',
  center: '居中',
  original: '原始构图',
  normal: '常规',
  wide: '跨栏',
  full: '全宽',
  auto: '自动',
  start: '左对齐',
  end: '右对齐',
  ink: '油墨',
  slate: '板岩',
  rust: '铁锈',
  below: '下方',
  above: '上方',
  side: '侧面',
  compact: '紧凑',
  regular: '常规',
  chapter: '章节',
};
const themeNames={background:'背景',surface:'局部背景',textPrimary:'正文',textSecondary:'次要文字',textMuted:'图注',accent:'强调',divider:'分隔线',selection:'选区',heroTemplate:'首屏模板'};
function palette(){
  return {...state.defaultTheme,heroTemplate:doc.blocks.find(b=>b.type==='hero')?.layout.preset||'cinema',...doc.theme};
}
function paint(patch,redraw=false){
  change(()=>{
    doc.theme={...palette(),...patch};
    doc.themeLocks||={};
    for (const key of Object.keys(patch)) doc.themeLocks[key]=true;
  },redraw);
}
function themePanel(){
  el('h2','电影主题');
  el('p','改动会自动锁定。保存时校正过亮的底色和对比度不足的文字。');
  const theme=palette();
  for(const [key,name] of Object.entries(themeNames)){
    const row=el('div','',panel,'theme-field');
    const update=v=>{paint({[key]:v});lock.checked=true};
    if(key==='heroTemplate') field(row,name,theme[key],update,'select',Object.fromEntries(cfg.layout.preset.map(v=>[v,values[v]])));
    else field(row,name,theme[key],update,'color');
    const lock=field(row,'锁定'+name,doc.themeLocks?.[key],v=>change(()=>{doc.themeLocks||={};doc.themeLocks[key]=v}),'checkbox');
  }
  const tools=el('div','',panel,'theme-tools');
  btn('全局默认',()=>paint(state.defaultTheme,true),tools);
  btn('恢复自动主题',async()=>{await save();setDoc(await api('restoreAuto'))},tools).disabled=!doc.autoTheme;
  btn('全部解锁',()=>change(()=>{doc.themeLocks={}},true),tools);
  btn('保存预设',async()=>{
    const name=await window.BlogDialog.input({title:'保存预设',label:'为预设命名'});if(!name)return;
    await save();state.palettes=await api('palette',{name});properties();
  },tools);
  for(const preset of state.palettes) btn('套用 · '+preset.name,()=>paint(preset.theme,true),tools);
  el('h3','按剧照分析');
  const options=el('div','',panel,'theme-tools');
  for (const [key,label] of [['all','重新分析'],['colors','仅颜色'],['hero','仅首屏']]) btn(label,async()=>{
    await save();const version=rev;
    const result=await api('direction',{scope:key});
    if(dirty||rev!==version)throw Error('内容已变动，请重新分析');
    await preview(result.candidate);
    const box=el('div','',panel,'theme-tools');
    el('p',result.stats.frames+' 帧 · 预览候选，已保留锁定项',box);
    for(const accept of [true,false])btn(accept?'采纳主题':'拒绝',async()=>{
      if(dirty||rev!==version)throw Error('内容已变动，请重新分析');
      setDoc(await api('decideDirection',{key:result.key,accept}));
    },box);
    box.scrollIntoView({block:'nearest'});
  },options);
  btn('AI 视觉策划',()=>{request.action='生成视觉主题';tab='jobs';properties()});
}
function layoutPanel(b) {
  el('h2', cfg.types[b.type]);
  const root = el('div', '', panel, 'grid');
  for (const [k, choices] of Object.entries(cfg.layout)) {
    if ((k === 'preset' && b.type !== 'hero') || (['position', 'balance'].includes(k) && b.type !== 'pair'))
      continue;
    field(
      root,
      layoutNames[k],
      (k==='preset'&&doc.theme?.heroTemplate)||b.layout[k] || choices[0],
      (v) => k==='preset' ? paint({heroTemplate:v}) : edit('layout', { ...current().layout, [k]: v }),
      'select',
      Object.fromEntries(choices.map((v) => [v, values[v] || v])),
    );
  }
  locks(b);
}
function relate(k, item, label) {
  const checked = current()[k].includes(item);
  field(
    panel,
    label,
    checked,
    (on) => edit(k, on ? [...current()[k], item] : current()[k].filter((i) => i !== item), true),
    'checkbox',
  );
}
const rights = {
  research: '资料处理',
  analysis: '综合分析',
  image: '图片使用',
  translation: '翻译',
  quote: '原文引用',
  storage: '图片存储',
};
function sourcePanel() {
  const addSource = (s) =>
    change(() => {
      doc.sources.push(s);
      sourceId = s.id;
    }, true);
  btn('添加来源', () => addSource({ ...copy(cfg.source), id: crypto.randomUUID() }));
  const s = doc.sources.find((s) => s.id === sourceId) || doc.sources[0];
  if (!s) return;
  sourceId = s.id;
  field(
    panel,
    '来源记录',
    s.id,
    (v) => {
      sourceId = v;
      properties();
    },
    'select',
    Object.fromEntries(doc.sources.map((s) => [s.id, s.title || s.url || '待填写'])),
  );
  relate('sourceIds', s.id, '当前模块引用此来源');
  el(
    'p',
    '已关联 · ' +
      (doc.blocks
        .filter((b) => b.sourceIds.includes(s.id))
        .map((b) => b.heading || cfg.types[b.type])
        .join('、') || '暂无'),
  );
  const url = field(panel, '原始 URL', s.url, (v) =>
    change(() => {
      s.url = v;
      s.verified = false;
      s.rights = {};
      s.license = '';
      s.canonical = '';
      s.fetched = '';
      s.summary = '';
      s.excerpt = '';
      s.image = '';
    }),
  );
  url.onchange = properties;
  if (/^https:\/\//.test(s.url)) {
    const a = el('a', '原网页');
    a.href = s.url;
    a.target = '_blank';
    a.rel = 'noreferrer noopener';
  }
  const actions = el('div', '', panel, 'actions');
  btn(
    '提取正文',
    async () => {
      await save();
      const result = await api('ingest', { sourceId });
      change(() => Object.assign(s, result), true);
    },
    actions,
  );
  btn(
    '检查链接',
    async () => {
      await save();
      await api('probe', { sourceId });
      status('来源可访问');
    },
    actions,
  );
  for (const [k, label] of Object.entries({
    title: '文章标题',
    site: '网站',
    author: '作者',
    date: '发布日期',
    language: '语言',
    canonical: '规范链接',
    summary: '资料摘要',
    excerpt: '获准节选',
    license: '许可范围及依据',
    credit: '署名',
    image: '候选图片链接',
    priority: '优先级 0–100',
  })) {
    field(
      panel,
      label,
      s[k],
      (v) => change(() => (s[k] = v)),
      k === 'priority' ? 'number' : ['summary', 'excerpt'].includes(k) ? 'area' : 'text',
    );
  }
  if (s.fetched) el('small', '获取于 ' + s.fetched);
  const g = el('div', '', panel, 'grid');
  for (const k of cfg.rights) field(g, rights[k], s.rights[k], (v) => change(() => (s.rights[k] = v)), 'checkbox');
  field(panel, '启用来源', s.enabled, (v) => change(() => (s.enabled = v)), 'checkbox');
  field(panel, '已核验归属、出处及许可', s.verified, (v) => change(() => (s.verified = v)), 'checkbox');
  btn('移除来源', () => {
    if (doc.media.some((m) => m.sourceId === s.id) || doc.blocks.some((b) => b.sourceIds.includes(s.id)))
      throw Error('请先解除模块或图片关联');
    change(() => doc.sources.splice(doc.sources.indexOf(s), 1), true);
  });
}
function mediaPanel() {
  const s = doc.sources.find((v) => v.id === sourceId) || doc.sources[0];
  if (!s) {
    el('p', '请先添加来源和存储授权。');
    return;
  }
  sourceId = s.id;
  field(
    panel,
    '导入来源',
    s.id,
    (v) => {
      sourceId = v;
      properties();
    },
    'select',
    Object.fromEntries(doc.sources.map((t) => [t.id, t.title || t.url || t.id])),
  );
  const input = el('input', '');
  input.type = 'file';
  input.accept = 'image/jpeg,image/png,image/webp';
  async function add(action, data) {
    await save();
    const m = await api(action, { sourceId, ...data });
    change(() => {
      if (!doc.media.some((v) => v.id === m.id)) doc.media.push(m);
      mediaId = m.id;
    }, true);
    await save();
    properties();
  }
  input.onchange = run(async () => {
    const file = input.files[0];
    if (!file) return;
    if (file.size > 16 * 1024 * 1024) throw Error('图片不能超过 16 MiB');
    const bytes = await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result.split(',')[1]);
      r.onerror = rej;
      r.readAsDataURL(file);
    });
    await add('upload', { mime: file.type, bytes });
  });
  let url = s.image;
  field(panel, '获准图片链接', url, (v) => (url = v));
  btn('导入图片', () => add('image', { url }));
  el('hr', '');
  const m = doc.media.find((v) => v.id === mediaId) || doc.media[0];
  if (!m) return;
  field(
    panel,
    '本片素材',
    m.id,
    (v) => {
      mediaId = v;
      properties();
    },
    'select',
    Object.fromEntries(doc.media.map((v) => [v.id, v.alt || v.caption || v.id])),
  );
  const img = el('img', '');
  img.alt = m.alt;
  getImage(m.hash, 280)
    .then((url) => (img.src = url))
    .catch(handle);
  relate('mediaIds', m.id, '在当前模块使用图片');
  el(
    'small',
    '关联模块 · ' +
      doc.blocks
        .filter((b) => b.mediaIds.includes(m.id))
        .map((b) => b.heading || cfg.types[b.type])
        .join('、'),
  );
  for (const [k, label] of Object.entries({ caption: '素材图注', alt: '替代文字', tags: '标签', credit: '署名' }))
    field(panel, label, m[k], (v) => change(() => (m[k] = v)));
  if (current().mediaIds.includes(m.id)) {
    const row = el('div', '', panel, 'actions');
    for (const [label, delta] of [
      ['前移图片', -1],
      ['后移图片', 1],
    ]) {
      const pos = current().mediaIds.indexOf(m.id);
      btn(
        label,
        () => {
          const ids = current().mediaIds.slice();
          ids.splice(pos, 1);
          ids.splice(pos + delta, 0, m.id);
          edit('mediaIds', ids, true);
        },
        row,
      ).disabled = pos + delta < 0 || pos + delta >= current().mediaIds.length;
    }
  }
  field(panel, '图片含剧透', m.spoiler, (v) => change(() => (m.spoiler = v)), 'checkbox');
  field(panel, '已核验图片内容及影片归属', m.verified, (v) => change(() => (m.verified = v)), 'checkbox');
  btn('移出当前素材集', () => {
    if (doc.blocks.some((b) => b.mediaIds.includes(m.id))) throw Error('请先解除图片关联');
    change(() => doc.media.splice(doc.media.indexOf(m), 1), true);
  });
}
const request = { length: '自动', quality: '均衡', action: '整篇生成', field: '全部', films: [id] };
async function jobsPanel() {
  el('h2', state.mock ? '生成任务 · 本地模拟' : '生成任务');
  el(
    'p',
    state.mock ? '不访问模型及搜索服务。候选仅用于功能测试。' : '费用按模型用量估算，服务商的实际计费可能不同。',
  );
  const g = el('div', '', panel, 'grid');
  for (const [k, t, v] of [
    ['action', '编辑操作', cfg.actions],
    [
      'field',
      '指定字段',
      {
        全部: '全部',
        heading: '标题',
        body: '正文',
        caption: '图注',
        layout: '排版',
        sourceIds: '来源',
        mediaIds: '图片',
      },
    ],
    ['length', '篇幅', ['自动', '简短', '标准', '深度']],
    ['quality', '质量', ['快速', '均衡', '精细']],
  ]) {
    field(g, t, request[k], (x) => (request[k] = x), 'select', v);
  }
  field(panel, '自定义主题', request.theme, (v) => (request.theme = v));
  field(panel, '编辑指令', request.instruction, (v) => (request.instruction = v), 'area').rows = 3;
  field(panel, '按需参考已授权私人文字', request.personal, (v) => (request.personal = v), 'checkbox');
  field(panel, '精细模式允许视觉模型', request.vision, (v) => (request.vision = v), 'checkbox');
  const det = el('details', '');
  el('summary', '预算、用量与批量任务', det);
  const prices = cfg.prices;
  if (prices)
    el(
      'p',
      prices.name + ' · 每百万输入 / 输出 ' + (prices.input ?? '未知') + ' / ' + (prices.output ?? '未知'),
      det,
    );
  const box = el('div', '', det, 'grid');
  for (const [k, t] of Object.entries({
    budget: '单片预算',
    total: '批次总预算',
    search: '检索上限',
    sources: '来源上限',
    images: '图片上限',
    tokens: '输出上限',
    retries: '重试次数',
    parallel: '并发',
    paragraph: '段落序号',
  })) {
    const range = cfg.limits[k];
    const input = field(box, t, request[k] ?? range?.[2], (v) => (request[k] = v), 'number');
    if (range) {
      input.min = range[0];
      input.max = range[1];
    } else input.step = 'any';
  }
  for (const film of state.films.filter((f) => f.id !== id))
    field(
      det,
      film.title,
      request.films.includes(film.id),
      (v) => (request.films = v ? [...request.films, film.id] : request.films.filter((k) => k !== film.id)),
      'checkbox',
    );
  const confirmCost = async (opts) => {
    const estimate = await api('estimate', { options: opts });
    return (
      state.mock ||
      (await window.BlogDialog.confirm({title:'确认任务预算',confirmText:'开始任务',message:'按配置上限估算，单次调用约 ' +
          (estimate.amount ?? '未知') +
          '，还可能产生重试和多阶段费用。确认预算并继续？'}))
    );
  };
  btn('开始任务', async () => {
    await save();
    if (!(await confirmCost(request))) return;
    await api('run', { options: { ...request, confirmCost: true, blockId: selected }, films: request.films });
    await jobs();
  }).className = 'primary';
  const jobsRoot = el('div', '');
  async function jobs() {
    clearTimeout(taskTimer);
    const all = await api('jobs');
    if (!jobsRoot.isConnected) return;
    jobsRoot.replaceChildren();
    for (const job of all) {
      el('hr', '', jobsRoot);
      el('h3', state.films.find((f) => f.id === job.filmId)?.title + ' · ' + job.status, jobsRoot);
      el(
        'p',
        job.options.action +
          ' · ' +
          job.log.length +
          ' / 10　' +
          (job.decision === 'accept' ? '已采纳' : job.decision ? '已拒绝' : cfg.stages[job.stage] || '已发布'),
        jobsRoot,
      );
      el(
        'small',
        job.mock
          ? '模拟任务，无账单'
          : '用量 ' +
              (job.unknown ? '未知' : job.calls.reduce((n, c) => n + c.input + c.output, 0)) +
              ' tokens · 费用 ' +
              (job.cost ?? '未知'),
        jobsRoot,
      );
      if (job.error) el('p', job.error, jobsRoot);
      if (job.filmId !== id) continue;
      const control = async (operation) => {
        await save();
        if (['rerun', 'resume'].includes(operation) && !(await confirmCost(job.options))) return;
        const reconciled = operation === 'resume' && job.unknown ? await window.BlogDialog.input({title:'核对结算',label:'服务商已核实的未结算金额'}) : null;
        if (job.unknown && operation === 'resume' && !reconciled) return;
        await api('control', {
          job: job.id,
          operation,
          budget: request.budget,
          total: request.total,
          confirmCost: true,
          reconciled: reconciled === null ? null : Number(reconciled),
        });
        drawer.close();
        if (operation === 'accept') return reload();
        await jobs();
      };
      if (['等待', '运行'].includes(job.status)) btn('取消任务', () => control('cancel'), jobsRoot);
      else {
        if (['失败', '暂停', '已取消'].includes(job.status)) btn('继续阶段', () => control('resume'), jobsRoot);
        btn('重新运行', () => control('rerun'), jobsRoot);
        btn(
          '查看差异与核验',
          () => {
            dialog('候选修改 · ' + job.options.action);
            el('p', job.log.map((x) => x.name).join(' / '), sheet);
            for (const warning of job.warnings) el('p', warning, sheet);
            for (const call of job.calls)
              el(
                'p',
                [
                  call.model,
                  call.phase,
                  '输入 ' + (call.input ?? '未知'),
                  '输出 ' + (call.output ?? '未知'),
                  '计价 ' + (call.cost ?? '未知'),
                ].join(' · '),
                sheet,
              );
            for (const c of job.changes) {
              el('h3', (doc.blocks.find((b) => b.id === c.id)?.heading || c.id) + ' · ' + labels[c.field], sheet);
              el('del', JSON.stringify(c.before), sheet);
              el('p', JSON.stringify(c.after), sheet);
            }
            for (const s of job.found)
              btn(
                '添加待核验来源 · ' + s.title,
                () => {
                  if (!doc.sources.some((x) => x.url === s.url)) change(() => doc.sources.push(s));
                  drawer.close();
                },
                sheet,
              );
            if (job.stage === 9 && !job.decision) {
              btn('采纳候选', () => control('accept'), sheet);
              btn('拒绝', () => control('reject'), sheet);
            }
          },
          jobsRoot,
        );
      }
    }
    if (all.some((j) => ['运行', '等待'].includes(j.status)))
      taskTimer = setTimeout(() => jobs().catch(handle), 800);
  }
  await jobs();
}
function properties() {
  clearTimeout(taskTimer);
  panel.replaceChildren();
  for (const n of $('#tabs').children) n.setAttribute('aria-selected', n.dataset.tab === tab);
  $('#right').scrollTop = 0;
  if (!current() && tab !== 'jobs') {
    el('p', '从目录添加模块以开始编辑。');
    return;
  }
  if (tab === 'jobs') return jobsPanel().catch(handle);
  ({ theme:themePanel, block: blockPanel, layout: layoutPanel, media: mediaPanel, sources: sourcePanel })[tab](current());
}
function draw() {
  drawList();
  properties();
  preview().catch(handle);
}
async function templates() {
  await save();
  dialog('模板与历史');
  btn(
    '存为模板',
    async () => {
      const name = await window.BlogDialog.input({title:'存为模板',label:'模板名称'});
      if (name) {
        state.templates = await api('template', { name });
        await templates();
      }
    },
    sheet,
  );
  btn(
    '创建关键快照',
    async () => {
      await save(true, true);
      await templates();
    },
    sheet,
  );
  const apply = async (params) => {
    const next = await api('apply', params);
    change(() => {
      doc = next;
      selected = doc.blocks[0]?.id;
    }, true);
    drawer.close();
  };
  for (const t of state.templates) btn(t.name + ' · v' + t.revision, () => apply({ key: t.key }), sheet);
  let from = '';
  field(sheet, '复制其他电影的版式', '', (v) => (from = v), 'select', {
    '': '选择影片',
    ...Object.fromEntries(state.films.filter((f) => f.id !== id).map((f) => [f.id, f.title])),
  });
  btn('应用结构', () => from && apply({ from }), sheet);
  el('h3', '历史版本', sheet);
  const { history } = await api('history');
  for (const item of history) {
    const row = el('div', '', sheet, 'row');
    el('span', 'v' + item.n + '　' + item.reason + '　' + new Date(item.stamp).toLocaleString(), row);
    btn(
      '查看',
      async () => {
        const d = await api('version', { n: item.n });
        dialog('版本 ' + item.n);
        el('pre', JSON.stringify(d, null, 2), sheet);
      },
      row,
    );
    btn(
      '恢复',
      async () => {
        setDoc(await api('restore', { n: item.n }));
        drawer.close();
      },
      row,
    );
  }
}
async function review() {
  await save();
  const result = await api('review');
  dialog('发布前审核 · v' + rev);
  if (result.errors.length) {
    el('p', '请逐项核对以下内容。点击可定位模块。', sheet);
    for (const issue of result.errors) {
      const i = doc.blocks.findIndex((b) => b.id === issue.id);
      btn(
        (i < 0 ? '全文' : '第 ' + (i + 1) + ' 块') + ' · ' + issue.message,
        () => {
          drawer.close();
          if (i >= 0) {
            main.classList.remove('full');
            choose(issue.id);
          }
        },
        sheet,
      ).className = 'issue';
    }
    return;
  }
  el('p', '请确认已核验所有图片、引文、作者、剧透标记与私人内容。', sheet);
  btn(
    state.preview ? '本地演练导出' : '确认发布',
    async () => {
      if (!(await window.BlogDialog.confirm({title:'核对导出内容',confirmText:'确认继续',message:state.preview ? '生成本地校验清单？' : '确认公开当前版本并提交到 main？'}))) return;
      const result2 = await api('publish', { nonce: result.nonce, confirm: true });
      dialog(result2.dryRun ? '仅本地演练' : '已提交构建');
      el('pre', result2.sha || result2.files.join('\n'), sheet);
    },
    sheet,
  ).disabled = !state.publish && !state.preview;
}
async function close() {
  await save();
  if (window.frameElement) window.frameElement.closest('dialog').close();
  else location.href = '/admin/';
}
async function reload() {
  state = await api('open');
  cfg = state.config;
  doc = state.doc;
  rev = state.rev;
  undo.length = redo.length = 0;
  $('#films').innerHTML = selectOptions(Object.fromEntries(state.films.map((f) => [f.id, f.title])), id);
  $('#newType').innerHTML = selectOptions(cfg.types, 'text');
  main.hidden = false;
  setDoc(state);
}
$('#add').onclick = () =>
  change(() => {
    const b = { ...copy(cfg.empty), type: $('#newType').value, id: crypto.randomUUID() };
    b.spoiler = b.type === 'spoiler';
    doc.blocks.splice(doc.blocks.indexOf(current()) + 1, 0, b);
    selected = b.id;
    tab = 'block';
  }, true);
$('#undo').onclick = () => historyStep(undo, redo);
$('#redo').onclick = () => historyStep(redo, undo);
$('#save').onclick = run(() => save(true));
$('#templates').onclick = run(templates);
$('#review').onclick = run(review);
$('#exit').onclick = run(close);
$('#dismiss').onclick = () => drawer.close();
drawer.onclose = () => {
  rich?.destroy();
  rich = null;
};
$('#tabs').onclick = (e) => {
  if (e.target.dataset.tab) {
    tab = e.target.dataset.tab;
    properties();
  }
};
$('#films').onchange = run(async (e) => {
  const next = e.target.value;
  await save();
  location.search = '?film=' + encodeURIComponent(next);
});
$('#preview').onclick = () => {
  const full = main.classList.toggle('full');
  $('#preview').textContent = full ? '返回编辑' : '整页预览';
  position();
};
function mode(phone) {
  main.classList.toggle('phone', phone);
  $('#mobile').setAttribute('aria-selected', phone);
  $('#desktop').setAttribute('aria-selected', !phone);
  if (small.matches) main.classList.add('hide-left', 'hide-right');
  if (doc) preview().catch(handle);
}
$('#mobile').onclick = () => mode(true);
$('#desktop').onclick = () => mode(false);
for (const [selector, side, other] of [
  ['#contents', 'left', 'right'],
  ['#properties', 'right', 'left'],
]) {
  $(selector).onclick = () => {
    main.classList.remove('full');
    $('#preview').textContent = '整页预览';
    main.classList.toggle('hide-' + side);
    if (small.matches) main.classList.add('hide-' + other);
  };
}
mode(false);
small.onchange = () => {
  main.classList.toggle('hide-left', small.matches);
  main.classList.toggle('hide-right', small.matches);
};
window.addEventListener('message', (e) => {
  if (e.origin === location.origin && e.source === parent && e.data === 'journal-close') run(close)();
});
window.addEventListener('beforeunload', (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
});
window.addEventListener('pagehide', () => {
  for (const url of objects.values()) url.then(URL.revokeObjectURL);
});
reload().catch(handle);
