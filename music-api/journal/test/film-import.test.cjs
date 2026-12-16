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
  for (const [remote, status] of [[401, 'invalid_credentials'], [403, 'forbidden'], [429, 'rate_limited'], [503, 'unavailable']]) {
    provider.api = async () => { throw Object.assign(Error('remote failure'), { remote }); };
    const result = await provider.connection();
    assert.equal(result.status, status);
    assert(!JSON.stringify(result).includes(config.tmdb));
  }
  provider.api = async () => { throw Object.assign(Error('network failure'), { code: 'ECONNRESET' }); };
  assert.equal((await provider.connection()).status, 'unavailable');
});
test('Live 搜索把 TMDB 认证拒绝转为可恢复的配置提示', async (t) => {
  const { api } = setup(t);
  api.imports.provider.api = async () => { throw Object.assign(Error('remote failure'), { status: 502, remote: 401 }); };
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
  assert.throws(() => create({ ...config, preview: true, livePreview: true, tmdb: 'token' }), /Live 预览必须/);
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
