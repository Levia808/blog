'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const cinema = require('./cinema.cjs');
const Store = require('./store.cjs');
const { Queue, actions, limits, stages, estimate, options } = require('./queue.cjs');
const { modelConfig } = require('./model.cjs');
const {
  check,
  verify,
  issues,
  applyTemplate,
  structure,
  types,
  modes,
  layout,
  fields,
  rights,
  link,
  fresh,
  uid,
} = require('./schema.cjs');
const { request, inspect } = require('./network.cjs');
const { processImage, assetsFor, edition } = require('./media.cjs');
const { render } = require('./render.cjs');
const { github, head, publish } = require('./publish.cjs');

const prefix = '/api/journal/';
const parseHosts = (s) =>
  (s || '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
function configuration(env) {
  return {
    directory: env.JOURNAL_DATA,
    catalog: env.JOURNAL_CATALOG,
    origin: env.JOURNAL_ORIGIN,
    sources: parseHosts(env.JOURNAL_SOURCES),
    images: parseHosts(env.JOURNAL_IMAGE_HOSTS),
    search: env.JOURNAL_SEARCH,
    tmdb: env.JOURNAL_TMDB_TOKEN,
    tmdbKey: env.JOURNAL_TMDB_API_KEY,
    mappings: JSON.parse(env.JOURNAL_FILM_MAPPINGS || '{}'),
    language:env.JOURNAL_POSTER_LANGUAGE,
    mediaOrigin:env.JOURNAL_MEDIA_ORIGIN,
    licenses: JSON.parse(env.JOURNAL_LICENSES || '{}'),
    model: modelConfig(env),
    auth: env.JOURNAL_SUPABASE_URL,
    anon: env.JOURNAL_SUPABASE_ANON,
    token: env.JOURNAL_PUBLISH === 'yes' ? env.JOURNAL_GITHUB_TOKEN : null,
  };
}
async function authorize(req, config) {
  const token = req.headers.authorization?.match(/^Bearer ([^\s]{20,4096})$/)?.[1];
  check(token, '需要管理员身份', 401);
  if (config.preview) {
    check(
      req.headers.host === '127.0.0.1:' + config.port && req.socket.remoteAddress === '127.0.0.1',
      '仅限本机',
      403,
    );
    const digest = (x) => crypto.createHash('sha256').update(x).digest();
    check(crypto.timingSafeEqual(digest(config.preview), digest(token)), '本地访问码无效', 403);
    return 'local';
  }
  const u = new URL(config.auth + '/rest/v1/rpc/get_my_profile');
  const { value } = await request(u.href, [u.hostname], {
    method: 'POST',
    json: {},
    headers: { apikey: config.anon, Authorization: 'Bearer ' + token },
  }).catch(() => ({}));
  const profile = value?.[0];
  check(
    profile?.id && profile.role === 'superadmin' && profile.account_status === 'active',
    '需要有效的超级管理员账号',
    403,
  );
  return profile.id;
}
function create(config) {
  check(
    config.directory && path.isAbsolute(config.directory) && config.origin && config.catalog,
    '缺少目录、影片清单或站点配置',
  );
  check(
    !config.preview ||
      (!config.model && !config.token && !config.search && (!(config.tmdb || config.tmdbKey) || config.livePreview)),
    '预览服务禁止付费和正式发布',
  );
  check(
    !config.livePreview ||
      (config.preview && !config.fixture && !config.model && !config.token && !config.search),
    'Live 预览必须使用独立本地模式，且禁止模型、搜索和发布凭证',
  );
  check(!config.fixture || (!config.token && !config.tmdb && !config.tmdbKey && !config.model && !config.search && config.posterRequest), '测试库禁止外部服务及发布凭证');
  const store = new Store(config.directory, !!config.preview),
    queue = new Queue(store, config);
  const catalog = () => JSON.parse(fs.readFileSync(config.catalog, 'utf8')).films;
  const find = (id,owner) => {
    const film = catalog().find((f) => f.id === id) || (owner&&[...imports.jobs.values()].find(
      j=>j.owner===owner&&j.status==='IMPORTED'&&j.saved.id===id)?.saved);
    check(film && /^[a-z0-9][a-z0-9-]{0,79}$/.test(id), '请先保存影片到影视收藏');
    return film;
  };
  const assets = (doc) => assetsFor(store.media, doc, '/private/');
  const git = config.token ? github(config.token) : null;
  const imports = new (require('./film-import.cjs').Imports)(queue,()=>JSON.parse(fs.readFileSync(config.catalog,'utf8')),git);
  const summary = (film) => ({ id: film.id, title: film.title, hidden: !!film.hidden });
  function audit(doc, film) {
    const files = assets(doc);
    const checks = issues(
      doc,
      film,
      (m) => !!files[m.hash] && store.get('owner', film.id + '-' + m.hash)?.sourceId === m.sourceId,
      store.notes(),
    );
    if (config.preview && doc.media.some((m) => m.id.startsWith('still-')))
      checks.push({ message: '校样图片不可发布，请先替换为有权使用的素材' });
    return checks;
  }
  async function perform(action, p, owner, signal) {
    if(action.startsWith('import'))return imports.perform(action,p,owner,signal);
    // A new film may not have a catalog entry or a journal yet. Never open a draft here.
    if(action.startsWith('poster'))return queue.posters.perform(action,p,owner);
    if (action === 'paper') {
      check(p.allowed === true, '请先核对衍生处理许可', 403);
      check(typeof p.image === 'string' && p.image.length > 0 && typeof p.preview === 'boolean', '缺少海报或尺寸');
      const { bake } = require('./paper-wear.cjs');
      const bytes = Buffer.from(p.image, 'base64');
      check(bytes.length <= (p.preview ? 2 : 25) * 1024 * 1024, '海报文件超出限制', 413);
      try {
        const result = await bake({
          bytes, id: p.id, settings: p.settings, allowed: p.allowed, preview: p.preview,
          cache: path.join(config.directory, 'paper'),
        });
        if (p.preview) {
          check(result.images.thumb, '未启用磨损，请直接使用原图');
          return result.images.thumb.data;
        }
        for (const image of Object.values(result.images)) image.data = image.data.toString('base64');
        return result;
      } catch (error) {
        console.error('封套处理失败', error.message);
        check(false, error.code ? '封套缓存写入或读取失败，请检查存储目录。' : '封套处理失败。' + error.message);
      }
    }
    const f = find(p.id,owner),
      id = f.id;
    const current = store.draft(id);
    const { doc, rev } = current;
    const same = () => check(store.draft(id).rev === p.rev, '版本冲突，请重新载入', 409);
    const valid = () => verify(p.doc, id);
    switch (action) {
      case 'open':
        return {
          ...current,
          film: summary(f),
          films: catalog().map(summary),
          mock: !config.model,
          preview: !!config.preview,
          publish: !!git,
          templates: store.all('template'),
          palettes: store.all('palette'),
          defaultTheme: cinema.defaults,
          history: store.history(id),
          published: store.get('release', id)?.rev,
          config: {
            types,
            modes,
            layout,
            fields,
            rights,
            actions,
            limits,
            stages,
            source: link(id),
            empty: fresh(),
            domains: config.sources,
            images: config.images,
            prices: config.model
              ? {
                  name: config.model.text,
                  input: config.model.input,
                  output: config.model.output,
                  limit: config.model.maxInput,
                }
              : null,
          },
        };
      case 'save':
        return store.save(id, p.rev, valid(), p.snapshot ? '关键快照' : p.manual ? '手动保存' : '自动保存');
      case 'restoreAuto': {
        same();
        check(doc.autoTheme,'尚无自动主题');
        const next={...doc,theme:{...doc.theme,...doc.autoTheme},themeLocks:{}};
        return store.save(id,rev,next,'恢复自动主题',false);
      }
      case 'palette':
        same();
        check(typeof p.name==='string'&&p.name.trim()&&p.name.length<=60,'请输入预设名');
        store.set('palette',p.name.trim(),{name:p.name.trim(),theme:doc.theme||cinema.defaults});
        return store.all('palette');
      case 'direction': {
        same();
        const verified=doc.media.filter(m=>doc.sources.some(s=>s.id===m.sourceId && s.enabled &&
          ((m.verified && s.verified && s.license && s.rights.image && s.rights.storage && store.get('owner',id+'-'+m.hash)?.sourceId===s.id)
          ||(config.preview && m.id.startsWith('still-')))));
        const stats=await cinema.analyse(verified,store.media);
        same();
        check(stats.frames,'请先核验剧照与授权');
        const candidate=cinema.apply(structuredClone(doc),cinema.direct(stats),p.scope);
        const key=uid();
        store.set('direction',id,{key,rev,candidate,owner});
        return {stats,key,candidate};
      }
      case 'decideDirection': {
        same();
        const saved=store.get('direction',id);
        check(saved?.owner===owner&&saved.key===p.key&&saved.rev===rev,'候选已过期',409);
        store.set('direction',id,{});
        return p.accept===true?store.save(id,rev,saved.candidate,'采纳色彩分析',false):current;
      }
      case 'history':
        return { history: store.history(id) };
      case 'version':
        return store.version(id, p.n);
      case 'restore':
        return store.save(id, p.rev, store.version(id, p.n), '恢复版本 ' + p.n, false);
      case 'template':
        same();
        store.template(id, p.name);
        return store.all('template');
      case 'apply':
        return applyTemplate(
          doc,
          p.from ? structure(store.draft(find(p.from).id).doc) : store.get('template', p.key) || {},
        );
      case 'render': {
        const d = valid(),
          files = assets(d);
        return { html: render(d, f, files, !!config.preview), files };
      }
      case 'note': {
        if (p.text !== undefined) {
          check(typeof p.text === 'string' && p.text.length <= 80000, '手记内容过长');
          store.set('private', id, {
            filmId: id,
            text: p.text,
            tags: String(p.tags || '').slice(0, 300),
            allow: p.allow === true,
          });
        }
        return store.get('private', id) || { text: '', tags: '', allow: false };
      }
      case 'ingest':
      case 'probe':
      case 'image':
      case 'upload': {
        same();
        const s = doc.sources.find((s) => s.id === p.sourceId);
        check(s?.enabled, '请先选择启用的来源');
        if (action === 'probe') {
          check(s.rights.research && s.license, '请核对访问许可');
          const r = await request(s.url, config.sources, { accept: ['text/html'], redirects: 3 });
          return { url: r.url };
        }
        if (action === 'ingest') return inspect(s, config);
        check(s.rights.storage && s.license.trim(), '需先核实存储许可');
        const r =
          action === 'upload'
            ? { data: Buffer.from(p.bytes, 'base64'), mime: p.mime }
            : await request(p.url, config.images, {
                accept: ['image/jpeg', 'image/png', 'image/webp'],
                max: 16 * 1024 * 1024,
                redirects: 3,
              });
        let hash;
        try {
          hash = await processImage(store.media, r.data, r.mime, true);
        } catch (err) {
          check(false, err.status ? err.message : '图片解码失败');
        }
        const existing = doc.media.find((m) => m.hash === hash);
        if (!existing) store.set('owner', id + '-' + hash, { sourceId: s.id });
        if (existing) return existing;
        return {
          id: uid(),
          filmId: id,
          hash,
          sourceId: s.id,
          credit: s.credit,
          verified: false,
          alt: '',
          tags: '',
          caption: '',
          spoiler: false,
        };
      }
      case 'asset': {
        check(/^[0-9a-f]{64}$/.test(p.hash), '无效图片');
        const authorized = doc.media.some((m) => m.hash === p.hash) || !!store.get('owner', id + '-' + p.hash);
        check(authorized, '请先保存图片', 403);
        const meta = JSON.parse(fs.readFileSync(path.join(store.media, p.hash, 'info.json')));
        check(meta.widths.includes(p.width), '不存在此尺寸');
        return fs.readFileSync(path.join(store.media, p.hash, p.width + '.webp'));
      }
      case 'estimate': {
        const o = options(p.options),
          amount = estimate(config.model, o.tokens);
        return { amount, mode: config.model ? '按价格估算' : '本地模拟，不调用模型' };
      }
      case 'run': {
        same();
        check(Array.isArray(p.films) && p.films.includes(id), '影片列表无效');
        check(
          [...queue.jobs.values()].filter((j) => ['等待', '运行'].includes(j.status)).length < 30,
          '等待中的任务过多',
          429,
        );
        return queue.start(p.films.map(id=>find(id,owner)), p.options);
      }
      case 'jobs':
        return [...queue.jobs.values()].filter(j=>j.type!=='posters')
          .sort((a, b) => b.created - a.created)
          .slice(0, 60)
          .map((j) => queue.summary(j));
      case 'control': {
        const job = queue.jobs.get(p.job);
        check(job?.type!=='posters'&&job?.filmId === id, '请切换至对应影片');
        if (p.operation === 'rerun') return queue.start([f], { ...job.options, confirmCost: p.confirmCost });
        return queue.control(p.job, p.operation, p);
      }
      case 'review': {
        same();
        const errors = audit(doc, f);
        if (errors.length) return { errors };
        const expected = git ? await head(git) : null;
        const ticket = { nonce: uid(), rev, owner, expected, expires: Date.now() + 600000 };
        store.set('ticket', id, ticket);
        return { errors, nonce: ticket.nonce };
      }
      case 'publish': {
        same();
        const ticket = store.get('ticket', id);
        check(
          ticket?.owner === owner &&
            ticket.rev === rev &&
            ticket.nonce === p.nonce &&
            ticket.expires > Date.now() &&
            p.confirm === true,
          '请重新预览、审核并确认发布',
          403,
        );
        check(!audit(doc, f).length, '发布校验失败');
        store.set('ticket', id, {});
        const files = edition(store.media, doc, f);
        check(git || config.preview, '发布功能尚未启用');
        if (!git) return { dryRun: true, files: [...files.keys()] };
        const sha = await publish(git, ticket.expected, files, f, same);
        for (const j of queue.jobs.values())
          if (j.filmId === id && j.accepted === rev) {
            j.log.push({ name: stages[9], ended: Date.now() });
            j.stage = 10;
            queue.persist(j);
          }
        store.set('release', id, { rev, sha });
        return { sha };
      }
      default:
        check(false, '未知操作', 404);
    }
  }
  return { handle: handler(config, perform), store, queue, perform, imports };
}

function handler(config, perform) {
  const ledger = new Map();
  return async function handle(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Vary', 'Origin');
    try {
      const origin = req.headers.origin;
      check(origin === config.origin || config.origins?.includes(origin), '站点来源不匹配', 403);
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        return res.end();
      }
      const action = req.url.slice(prefix.length);
      check(
        req.method === 'POST' && /^application\/json(;|$)/i.test(req.headers['content-type'] || ''),
        '仅允许 JSON POST',
        405,
      );
      const now = Date.now(),
        ip = req.socket.remoteAddress;
      for (const [k, v] of ledger) if (now > v.until) ledger.delete(k);
      const rate = ledger.get(ip) || { n: 0, until: now + 60000 };
      ledger.set(ip, rate);
      check(++rate.n <= 360, '操作太频繁，请稍后重试', 429);
      const owner = await authorize(req, config);
      let size = 0;
      const chunks = [];
      for await (const c of req) {
        size += c.length;
        if (action === 'importCredentials') check(size <= 8192, 'TMDB 配置过长', 413);
        check(size <= (action === 'paper' ? 34 : ['upload','posterImport','importMedia'].includes(action) ? 23 : 3) * 1024 * 1024, '请求体过大', 413);
        chunks.push(c);
      }
      let p;
      try {
        p = JSON.parse(Buffer.concat(chunks));
      } catch {
        check(false, 'JSON 无效');
      }
      check(p && typeof p.id === 'string', '缺少影片编号');
      const abort = new AbortController();
      res.once('close',()=>abort.abort());
      const result = await perform(action, p, owner, abort.signal);
      const image = Buffer.isBuffer(result);
      res.setHeader('Content-Type', image ? 'image/webp' : 'application/json; charset=utf-8');
      res.end(image ? result : JSON.stringify(result));
    } catch (err) {
      res.writeHead(err.status || 500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: err.status ? err.message : '操作失败，请核对服务配置与数据格式' }));
    }
  };
}
module.exports = { configuration, create, handler };
