'use strict';
const cinema = require('./cinema.cjs');
const Ajv = require('ajv');
const { randomUUID } = require('node:crypto');
const uid = () => 'j-' + randomUUID();
const types = {
  hero: '封面',
  heading: '章节标题',
  text: '正文',
  lead: '导语',
  essay: '长文细读',
  pair: '图文对照',
  full: '通栏剧照',
  wide: '跨栏剧照',
  collage: '拼贴',
  gallery: '组图',
  quote: '选摘',
  chapter: '章节扉页',
  facts: '影片资料',
  notes: '观影手记',
  spoiler: '剧透分析',
  footnotes: '注释',
  references: '参考来源',
};
const layout = {
  preset: cinema.presets,
  position: ['left', 'right'],
  ratio: ['original', '2.39', '1.78', '1.33', '0.8'],
  focus: ['center', 'left', 'right', 'top', 'bottom'],
  width: ['normal', 'wide', 'full'],
  span: ['auto', '6', '8', '10', '12'],
  align: ['start', 'center', 'end'],
  accent: ['ink', 'rust', 'slate'],
  balance: ['7-5', '6-6', '5-7'],
  legend: ['below', 'above', 'side'],
  gap: ['regular', 'compact', 'chapter'],
};
const modes = ['人工原创', '人工编辑', 'AI 综合分析', 'AI 辅助编辑', '获准节选', '翻译', '官方资料'];
const fields = [
  'heading',
  'body',
  'caption',
  'mediaIds',
  'sourceIds',
  'layout',
  'section',
  'spoiler',
  'author',
  'mode',
  'type',
];
const rights = ['research', 'analysis', 'quote', 'translation', 'image', 'storage'];
const id = { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,79}$' };
const str = (maxLength = 512) => ({ type: 'string', maxLength });
const arr = (items, maxItems = 100) => ({ type: 'array', items, maxItems });
const obj = (properties, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const bool = { type: 'boolean' },
  ids = { ...arr(id, 40), uniqueItems: true };
const flags = (keys) => obj(Object.fromEntries(keys.map((k) => [k, bool])), []);
const geometry = obj(Object.fromEntries(Object.entries(layout).map(([k, v]) => [k, { enum: v }])), []);
const block = obj({
  id,
  type: { enum: Object.keys(types) },
  section: str(100),
  heading: str(),
  body: str(30000),
  caption: str(1200),
  mediaIds: ids,
  sourceIds: ids,
  author: str(150),
  mode: { enum: modes },
  layout: geometry,
  spoiler: bool,
  locks: flags([...fields, 'all']),
  origins: obj(Object.fromEntries(fields.map((k) => [k, { enum: ['human', 'ai', 'import'] }])), []),
});
const source = obj({
  id,
  filmId: id,
  url: str(2048),
  canonical: str(2048),
  title: str(),
  site: str(),
  author: str(),
  date: str(80),
  fetched: str(80),
  language: str(30),
  summary: str(3000),
  credit: str(),
  license: str(1200),
  verified: bool,
  enabled: bool,
  priority: { type: 'integer', minimum: 0, maximum: 100 },
  rights: flags(rights),
  excerpt: str(1200),
  image: str(2048),
});
const asset = obj({
  id,
  filmId: id,
  hash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
  sourceId: id,
  alt: str(),
  caption: str(1200),
  tags: str(),
  spoiler: bool,
  verified: bool,
  credit: str(),
});
const schema = obj({
  version: { const: 1 },
  filmId: id,
  blocks: arr(block, 180),
  sources: arr(source, 150),
  media: arr(asset, 150),
  theme: cinema.schema, autoTheme: cinema.schema, themeLocks: flags(cinema.keys),
}, ['version','filmId','blocks','sources','media']);
const ajv = new Ajv();
const validate = ajv.compile(schema),
  validBlock = ajv.compile(block);
function check(value, message, status = 400) {
  if (!value) throw Object.assign(new Error(message), { status });
}
function verify(doc, filmId) {
  check(validate(doc), '杂志结构有误 ' + (validate.errors?.[0]?.instancePath || ''));
  check(doc.filmId === filmId, '影片不匹配');
  for (const group of [doc.blocks, doc.media, doc.sources]) {
    check(new Set(group.map((x) => x.id)).size === group.length, '编号重复');
    check(
      group.every((x) => !x.filmId || x.filmId === filmId),
      '资料属于其他影片',
    );
  }
  if (doc.theme) doc.theme = cinema.constrain(doc.theme);
  return doc;
}
function fresh(type = 'text') {
  return {
    id: uid(),
    type,
    section: '',
    heading: '',
    body: '',
    caption: '',
    mediaIds: [],
    sourceIds: [],
    author: '',
    mode: '人工原创',
    spoiler: type === 'spoiler',
    layout: {},
    locks: {},
    origins: {},
  };
}
function link(filmId, url = '') {
  return {
    id: uid(),
    filmId,
    url,
    canonical: '',
    title: '',
    site: '',
    author: '',
    date: '',
    fetched: '',
    language: '',
    summary: '',
    credit: '',
    license: '',
    verified: false,
    enabled: true,
    priority: 50,
    rights: {},
    excerpt: '',
    image: '',
  };
}
function blank(filmId) {
  return {
    version: 1,
    filmId,
    blocks: ['hero', 'lead', 'heading', 'text', 'references'].map(fresh),
    sources: [],
    media: [],
  };
}
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function protect(previous, next) {
  if(next.theme){
    next.themeLocks ||= {};
    for(const k of cinema.keys) if(next.theme[k] !== (previous.theme?.[k] ?? cinema.defaults[k]))
      next.themeLocks[k]=true;
  }
  if(previous.autoTheme) next.autoTheme=previous.autoTheme;
  else delete next.autoTheme;
  for (const b of next.blocks) {
    const old = previous.blocks.find((o) => o.id === b.id);
    const before = old || fresh();
    b.origins = { ...old?.origins };
    for (const k of fields) {
      if (!equal(b[k], before[k])) {
        b.locks[k] = true;
        b.origins[k] = 'human';
      }
    }
  }
  return next;
}
function structure(doc) {
  return { version: 1, blocks: doc.blocks.map(({ type, layout }) => ({ type, layout })) };
}
function applyTemplate(doc, t) {
  check(t.version === 1, '模板版本不支持');
  const pool = doc.blocks.slice();
  const blocks = t.blocks.map(({ type, layout }) => {
    const i = pool.findIndex((b) => b.type === type);
    return { ...(i < 0 ? fresh(type) : pool.splice(i, 1)[0]), layout };
  });
  return verify({ ...doc, blocks: [...blocks, ...pool] }, doc.filmId);
}
const web = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && !/[\\\s]/.test(url);
  } catch {
    return false;
  }
};
const hidden = (b, d) =>
  b.spoiler || b.type === 'spoiler' || d.media.some((m) => b.mediaIds.includes(m.id) && m.spoiler);
function issues(doc, film, hasMedia, privateTexts = []) {
  verify(doc, film.id);
  const errors = [];
  const fail = (message, b) => errors.push({ message, id: b?.id });
  if (film.hidden) fail('影片尚未公开');
  if (doc.blocks[0]?.type !== 'hero' || doc.blocks.filter((b) => b.type === 'hero').length !== 1)
    fail('首位应有且仅有一个封面');
  if (!doc.blocks.some((b) => b.type === 'lead' && !hidden(b, doc))) fail('缺少无剧透导语');
  if (doc.blocks.filter((b) => b.type === 'references' && !hidden(b, doc)).length !== 1) fail('缺少参考来源');
  const bodies = new Set();
  for (const b of doc.blocks) {
    const problem = (m) => fail(m, b);
    if (['hero', 'heading', 'chapter'].includes(b.type) && !b.heading.trim()) problem('缺少标题');
    if (
      ['text', 'lead', 'essay', 'pair', 'quote', 'notes', 'spoiler', 'footnotes'].includes(b.type) &&
      !b.body.trim()
    )
      problem('正文未完成');
    if (
      ['full', 'wide', 'collage', 'pair', 'gallery'].includes(b.type) &&
      b.mediaIds.length < (['gallery', 'collage'].includes(b.type) ? 2 : 1)
    )
      problem('图片数量不足');
    if (['hero', 'references'].includes(b.type) && hidden(b, doc)) problem('封面和来源不可包含剧透');
    if (!b.author.trim()) problem('请填写作者或责任方');
    if (b.type === 'notes' && b.mode.startsWith('AI')) problem('请由本人撰写手记');
    if (b.body && bodies.has(b.body.trim())) problem('存在重复正文');
    if (b.body) bodies.add(b.body.trim());
    if (
      /https?:\/\/|<\/?[a-z][^>]*>/i.test(
        [b.body, b.heading, b.caption].join(' ').replace(/\]\(https:\/\/[^)]+\)/g, ''),
      )
    )
      problem('请将外链登记为来源，移除 HTML');
    const tokens = require('markdown-it')({ html: false }).parse(b.body, {});
    for (const token of tokens.flatMap((t) => t.children || [])) {
      if (token.type === 'image') problem('请在图片库关联图片');
      if (
        token.type === 'link_open' &&
        !b.sourceIds.some((id) => doc.sources.some((s) => s.id === id && s.url === token.attrGet('href')))
      )
        problem('正文链接未登记');
    }
    if (b.origins.body === 'ai' && !['AI 综合分析', 'AI 辅助编辑', '翻译'].includes(b.mode))
      problem('AI 正文需要正确标注身份');
    const required =
      b.mode === '翻译' ? 'translation' : b.type === 'quote' || b.mode === '获准节选' ? 'quote' : 'analysis';
    if (
      (['quote', 'translation'].includes(required) || b.mode.startsWith('AI') || b.mode === '官方资料') &&
      !b.sourceIds.length
    )
      problem('缺少来源');
    for (const sid of b.sourceIds) {
      const s = doc.sources.find((s) => s.id === sid);
      if (!s?.enabled || !s.verified || !s.title || !web(s.url) || !s.license || !s.rights[required])
        problem('来源或授权待核验 · ' + sid);
      if (required === 'quote' && (!s?.excerpt || !s.excerpt.includes(b.body.trim())))
        problem('引文未匹配核准的原文');
    }
    for (const mid of b.mediaIds) {
      const m = doc.media.find((m) => m.id === mid),
        s = doc.sources.find((s) => s.id === m?.sourceId);
      if (
        !m?.verified ||
        !m.alt ||
        !m.credit ||
        !hasMedia(m) ||
        !s?.enabled ||
        !s.verified ||
        !s.rights.image ||
        !s.rights.storage ||
        !s.license ||
        !web(s.url)
      )
        problem('图片、署名、归属或授权待核验 · ' + mid);
    }
    if (Object.entries(b.origins).some(([k, v]) => v === 'ai' && b.locks[k] === undefined))
      problem('请确认 AI 字段保护状态');
  }
  const publicFields = [
    ...doc.blocks.flatMap((b) => [b.heading, b.body, b.caption, b.author]),
    ...doc.media.flatMap((m) => [m.alt, m.caption, m.credit]),
    ...doc.sources.flatMap((s) => [s.title, s.author, s.site, s.credit]),
  ].join('\n');
  if (privateTexts.some((t) => t.trim() && publicFields.includes(t.trim())))
    fail('含私人手记原文，请移除后再审核');
  return errors;
}
module.exports = {
  schema,
  block,
  types,
  modes,
  fields,
  rights,
  layout,
  uid,
  check,
  verify,
  validBlock,
  fresh,
  link,
  blank,
  equal,
  protect,
  structure,
  applyTemplate,
  web,
  hidden,
  issues,
};
