const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { createHash, webcrypto } = require('node:crypto');
const source = fs.readFileSync(require('node:path').join(__dirname, '../static/js/github-media.js'), 'utf8');
const adminPage = fs.readFileSync(require('node:path').join(__dirname, '../static/admin-cms/index.html'), 'utf8');
const deployWorkflow = fs.readFileSync(require('node:path').join(__dirname, '../.github/workflows/deploy.yml'), 'utf8');
assert.match(adminPage, /github-media\.js\?v=__BLOG_BUILD_VERSION__/);
assert.match(adminPage, /writing\/start\.js\?v=\$\{BLOG_BUILD_VERSION\}/);
assert.match(deployWorkflow, /BLOG_BUILD_VERSION: \$\{\{ github\.sha \}\}/);
assert.match(deployWorkflow, /html\.replace\(marker, os\.environ\['BLOG_BUILD_VERSION'\]\)/);
let credential = 'synthetic-owner', canPush = true, head = 'head-0', refWrites = 0, race = false;
let tree = [], publishedStatus = 404, publishedType = 'text/html';
const requests = [], trees = new Map(), commits = new Map(), blobs = new Map(), listeners = {};
class XHR {
  upload = {}; headers = {};
  open(method, url) { this.method = method; this.path = new URL(url).pathname + new URL(url).search; }
  setRequestHeader(name, value) { this.headers[name] = value; }
  send(raw) {
    const body = raw && JSON.parse(raw);
    requests.push({ method: this.method, path: this.path, body });
    assert.equal(this.headers.Authorization, 'Bearer ' + credential);
    let value = {}, status = 200;
    const route = this.path.replace('/repos/Levia808/blog', '');
    if (this.path === '/user') value = { id: credential === 'synthetic-owner' ? 1 : 2, login: 'synthetic-collaborator' };
    else if (!route) value = { permissions: { push: canPush } };
    else if (route === '/git/blobs') {
      const data = Buffer.from(body.content, 'base64');
      const sha = createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
      blobs.set(sha, data); value = { sha };
      this.upload.onprogress?.({ loaded: raw.length, total: raw.length });
    } else if (route === '/git/ref/heads/main') value = { object: { sha: head } };
    else if (route.startsWith('/git/commits/') && this.method === 'GET') value = { tree: { sha: head } };
    else if (route.startsWith('/git/trees/') && this.method === 'GET') value = { tree, truncated: false };
    else if (route === '/git/trees') { const sha = 'tree-' + trees.size; trees.set(sha, body.tree); value = { sha }; }
    else if (route === '/git/commits') { const sha = 'commit-' + commits.size; commits.set(sha, body); value = { sha }; }
    else if (route === '/git/refs/heads/main') {
      assert.equal(body.force, false, 'publishing never force pushes');
      if (race) { race = false; status = 422; tree.push({ path: 'content/concurrent.md', sha: 'unrelated' }); head = 'concurrent-head'; }
      else {
        const commit = commits.get(body.sha);
        assert.deepEqual(commit.parents, [head], 'concurrent changes must be retained');
        for (const change of trees.get(commit.tree)) {
          tree = tree.filter((entry) => entry.path !== change.path);
          if (change.sha) tree.push({ ...change, size: blobs.get(change.sha).length });
        }
        head = body.sha; refWrites++; value = { object: { sha: head } };
      }
    } else throw new Error('Unexpected synthetic route: ' + route);
    this.status = status; this.responseText = JSON.stringify(value); queueMicrotask(() => this.onload());
  }
}
const publishedAssets = new Map();
const popup = { closed: false, postMessage() {}, close() { this.closed = true; } };
const window = {
  localStorage: { getItem: () => credential, setItem: (_key, value) => { credential = value; } },
  BLOG_PAGES_MEDIA_ORIGIN: 'https://pages.test', crypto: webcrypto,
  addEventListener(name, callback) { listeners[name] = callback; }, dispatchEvent() {}, open() { popup.closed = false; return popup; }
};
vm.runInNewContext(source, {
  window, XMLHttpRequest: XHR, URL, Blob, File, Uint8Array, btoa, atob: (value) => Buffer.from(value, 'base64').toString('binary'),
  location: { hostname: 'blog.test' }, CustomEvent: class {},
  setInterval: () => 1, clearInterval() {},
  fetch: async (url) => ({ status: publishedStatus, headers: { get: () => publishedAssets.get(url) || publishedType } })
});
const media = window.GitHubMedia;
(async () => {
  assert.equal(typeof media.savePost, 'function', 'the editor API must expose post publishing');
  assert.equal((await media.session()).user.id, 'github:1');
  const storage = media.from('media');
  const file = new File(['synthetic-media'], 'a.webp', { type: 'image/webp' });
  const preview = new File(['synthetic-preview'], 'preview-a.webp', { type: 'image/webp' });
  const batch = [{ path: 'user/a.webp', file, options: {} }, { path: 'user/preview-a.webp', file: preview, options: {} }];
  let progress = 0;
  assert.equal((await storage.uploadBatch(batch, { expectedUserId: 'github:1', onUploadProgress: () => progress++ })).error, null);
  assert.equal(refWrites, 1, 'original and preview publish in one atomic commit');
  assert.ok(progress >= 2);
  assert.equal((await storage.uploadBatch(batch)).error, null);
  assert.equal(refWrites, 1, 'a retried upload does not create another deployment');
  const conflict = await storage.upload('user/a.webp', new File(['different'], 'a.webp', { type: 'image/webp' }));
  assert.equal(conflict.error.status, 409);
  assert.equal(refWrites, 1, 'conflicts do not replace an existing file');
  race = true;
  assert.equal((await storage.upload('user/b.webp', file)).error, null);
  assert.ok(tree.some((item) => item.path === 'content/concurrent.md'));
  assert.equal(refWrites, 2);
  assert.equal((await storage.remove(['user/a.webp', 'user/preview-a.webp'])).error, null);
  assert.equal(refWrites, 3, 'original and associated preview are removed in one commit');
  assert.ok(!tree.some((item) => /user\/(?:preview-)?a\.webp$/.test(item.path)));
  assert.ok(tree.some((item) => item.path === 'static/media/media/user/b.webp'), 'other media remains intact');
  assert.ok(tree.some((item) => item.path === 'content/concurrent.md'), 'unrelated content remains intact');
  assert.equal((await storage.remove(['user/a.webp', 'user/preview-a.webp'])).error, null);
  assert.equal(refWrites, 3, 'repeating an already completed removal does not deploy again');
  for (const name of ['../x', 'a//b', '/x', 'a\\b', 'x?token=bad']) assert.throws(() => storage.getPublicUrl(name), /路径/);
  assert.equal(storage.getPublicUrl('a b.webp').data.publicUrl, 'https://pages.test/media/media/a%20b.webp');
  assert.throws(() => media.validateFile(new File([new Uint8Array(25 * 1024 * 1024 + 1)], 'large.mp4', { type: 'video/mp4' })), /25 MiB/);
  assert.throws(() => media.validateFile(new File(['script'], 'unsafe.svg', { type: 'image/svg+xml' })), /SVG/);
  assert.throws(() => media.validateFile(new File(['script'], 'unsafe.js', { type: 'image/png' })), /文件类型/);
  await assert.rejects(media.published('https://pages.test/media/media/new.webp'), (e) => e.status === 425);
  publishedStatus = 200;
  await assert.rejects(media.published('https://pages.test/media/media/new.webp'), (e) => e.status === 425, 'SPA HTML is not a published asset');
  publishedType = 'image/webp';
  await media.published('https://pages.test/media/media/new.webp');
  const mp4 = 'https://pages.test/media/media/ecs/' + 'a'.repeat(64) + '.mp4';
  const poster = 'b'.repeat(64) + '.webp';
  const coverUrl = new URL(poster, mp4).href;
  publishedType = 'text/html';
  publishedAssets.set(mp4, 'video/mp4');
  await assert.rejects(media.published(mp4 + '#poster=' + poster), (e) => e.status === 425, 'video waits for its cover');
  publishedAssets.set(coverUrl, 'image/webp');
  await media.published(mp4 + '#poster=' + poster);
  const pendingAuth = media.authorize();
  const beforeSpoof = credential;
  listeners.message({ origin: 'https://evil.test', source: popup, data: 'authorization:github:success:{"token":"spoofed"}' });
  listeners.message({ origin: 'https://sveltia-cms-auth.18013013170.workers.dev', source: {}, data: 'authorization:github:success:{"token":"spoofed"}' });
  assert.equal(credential, beforeSpoof, 'authorization requires both the trusted origin and the opened popup');
  listeners.message({ origin: 'https://sveltia-cms-auth.18013013170.workers.dev', source: popup, data: 'authorization:github:success:{"token":"synthetic-owner"}' });
  await pendingAuth;
  window.BLOG_PRIVATE_MEDIA_ONLY = true;
  assert.equal((await storage.upload('raw.webp', file)).error.status, 422);
  const expected = createHash('sha256').update('synthetic-media').digest('hex');
  const start = refWrites;
  const derivative = (await media.publishServerCopy(file)).url;
  assert.equal(derivative, '/media/media/ecs/' + expected + '.webp');
  assert.ok(tree.some((entry) => entry.path === 'static' + derivative));
  assert.equal((await media.publishServerCopy(file)).url, derivative);
  assert.equal(refWrites, start + 1, 'a reused prepared copy does not trigger an additional build');
  const png = new Blob(['synthetic-png'], {type:'image/png'});
  const pngUrl = new URL((await media.publishServerCopy(png)).url, 'https://pages.test').href;
  assert.match(pngUrl, /\.png$/);
  await assert.rejects(media.published(pngUrl), (e) => e.status === 425, 'a PNG publication must have the matching MIME');
  publishedAssets.set(pngUrl, 'image/png');
  await media.published(pngUrl);
  const music = media.from('user-audio');
  const audio = new File(['synthetic-audio'], 'track.mp3', { type: 'audio/mpeg' });
  assert.equal((await music.upload('user/track.mp3', audio)).error.status, 422);
  window.BLOG_MEDIA_BACKEND = 'github-pages';
  assert.equal((await music.upload('user/track.mp3', audio)).error, null);
  const musicCommitCount = refWrites;
  assert.equal((await music.upload('user/track.mp3', audio)).error, null);
  assert.equal(refWrites, musicCommitCount, 'a same-content audio retry reuses its published object');
  assert.ok(tree.some((entry) => entry.path === 'static/media/user-audio/user/track.mp3'));
  assert.equal((await storage.upload('raw.webp', file)).error.status, 422);
  const previousCalls = requests.length;
  await assert.rejects(media.publishServerCopy(new Blob(['x'], {type:'image/svg+xml'})), (e) => e.status === 413);
  assert.equal(requests.length, previousCalls);
  tree.push({ type:'blob', path:'static/too-large', size:850000000 });
  await assert.rejects(media.publishServerCopy(file), (e) => e.status === 413);
  assert.ok(!requests.slice(previousCalls).some((r) => r.method === 'POST'), 'over-budget candidate is blocked before GitHub receives the blob');
  const beforeOverBudgetMusic = requests.length;
  assert.equal((await music.upload('user/over-budget.mp3', audio)).error.status, 413);
  assert.ok(!requests.slice(beforeOverBudgetMusic).some((r) => r.method === 'POST'), 'over-budget music is blocked before GitHub receives the audio');
  tree = tree.filter((entry) => entry.path !== 'static/too-large');
  const catalogPath = 'data/perception.json';
  const originalCatalogSha = 'a'.repeat(40);
  tree.push({ type: 'blob', path: catalogPath, sha: originalCatalogSha, size: 12 });
  const coverBytes = Buffer.from('synthetic-cover');
  const catalog = { playlist: 'keep-me', startIndex: 0, albums: [{ title: 'Imported', artist: 'Artist', year: 2026, kind: 'single', cover: 'data:image/webp;base64,' + coverBytes.toString('base64'), tracks: [{ id: '123', name: 'Song', artist: 'Artist', seconds: 60 }] }] };
  const catalogCommitStart = refWrites;
  const catalogResult = await media.savePerception(catalog, originalCatalogSha);
  assert.equal(refWrites, catalogCommitStart + 1, 'catalog and cover are published by one ref update');
  assert.ok(tree.some((entry) => entry.path === 'static/media/media/perception/' + createHash('sha256').update(coverBytes).digest('hex') + '.webp'));
  assert.ok(tree.some((entry) => entry.path === catalogPath));
  assert.equal(catalogResult.albums[0].cover, '/media/media/perception/' + createHash('sha256').update(coverBytes).digest('hex') + '.webp');
  assert.match(catalogResult.sha, /^[a-f0-9]{40}$/i, 'editor receives the committed catalog SHA');
  assert.equal(catalog.playlist, 'keep-me', 'existing catalog fields are preserved');
  const beforeStaleCatalog = refWrites;
  await assert.rejects(media.savePerception(catalog, originalCatalogSha), (e) => e.status === 409, 'stale catalog SHA prevents overwriting newer edits');
  assert.equal(refWrites, beforeStaleCatalog);
  window.PerceptionFilmsData = require('../static/js/perception-films-data.js');
  const filmPath = 'data/perception-films.json';
  const filmSha = 'd'.repeat(40);
  tree.push({ type:'blob', path:filmPath, sha:filmSha, size:12 });
  const path = 'perception-films/example/cover-test.webp';
  const filmCatalog = JSON.stringify({startIndex:0,films:[{id:'example',title:'Example',year:1994,cover:storage.getPublicUrl(path).data.publicUrl}]});
  const beforeFilms = refWrites;
  const saved = await media.saveFilms(filmCatalog, [{path,file}], filmSha);
  assert.equal(refWrites, beforeFilms + 1);
  assert.equal(saved.commit.sha, head);
  assert.equal(saved.content.sha, tree.find(e=>e.path===filmPath).sha);
  assert.ok(tree.some(e=>e.path==='static/media/media/'+path));
  const beforeConflict = requests.length;
  await assert.rejects(media.saveFilms(filmCatalog, [{path,file}], filmSha), e=>e.status===409);
  await assert.rejects(media.saveFilms(filmCatalog, [{path:'wrong/file.webp',file}], saved.content.sha), e=>e.status===400);
  assert.equal(refWrites,beforeFilms+1);
  assert.ok(!requests.slice(beforeConflict).some(r=>r.method==='POST'));
  credential = 'synthetic-reader'; canPush = false;
  const beforeDenied = refWrites;
  await assert.rejects(media.publishServerCopy(file), (e) => e.status === 403);
  assert.equal(refWrites, beforeDenied);
  assert.ok(requests.filter((r) => r.method === 'POST' && r.path.endsWith('/git/commits')).length >= 2);
  console.log('GitHub media: atomic batches, idempotency, branch races, limits, permissions, deployment readiness and OAuth isolation passed.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
