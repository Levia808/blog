'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { setTimeout: wait } = require('node:timers/promises');
const { create } = require('../service.cjs');
const { fixture, source, rows } = require('./film-fixture.cjs');
const { parse, duplicate, norm, rank } = require('../film-identity.cjs');
const { contrast } = require('../cinema.cjs');
const { digest } = require('../media.cjs');
const { validateCatalog } = require('../../../static/js/perception-films-data.js');
const owner = 'admin-a';
function setup(t, options = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'film-import-test-'));
  const catalog = path.join(directory, 'catalog.json');
  fs.writeFileSync(catalog, JSON.stringify(options.catalog || source));
  const config = { ...fixture(options), directory, catalog, origin: 'https://blog.invalid' };
  const api = create(config);
  t.after(() => api.store.db.close());
  const call = (name, p) => api.perform('import' + name, p, owner);
  const done = async (jobs) => {
    for (let i = 0; i < 750; i++) {
      if (!api.imports.running.size) return (await call('Status', { ids: jobs.map((j) => j.id) })).jobs;
      await wait(20);
    }
    throw Error('任务超时');
  };
  const start = async (input, p) => done(await call('Start', { input, ...p }));
  return { api, call, config, done, start };
}
test('解析输入，拒绝伪造主机、凭据、内部地址与非影片路径', () => {
  assert.equal(norm('銀翼殺手　２０４９'), norm('银翼杀手 2049'));
  assert.equal(parse('Blade Runner 2049 (2017)').title, 'Blade Runner 2049');
  assert.equal(parse('Interstellar 2014').year, 2014);
  assert.equal(parse('2001').title, '2001');
  assert.equal(parse('https://www.themoviedb.org/movie/157336-interstellar').id, '157336');
  assert.equal(parse('https://www.imdb.com/title/tt0816692/?ref_=a').id, 'tt0816692');
  for (const input of [
    'file:///etc/hosts',
    'http://127.0.0.1/',
    'https://www.imdb.com.fake.org/title/tt0816692',
    'https://abc@www.imdb.com/title/tt0816692',
    'https://www.themoviedb.org/tv/123',
    'javascript:alert(1)',
    'https://www.imdb.com:8077/title/tt0816692/',
    '<script>',
    'tt888',
    'tmdb:0',
    '//localhost',
    ' ',
  ])
    assert.equal(parse(input).type, 'invalid', input);
});
test('同名、不同导演、不同外部标识和相邻续集需分开处理', () => {
  const a = { title: 'A', year: 2000, tmdbId: '1', director: ['A'] };
  assert.deepEqual(duplicate({ ...a, tmdbId: '2', director: ['B'] }, [a]), {});
  assert(duplicate({ ...a, tmdbId: '2' }, [a]).conflict);
  assert(duplicate({ ...a, edition: '加长版' }, [a]).existing);
  assert(duplicate({ ...a, imdbId: 'tt1234567' }, [{ ...a, imdbId: 'tt1111111' }]).conflict);
  assert.equal(
    rank(parse('Dune'), [
      { title: 'Dune', tmdbId: '2' },
      { title: 'Dune Part Two', tmdbId: '3' },
    ]).status,
    'AMBIGUOUS',
  );
});
test('同一电影多语言、简繁、年份、TMDB、IMDb、豆瓣与 Letterboxd 已审核映射，失配不猜测', async (t) => {
  const { api, config } = setup(t);
  const find = (s) => api.imports.provider.search(s, source.films);
  for (const key of [
    '星际穿越',
    '星際穿越',
    'Interstellar',
    'Interstellar 2014',
    'Interstellar (2014)',
    'tmdb:157336',
    'imdb:tt0816692',
    'tt0816692',
    'https://www.imdb.com/title/tt0816692/',
    'https://www.themoviedb.org/movie/157336-interstellar',
    'https://movie.douban.com/subject/1889243/',
    'https://letterboxd.com/film/interstellar/',
  ]) {
    const r = await find(key);
    assert.equal(r.status, 'ALREADY_EXISTS', key);
    assert.equal(r.existing, 'interstellar');
  }
  assert.equal((await find('银翼杀手 2049')).existing, 'blade-runner-2049');
  assert.equal((await find('Blade Runner 2049 (2017)')).existing, 'blade-runner-2049');
  assert.equal((await find('銀翼殺手 1982')).status, 'UNIQUE_MATCH');
  assert.equal((await find('星際效應')).existing, 'interstellar');
  assert.equal((await find('沙丘')).status, 'AMBIGUOUS');
  assert.equal((await find('沙丘 2021')).candidates[0].tmdbId, '438631');
  assert.equal((await find('Interstelar')).status, 'AMBIGUOUS');
  assert.equal((await find('Interst')).candidates[0].tmdbId, '157336');
  assert.equal((await find('不存在的电影')).status, 'NO_MATCH');
  assert.equal((await find('157336')).status, 'AMBIGUOUS');
  const n = config.requests.length;
  assert.equal((await find('https://letterboxd.com/film/interstellar-unverified/')).status, 'NO_MATCH');
  assert.equal((await find('http://127.0.0.1:88')).status, 'INVALID_INPUT');
  assert.equal(config.requests.length, n);
  assert(config.requests.every((u) => new URL(u).hostname === 'api.themoviedb.org'));
  assert(!config.requests.some((u) => u.includes('append_to_response')));
});
test('并发合并、缓存、刷新、负缓存，图片授权默认拒绝', async (t) => {
  const { api, config, start } = setup(t);
  const lookup = (refresh) => api.imports.provider.search('降临', [], null, refresh);
  await Promise.all([lookup(), lookup(), lookup()]);
  await lookup();
  assert.equal(config.requests.length, 1);
  await lookup(true);
  assert.equal(config.requests.length, 2);
  config.licenses = {};
  const [j] = await start('降临');
  assert.equal(j.status, 'READY_TO_IMPORT');
  assert.equal(j.film.cover, '');
  assert(j.missing.includes('背面'));
  assert(!config.requests.some((url) => url.includes('image.tmdb.org')));
  const n = config.requests.length;
  await api.imports.provider.search('无此电影', []);
  await api.imports.provider.search('无此电影', []);
  assert.equal(config.requests.length, n + 1);
});
test('TMDB 连接状态区分未配置、有效连接和服务端错误，响应不包含凭证', async (t) => {
  const { api, config } = setup(t);
  const provider = api.imports.provider;
  assert.equal((await provider.connection()).status, 'fixture');
  config.fixture = false;
  assert.equal((await provider.connection()).status, 'not_configured');
  config.tmdb = 'test-token-value';
  config.posterRequest = async (url, hosts, options) => {
    assert.equal(new URL(url).pathname, '/3/configuration');
    assert.equal(options.headers.Authorization, 'Bearer test-token-value');
    return { value: { images: { secure_base_url: 'https://image.tmdb.org/t/p/', poster_sizes: ['w154'] } } };
  };
  const connected = await provider.connection();
  assert.equal(connected.status, 'connected');
  assert(!JSON.stringify(connected).includes(config.tmdb));
  for (const [remote, status] of [
    [401, 'invalid_credentials'],
    [403, 'forbidden'],
    [429, 'rate_limited'],
    [503, 'unavailable'],
  ]) {
    provider.api = async () => {
      throw Object.assign(Error('remote failure'), { remote });
    };
    const result = await provider.connection();
    assert.equal(result.status, status);
    assert(!JSON.stringify(result).includes(config.tmdb));
  }
  provider.api = async () => {
    throw Object.assign(Error('network failure'), { code: 'ECONNRESET' });
  };
  assert.equal((await provider.connection()).status, 'unavailable');
});
test('Live 搜索把 TMDB 认证拒绝转为可恢复的配置提示', async (t) => {
  const { api } = setup(t);
  api.imports.provider.api = async () => {
    throw Object.assign(Error('remote failure'), { status: 502, remote: 401 });
  };
  await assert.rejects(api.imports.perform('importSearch', { input: 'The Truman Show' }, owner), {
    status: 502,
    message: /TMDB 凭证无效.*JOURNAL_TMDB_TOKEN/,
  });
});
test('Fixture 与 TMDB Live 使用独立缓存命名空间，不复用测试搜索缓存', async (t) => {
  const { api, config } = setup(t);
  const provider = api.imports.provider;
  await provider.search('降临', []);
  const first = config.requests.length;
  assert.equal(first, 1);
  config.fixture = false;
  config.tmdb = 'test-token-value';
  await provider.search('降临', []);
  assert.equal(config.requests.length, first + 1);
});
test('Live 预览需要显式本地开关，隔离目录允许 TMDB 但拒绝 Fixture 与发布凭证', (t) => {
  const { api, config } = setup(t);
  assert.throws(() => create({ ...config, preview: true, tmdb: 'token' }), /预览服务禁止/);
  assert.throws(
    () => create({ ...config, preview: true, livePreview: true, tmdb: 'token' }),
    /Live 预览必须/,
  );
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'film-live-preview-test-'));
  const catalog = path.join(directory, 'catalog.json');
  fs.writeFileSync(catalog, fs.readFileSync(config.catalog));
  const live = create({
    ...config,
    directory,
    catalog,
    fixture: false,
    preview: 'loopback-test',
    livePreview: true,
    tmdb: 'server-only-test-token',
    token: null,
    model: null,
    search: null,
    localPublish: async () => 'local-preview',
  });
  t.after(() => live.store.db.close());
  const status = live.imports.provider.connection();
  assert.equal(live.imports.provider.config.livePreview, true);
  return status.then((result) => assert.equal(result.status, 'connected'));
});
test('五部原收藏各自获取两面，提取符合对比度的配色，补全保留原始状态和私人手记', async (t) => {
  const original = structuredClone(source);
  const f = original.films[1];
  Object.assign(f, {
    edition: "Director's Cut",
    watchedAt: '2025-01-02',
    personalRating: 9,
    addedAt: '2024-01-01',
    favorite: true,
    fieldLocks: { title: true, overview: true, spineColor: true },
    overview: '人工简介',
  });
  const { api, call, start, config } = setup(t, { catalog: original });
  api.store.set('private', f.id, { text: '私密内容' });
  const pending = await start(original.films.map((f) => 'tmdb:' + f.tmdbId).join('\n'), { update: true });
  assert.equal(pending.length, 5);
  for (const j of pending) {
    assert.equal(j.status, 'READY_TO_IMPORT', j.message);
    const { front, back } = j.film.visual.posters;
    assert(front.url && back.url && front.assetId !== back.assetId);
    for (const m of [front, back]) {
      const r = api.store.get('poster', m.sourceId);
      assert.equal(String(r.providerId), j.film.tmdbId);
      assert.equal(r.filmId, j.existing);
    }
    const generated = api.imports.jobs.get(j.id).film.visual;
    assert(contrast(generated.spineColor, generated.textColor) >= 4.5);
    const previous = original.films.find((f) => f.id === j.existing);
    assert.equal(j.film.visual.spineColor, previous.visual.spineColor);
    assert.equal(j.film.visual.textColor, previous.visual.textColor);
    if (j.existing === f.id) {
      assert.equal(j.film.edition, f.edition);
      assert.equal(j.film.overview, f.overview);
      assert.equal(j.provenance.overview.mode, 'retained');
    }
  }
  const staged = await call('Confirm', {
    entries: pending.map(({ id, rev }) => ({ id, rev, values: { overview: '不应覆盖已有锁' } })),
  });
  const film = staged[1].film;
  for (const key of ['title', 'edition', 'personalRating', 'watchedAt', 'favorite', 'addedAt', 'overview'])
    assert.equal(film[key], f[key]);
  assert.equal(film.visual.spineColor, f.visual.spineColor);
  assert.equal(api.store.get('private', f.id).text, '私密内容');
  assert.deepEqual(JSON.parse(fs.readFileSync(config.catalog)), original);
  assert.equal(api.imports.metrics.max, 2);
});
test('双面调整、交换、候选选择、单面锁、裁切、手动覆盖和内容校验', async (t) => {
  const { start, call, api } = setup(t);
  let [j] = await start('降临');
  const [a, b, c] = j.found;
  const media = (op, side, sourceId) => call('Media', { job: j.id, rev: j.rev, op, side, sourceId });
  assert.equal(j.selection.front, a.sourceId);
  j = await media('swap', 'front');
  assert.equal(j.selection.front, b.sourceId);
  j = await media('choose', 'back', c.sourceId);
  assert.equal(j.selection.back, c.sourceId);
  await assert.rejects(media('choose', 'back', b.sourceId), /相同/);
  await assert.rejects(
    call('Media', {
      job: j.id,
      rev: j.rev,
      op: 'upload',
      side: 'front',
      allowed: true,
      credit: 'test',
      license: 'test',
      bytes: Buffer.from('<svg/>').toString('base64'),
      mime: 'image/png',
    }),
  );
  assert.equal(api.store.all('private').length, 0);
  const [result] = await call('Confirm', {
    entries: [
      {
        id: j.id,
        rev: j.rev,
        values: { edition: '特别版', editionRuntime: '118' },
        front: { fit: 'cover', x: 0.35, y: 0.5, locked: true },
      },
    ],
  });
  assert.equal(result.film.visual.posters.front.focalPoint.x, 0.35);
  assert(result.film.visual.posters.front.locked);
  assert.equal(result.film.editionRuntime, 118);
  assert.equal(result.film.runtime, 116);
});
test('单图降级，重试不重复取资料，身份与版本冲突保护', async (t) => {
  const { start, call, config } = setup(t, { single: true });
  const [j] = await start('星际穿越', { update: true });
  assert(j.film.cover && !j.film.visual.posters.back.url);
  const fresh = structuredClone(source);
  fresh.films[1].title = '人工片名';
  fs.writeFileSync(config.catalog, JSON.stringify(fresh));
  await assert.rejects(call('Confirm', { entries: [j] }), /已修改/);
});
test('部分成功、别名去重、选择、取消、重试、确认幂等与重启恢复', async (t) => {
  let failing = true;
  const { api, start, call, done, config } = setup(t, {
    hook: async (u) => {
      if (failing && u.pathname.endsWith('/movie/27205'))
        throw Object.assign(Error('fixture failure'), { status: 502 });
    },
  });
  const jobs = await start('降临\n降临\nArrival\n沙丘\n盗梦空间\n  \n错误电影', { requestId: 'one' });
  assert.equal(jobs.length, 5);
  assert.equal(jobs.filter((j) => j.status === 'READY_TO_IMPORT').length, 1);
  assert.equal(jobs.filter((j) => j.duplicateOf).length, 1);
  const j = jobs.find((j) => j.film);
  const confirmed = await call('Confirm', { entries: [j], generate: true });
  assert.match(confirmed[0].editorial.message, /未配置/);
  assert.deepEqual(await call('Confirm', { entries: [j] }), confirmed);
  const choice = jobs.find((j) => j.status === 'NEEDS_SELECTION');
  await call('Control', { job: choice.id, op: 'select', choice: '438631' });
  await call('Control', { job: choice.id, op: 'cancel' });
  const failure = jobs.find((j) => j.input === '盗梦空间');
  assert.equal(failure.status, 'FAILED');
  failing = false;
  await call('Control', { job: failure.id, op: 'retry' });
  const [cancel, retry] = await done([choice, failure]);
  assert.equal(cancel.status, 'CANCELLED');
  assert.equal(retry.status, 'READY_TO_IMPORT');
  assert.equal((await call('Start', { input: '降临', requestId: 'one' })).length, 5);
  await assert.rejects(api.perform('importStatus', { ids: [j.id] }, 'stranger'), /无权/);
  api.store.set('film-import', failure.id, {
    ...api.imports.jobs.get(failure.id),
    status: 'PREPARING_VISUALS',
  });
  const reboot = create(config);
  try {
    assert.equal(reboot.imports.get(j.id, owner).status, 'IMPORTED');
    assert.equal(reboot.imports.get(failure.id, owner).status, 'FAILED');
    const n = config.requests.length;
    await reboot.perform('importControl', { job: failure.id, op: 'retry' }, owner);
    while (reboot.imports.running.size) await wait(15);
    assert.equal(reboot.imports.get(failure.id, owner).status, 'READY_TO_IMPORT');
    assert.equal(config.requests.length, n);
  } finally {
    reboot.store.db.close();
  }
});
test('图像失败保留已完成的电影资料，重试只补资源', async (t) => {
  let offline = true;
  const { start, config, call, done } = setup(t, {
    hook: async (u) => {
      if (offline && u.hostname === 'image.tmdb.org') throw Object.assign(Error('fixture'), { status: 502 });
    },
  });
  const [j] = await start('降临');
  assert.equal(j.status, 'PARTIALLY_COMPLETED');
  assert(j.film.runtime);
  offline = false;
  await call('Control', { job: j.id, op: 'retry' });
  const [retry] = await done([j]);
  assert.equal(retry.status, 'READY_TO_IMPORT');
  assert(retry.film.visual.posters.back.url);
  assert.equal(config.requests.filter((u) => u.includes('append_to_response')).length, 1);
});
test('GitHub 提交同时包含两面与片单，冲突时保留暂存项，禁止夹带草稿', async (t) => {
  const { api, start, call } = setup(t);
  const [j] = await start('降临');
  const [staged] = await call('Confirm', { entries: [j] });
  const p = { ids: [staged.id], confirm: true };
  await assert.rejects(call('Publish', p), /未配置/);
  const blobs = [],
    trees = [],
    writes = [];
  let conflict = true;
  api.imports.git = async (endpoint, method, body) => {
    if (endpoint === '/git/ref/heads/main') return { object: { sha: 'head' } };
    if (endpoint.startsWith('/contents/'))
      return { content: Buffer.from(JSON.stringify(source)).toString('base64') };
    if (endpoint === '/git/commits/head') return { tree: { sha: 'base' } };
    if (endpoint === '/git/blobs') {
      blobs.push(Buffer.from(body.content, 'base64'));
      return { sha: digest(blobs.at(-1)) };
    }
    if (endpoint === '/git/trees') {
      trees.push(body.tree);
      return { sha: 'tree' };
    }
    if (endpoint === '/git/commits') return { sha: 'commit' };
    if (endpoint === '/git/refs/heads/main') {
      assert.equal(body.force, false);
      if (conflict) throw Object.assign(Error(), { remote: 422 });
      writes.push(body);
      return {};
    }
    assert.fail(endpoint);
  };
  await assert.rejects(call('Publish', { ...p, confirm: false }), /明确/);
  await assert.rejects(call('Publish', p), /冲突/);
  assert(!api.imports.get(j.id, owner).published);
  conflict = false;
  await call('Publish', p);
  await call('Publish', p);
  assert.equal(writes.length, 1);
  assert.equal(trees[1].length, 3);
  const catalog = JSON.parse(blobs.at(-1));
  assert.equal(catalog.startIndex, source.startIndex);
  assert.deepEqual(catalog.films.slice(0, 5), source.films);
  assert(!validateCatalog(catalog));
  assert(!/private|provenance|candidates|license|fixture|personalNotes/.test(blobs.at(-1).toString()));
});
test('模拟评分、预告与剧照只选有效来源，复用专题资料并隔离不一致的 IMDb 结果', async (t) => {
  const { api, config, start, call } = setup(t);
  const read = config.posterRequest;
  config.posterRequest = async (url, ...args) => {
    const ret = await read(url, ...args);
    if (url.includes('/find/')) ret.value.movie_results[0].imdb_id = 'tt1111111';
    if (url.includes('append_to_response')) {
      Object.assign(ret.value, {
        vote_average: 7.4,
        vote_count: 11,
        videos: {
          results: [
            { site: 'YouTube', type: 'Trailer', name: 'Test', key: 'abcdefghijk', official: true },
            { site: 'YouTube', type: 'Trailer', key: 'unsafe/link' },
          ],
        },
      });
      const shots = Array.from({ length: 11 }, (_, i) => ({
        file_path: '/test-' + i + '.jpg',
        width: 1600,
        height: 900,
      }));
      ret.value.images.backdrops = [
        shots[0],
        { file_path: 'http://localhost', width: 1400, height: 600 },
        ...shots,
      ];
    }
    return ret;
  };
  assert.equal((await call('Search', { input: 'tt0816692' })).status, 'NO_MATCH');
  const [j] = await start('星际穿越', { update: true });
  assert.equal(j.film.ratings.length, 1);
  assert.equal(j.film.ratings[0].voteCount, 11);
  assert.equal(j.film.trailers.length, 1);
  assert.equal(j.stills.length, 10);
  assert.equal(new Set(j.stills.map((s) => s.image)).size, 10);
  assert(j.stills.every((s) => s.filmId === 'interstellar' && !s.verified));
  assert(!config.requests.some((u) => u.includes('/original/')));
  assert.deepEqual(await call('Status', { ids: [j.id], known: { [j.id]: j.rev } }), { jobs: [] });
  api.queue.pump = () => {};
  config.model = { base: 'https://example.invalid', text: 'stub', input: 1, output: 1, key: 'mock' };
  const [saved] = await call('Confirm', {
    entries: [j],
    generate: true,
    confirmCost: true,
    budget: 10,
    total: 10,
  });
  const job = api.queue.jobs.get(saved.editorial.job);
  assert(job && job.filmId === 'interstellar');
  assert.equal(job.out.importStills.length, 10);
  const { verify } = require('../schema.cjs');
  verify({ ...job.out.base, sources: job.out.importStills }, job.filmId);
  assert.equal(api.store.draft('interstellar').rev, 0);
});
test('MIME 伪装和错误日期会被拦截，测试服务拒绝正式凭证', async (t) => {
  const { api, config, start, call } = setup(t);
  const { signature } = require('../posters.cjs');
  const { print } = require('./film-fixture.cjs');
  await assert.rejects(signature(await print(rows[0], 'a', true), 'image/webp'), /MIME/);
  assert.throws(() => create({ ...config, token: 'mock' }), /测试库/);
  config.licenses = {};
  const [j] = await start('降临');
  await assert.rejects(
    call('Confirm', { entries: [{ id: j.id, rev: j.rev, values: { editionDate: '2026-02-31' } }] }),
    /日期/,
  );
  assert.equal(api.imports.jobs.get(j.id).status, 'READY_TO_IMPORT');
});
test('仅部分缩略图失败后，恢复背面并复用已保存的正面', async (t) => {
  let interrupted = true;
  const { config, call, start, done } = setup(t, {
    hook: async (u) => {
      if (interrupted && u.pathname.includes('/w154/') && !u.pathname.endsWith('-a.jpg'))
        throw Object.assign(Error('timeout'), { status: 502 });
    },
  });
  const [j] = await start('降临');
  assert.equal(j.status, 'PARTIALLY_COMPLETED');
  assert(j.film.cover && !j.film.visual.posters.back.url);
  interrupted = false;
  await call('Control', { job: j.id, op: 'retry' });
  const [fresh] = await done([j]);
  assert(fresh.film.visual.posters.back.url);
  assert.equal(config.requests.filter((u) => u.includes('w780/329865-a')).length, 1);
});

test('工作台只暂存实际修改，校验旧版本，锁定的空值和手记在并行补全中保留', async (t) => {
  const { api, call, done, config } = setup(t);
  const old = source.films[1];
  const { normalizeFilm } = require('../../../static/js/perception-films-data.js');
  const initial = await call('Desk', {});
  assert.equal(initial.preferences.auto, false);
  const base = initial.states[old.id].hash;
  await call('Manage', { op: 'scan', ids: [old.id] });
  const edited = { ...normalizeFilm(old), note: '私人记录', overview: '', fieldLocks: { overview: true } };
  const staged = await call('Edit', { base, film: edited });
  const first = await call('Desk', {});
  assert.deepEqual(first.drafts[0].sources.note.provider, '人工');
  assert.deepEqual(Object.keys(first.drafts[0].sources).sort(), ['fieldLocks', 'note', 'overview']);
  assert.equal(first.drafts[0].film.relatedArticles, undefined);
  await assert.rejects(call('Edit', { base, film: edited }), /已更新/);
  await done([]);
  const desk = await call('Desk', {});
  assert.equal(desk.drafts.length, 1);
  assert.equal(desk.drafts[0].id, staged.id);
  assert.equal(desk.drafts[0].film.note, '私人记录');
  assert.equal(desk.drafts[0].film.overview, '');
  assert(!desk.states[old.id].gaps.includes('overview'));
  assert.equal(desk.drafts[0].film.visual.spineColor, old.visual.spineColor);
  assert(desk.drafts[0].film.visual.posters.back.url);
  assert.equal(desk.tasks.length, 1);
  assert.equal((await call('Desk', { known: { [staged.id]: desk.drafts[0].rev } })).drafts.length, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(config.catalog)), source);
  assert.equal((await api.perform('importDesk', {}, 'someone-else')).drafts.length, 0);
  const before = config.requests.length;
  await call('Manage', { op: 'scan' });
  await done([]);
  assert(!config.requests.slice(before).some((url) => url.includes('/157336-')));
});

test('整组暂停、续跑和取消后的迟到响应，主动检查更新不自动改写暂存版本', async (t) => {
  const original = source.films[1];
  const { api, call, done } = setup(t, { catalog: { films: [original] } });
  await call('Manage', { auto: true, paused: true, parallel: 1 });
  const [fill] = (await call('Desk', {})).tasks;
  assert.equal(fill.status, 'PAUSED');
  await call('Manage', { op: 'check', ids: [original.id] });
  await done([]);
  const proposal = (await call('Desk', {})).tasks.find((j) => j.kind === 'check');
  assert.equal(proposal.status, 'READY_TO_IMPORT');
  assert.equal(api.imports.drafts(owner).length, 0);
  await call('Manage', { paused: false });
  await call('Control', { job: fill.id, op: 'pause' });
  await done([]);
  assert.equal(api.imports.get(fill.id, owner).status, 'PAUSED');
  await call('Control', { job: fill.id, op: 'resume' });
  await call('Control', { job: fill.id, op: 'cancel' });
  await done([]);
  assert.equal(api.imports.get(fill.id, owner).status, 'CANCELLED');
  assert.equal(api.imports.drafts(owner).length, 0);
  await call('Manage', { op: 'scan', ids: [original.id] });
  await done([]);
  assert.equal(api.imports.drafts(owner).length, 1);
  await assert.rejects(call('Confirm', { entries: [proposal] }), /修改|核对/);
});

test('暂存按确认顺序写入，发布时冻结版本，后到的预告片单独暂存', async (t) => {
  const { api, config, start, call, done } = setup(t);
  const [a, b] = await start('降临\n盗梦空间');
  const staged = await call('Confirm', { entries: [a, b] });
  const [first, second] = staged;
  const ids = [second.id, first.id];
  const revs = Object.fromEntries(staged.map((j) => [j.id, j.rev]));
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  config.preview = 'local';
  config.localPublish = async (files) => {
    await gate;
    fs.writeFileSync(config.catalog, files.get('data/perception-films.json'));
    return 'local-preview';
  };
  await assert.rejects(call('Publish', { ids, confirm: true, revs: {} }), /暂存内容/);
  const publishing = call('Publish', { ids, confirm: true, revs });
  await assert.rejects(call('Edit', { film: first.film }), /快照/);
  api.imports.provider.extras = async () => [{ title: 'Test', url: 'https://example.org/demo' }];
  api.imports.schedule(owner, first.film, 'extras');
  api.imports.pump();
  await wait(35);
  assert.equal(api.imports.drafts(owner)[0].rev, first.rev);
  release();
  await publishing;
  await done([]);
  const catalog = JSON.parse(fs.readFileSync(config.catalog));
  assert.deepEqual(catalog.films.slice(0, 5), source.films);
  assert.equal(catalog.startIndex, source.startIndex);
  assert.deepEqual(
    catalog.films.slice(-2).map((x) => x.id),
    [first.film.id, second.film.id],
  );
  assert.equal(catalog.films.at(-2).trailers.length, 0);
  assert.equal(api.imports.drafts(owner).length, 1);
  assert.equal(api.imports.drafts(owner)[0].saved.trailers[0].title, 'Test');
});

test('本地预览图片禁止进入正式发布，失败后保留已确认的草稿', async (t) => {
  const { api, start, call } = setup(t);
  const [j] = await start('降临');
  await call('Confirm', { entries: [j] });
  api.imports.get(j.id, owner).records.front.previewOnly = true;
  api.imports.git = async (endpoint) => {
    if (endpoint === '/git/ref/heads/main') return { object: { sha: 'head' } };
    if (endpoint.startsWith('/contents/'))
      return { content: Buffer.from(JSON.stringify(source)).toString('base64') };
    assert.fail('禁止写入');
  };
  await assert.rejects(call('Publish', { ids: [j.id], confirm: true }), /授权/);
  assert.equal(api.imports.drafts(owner).length, 1);
});

test('配置入口支持仅用 Key、双凭证、验证失败保留原值和跨进程恢复，凭证不会回传', async (t) => {
  const { config, call } = setup(t);
  await assert.rejects(call('Credentials', {}), /不支持/);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tmdb-settings-'));
  const apiKey = 'a'.repeat(32),
    readToken = 'b'.repeat(96);
  const calls = [];
  const start = () => {
    const server = create({
      ...config,
      fixture: false,
      directory,
      livePreview: true,
      preview: 'test',
      posterRequest: async (url, hosts, options) => {
        const u = new URL(url);
        calls.push([u.pathname, u.searchParams.has('api_key'), !!options.headers.Authorization]);
        if (u.searchParams.get('api_key') === 'c'.repeat(32))
          throw Object.assign(Error('rejected'), { remote: 401, status: 502 });
        return {
          value: {
            success: true,
            images: { secure_base_url: 'https://image.tmdb.org/t/p/', poster_sizes: ['w154'] },
          },
        };
      },
    });
    t.after(() => server.store.db.close());
    return server;
  };
  const api = start();
  const initial = api.imports.desk(owner, {}).credentials;
  const save = (p) => api.perform('importCredentials', p, owner);
  await assert.rejects(save({ apiKey: 'bad', rev: initial.rev }), /32/);
  assert.equal(calls.length, 0);
  const key = await save({ apiKey, rev: initial.rev });
  assert(key.key && !key.token);
  await assert.rejects(save({ apiKey, rev: initial.rev }), /重新打开/);
  const both = await save({ readToken, rev: key.rev });
  assert(both.key && both.token);
  assert.deepEqual(calls, [
    ['/3/configuration', true, false],
    ['/3/authentication', false, true],
    ['/3/configuration', true, false],
  ]);
  const file = path.join(directory, 'tmdb-credentials.json');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  await assert.rejects(save({ apiKey: 'c'.repeat(32), rev: both.rev }), /原配置已保留/);
  assert.equal(api.imports.c.tmdbKey, apiKey);
  const reboot = start();
  const desk = reboot.imports.desk(owner, {});
  assert(desk.credentials.token && desk.credentials.key && desk.configured);
  const output = JSON.stringify(desk) + JSON.stringify(api.store.all('film-cache'));
  assert(!output.includes(apiKey) && !output.includes(readToken));
  const reset = await reboot.perform('importCredentials', { reset: true, rev: desk.credentials.rev }, owner);
  assert(!reset.key && !reset.token && !reset.custom);
  assert(!fs.existsSync(file));
});

// Let distinct thumbnails pass, then reproduce a conflict at the full-size check.
async function conflictingImport(t) {
  const harness = setup(t);
  const posters = harness.api.imports.posters;
  const resolve = posters.resolve.bind(posters);
  const { signature } = require('../posters.cjs');
  const { print } = require('./film-fixture.cjs');
  const sig = await signature(await print(rows[0], 'b', false));
  posters.resolve = async (...args) => ({ ...(await resolve(...args)), sig });
  const [failed] = await harness.start('降临', { progressive: true });
  posters.resolve = resolve;
  assert.equal(failed.status, 'FAILED');
  assert.equal(failed.message, '两面构图相同或过于相似');
  assert(failed.posterConflict && !failed.canConfirm && !failed.film);
  return { ...harness, failed };
}
test('高清构图冲突可从历史任务重选，重搜不改原图，复核通过后才允许暂存', async (t) => {
  const { api, config, failed } = await conflictingImport(t);
  const { id, rev, selection } = failed;
  // Simulate records written by the previous version, before the explicit flag.
  const legacy = api.store.get('film-import', id);
  delete legacy.posterConflict;
  api.store.set('film-import', id, legacy);
  const resumed = create(config);
  t.after(() => resumed.store.db.close());
  const call = (name, p) => resumed.perform('import' + name, p, owner);
  assert((await call('Desk', {})).tasks.find((j) => j.id === id).posterConflict);
  await assert.rejects(call('Confirm', { entries: [{ id, rev }] }), /预览已变化/);
  const lookup = { job: id, rev, side: 'back', op: 'refetch' };
  const again = await call('Media', lookup);
  assert(again.posterConflict && !again.canConfirm);
  assert.deepEqual(again.selection, selection);
  await assert.rejects(call('Media', lookup), /预览已经更新/);
  const other = again.found.find((r) => !Object.values(selection).includes(r.sourceId));
  assert(other);
  const choose = { job: id, rev: again.rev, side: 'back', op: 'choose' };
  await assert.rejects(call('Media', { ...choose, sourceId: selection.front }), /相似/);
  const fixed = await call('Media', { ...choose, sourceId: other.sourceId });
  assert.equal(fixed.status, 'READY_TO_IMPORT');
  assert(!fixed.posterConflict && fixed.canConfirm);
  assert.equal(fixed.selection.front, selection.front);
  assert.equal(fixed.selection.back, other.sourceId);
  assert.deepEqual(fixed.core, failed.core);
  const [draft] = await call('Confirm', { entries: [{ id, rev: fixed.rev }] });
  assert.equal(draft.status, 'IMPORTED');
  while (resumed.imports.running.size) await wait(20);
});
test('冲突后使用本地授权文件更换正面，保留背面，取消后禁止重选', async (t) => {
  const { call, failed } = await conflictingImport(t);
  const { print } = require('./film-fixture.cjs');
  const payload = {
    job: failed.id,
    rev: failed.rev,
    op: 'upload',
    side: 'front',
    credit: '测试',
    license: '自制样张',
    bytes: (await print(rows[0], 'c', false)).toString('base64'),
    mime: 'image/jpeg',
  };
  await assert.rejects(call('Media', payload), /授权/);
  const fixed = await call('Media', { ...payload, allowed: true });
  assert.equal(fixed.selection.back, failed.selection.back);
  assert.notEqual(fixed.selection.front, failed.selection.front);
  assert(fixed.film.visual.posters.front.locked && fixed.canConfirm && !fixed.posterConflict);
  const cancelled = await call('Control', { job: failed.id, op: 'cancel' });
  await assert.rejects(call('Media', { ...payload, allowed: true, rev: cancelled.rev }), /预览已经更新/);
});
test('重搜途中取消，迟到的结果不能恢复已取消的相似图任务', async (t) => {
  const { call, failed, api } = await conflictingImport(t);
  let release;
  api.imports.posters.run = (task) =>
    new Promise((resolve) => {
      task.found = [];
      release = resolve;
    });
  const pending = call('Media', { job: failed.id, rev: failed.rev, op: 'refetch', side: 'front' });
  await call('Control', { job: failed.id, op: 'cancel' });
  release();
  await assert.rejects(pending, /预览已更新/);
  const [stopped] = (await call('Status', { ids: [failed.id] })).jobs;
  assert.equal(stopped.status, 'CANCELLED');
  assert(!stopped.posterConflict);
});
test('改用本地文件可中止慢速候选检索，旧请求不能更改版本', async (t) => {
  const { api, call, failed } = await conflictingImport(t);
  const controller = new AbortController();
  api.imports.posters.run = async (task, signal) => {
    assert.equal(signal, controller.signal);
    await wait(1);
    task.found = [];
  };
  const lookup = { job: failed.id, rev: failed.rev, op: 'refetch', side: 'back' };
  const pending = api.perform('importMedia', lookup, owner, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  const [original] = (await call('Status', { ids: [failed.id] })).jobs;
  assert.equal(original.rev, failed.rev);
  assert.deepEqual(original.selection, failed.selection);
});
