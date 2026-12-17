// Short-lived, admin-only preview sessions for the static site's GitHub editor.
// No GitHub token, publication endpoint, persistent drafts or model access on Render.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Store = require('./store.cjs');
const { handler } = require('./service.cjs');
const { Queue } = require('./queue.cjs');
const { Imports } = require('./film-import.cjs');
const { hash } = require('./film-workspace.cjs');
const { check } = require('./schema.cjs');
const { digest } = require('./media.cjs');
const data = require('../../static/js/perception-films-data.js');
const actions = new Set([
  'importConnection', 'importSearch', 'importThumbs', 'importStart', 'importStatus',
  'importControl', 'importMedia', 'importPrepare', 'posterStart', 'posterStatus', 'posterCancel', 'posterSelect',
]);
const origins = ['https://l3via.cc.cd', 'https://www.l3via.cc.cd', 'https://blog-go3.pages.dev', 'https://levia808.github.io'];

function prepare(imports, entry, owner) {
  const job = imports.get(entry.id, owner);
  check(['READY_TO_IMPORT', 'PARTIALLY_COMPLETED'].includes(job.status) && job.rev === entry.rev,
    '结果已更新，请重新核对影片。', 409);
  const old = imports.collection(owner).get(job.existing);
  check(hash(old) === job.base, '收藏已更改，请重新检索。', 409);
  const film = imports.merge(structuredClone(job), entry, old);
  const original = data.posters(old || {});
  const files = [];
  for (const side of ['front', 'back']) {
    const face = film.visual.posters[side];
    const record = job.records?.[side];
    if (!record || record.sourceId !== face.sourceId) continue;
    if (record.previewOnly && entry.allowArt !== true) {
      film.visual.posters[side] = original[side];
      if (side === 'front' && old?.collectionPoster) {
        film.collectionPoster = old.collectionPoster;
        film.posterDerivatives = old.posterDerivatives;
      }
      continue;
    }
    check(record.filmId === film.id && record.sha === face.assetId && /^[a-f0-9]{64}$/.test(record.sha),
      '海报与影片不一致。', 409);
    const bytes = fs.readFileSync(path.join(imports.store.media, record.sha, 'poster.webp'));
    check(digest(bytes) === face.contentHash, '海报内容已改变，请重新选择。', 409);
    delete face.previewOnly;
    files.push({ side, image: bytes.toString('base64') });
  }
  film.cover = film.visual.posters.front.url;
  film.importSource = 'tmdb';
  const problem = data.validateCatalog({ films: [film] }, imports.c.mediaOrigin);
  check(!problem, problem);
  return { film, files, existing: job.existing };
}

function sessions(config) {
  const sessions = new Map();
  function prune() {
    for (const [key, s] of sessions) {
      if (s.requests || s.queue.running.size || s.imports.running.size || Date.now() - s.time < 20 * 60000) continue;
      sessions.delete(key);
      s.store.db.close();
      fs.rmSync(s.directory, { recursive: true, force: true });
    }
  }
  const timer = setInterval(prune, 60000);
  timer.unref();
  function session(key) {
    if (sessions.has(key)) return sessions.get(key);
    prune();
    check(sessions.size < 8, '同时打开的编辑页过多，请稍后重试。', 429);
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'film-search-'));
    const store = new Store(directory);
    const queue = new Queue(store, { ...config, directory, direct: true });
    const s = { directory, store, queue, catalog: { films: [] }, time: Date.now(), requests: 0 };
    s.imports = new Imports(queue, () => s.catalog, null);
    sessions.set(key, s);
    return s;
  }
  return async (action, p, owner, signal) => {
    check(actions.has(action), '此服务仅支持影视检索与导入预览。', 404);
    check(/^[0-9a-f-]{36}$/.test(p.editor), '请刷新影视编辑器。');
    const s = session(owner + ':' + p.editor);
    s.requests++;
    try {
      if (action === 'importStart' || action === 'importSearch') {
        const problem = data.validateCatalog(p.catalog, config.mediaOrigin);
        check(!problem, problem);
        s.catalog = p.catalog;
      }
      if (action === 'importStart' || action === 'posterStart') {
        check(s.queue.jobs.size + s.imports.jobs.size < 100, '本页已处理 100 项，请先保存并刷新。', 429);
        p.parallel = Math.min(2, p.parallel ?? 2);
      }
      if (action === 'importStart') p.progressive = false;
      if (action === 'importPrepare') return prepare(s.imports, p.entry, owner);
      if (action.startsWith('poster')) return await s.queue.posters.perform(action, p, owner);
      if (action === 'importStatus' && p.ids?.some(id => !s.imports.jobs.has(id))) {
        check(false, '临时检索已过期，请重新搜索。已保存的片单不受影响。', 410);
      }
      return await s.imports.perform(action, p, owner, signal);
    } finally {
      s.time = Date.now();
      s.requests--;
    }
  };
}

function pages(env) {
  // Same public project and publishable key as the blog. Supabase verifies each admin request.
  const source = fs.readFileSync(path.resolve(__dirname, '../../static/js/supabase.js'), 'utf8');
  const auth = source.match(/const SUPABASE_URL = '(https:\/\/[a-z0-9]+\.supabase\.co)'/)[1];
  const anon = source.match(/const SUPABASE_ANON_KEY = '(sb_publishable_[\w-]+)'/)[1];
  const config = {
    origin: origins[0], origins, auth, anon,
    tmdb: env.JOURNAL_TMDB_TOKEN, tmdbKey: env.JOURNAL_TMDB_API_KEY,
    mediaOrigin: 'https://blog-go3.pages.dev',
    licenses: {
      'image.tmdb.org': {
        poster: true, image: true, storage: true, previewOnly: true, credit: 'TMDB',
        license: '仅供管理员临时核对，公开使用须单独确认许可',
      },
    },
  };
  require('sharp').concurrency(1);
  return handler(config, sessions(config));
}
module.exports = { pages, sessions };
