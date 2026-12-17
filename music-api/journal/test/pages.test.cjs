'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const { setTimeout: wait } = require('node:timers/promises');
const { pages, sessions } = require('../pages.cjs');
const { fixture, source } = require('./film-fixture.cjs');

test('Pages film service checks origin and admin authentication before processing input', async (t) => {
  const app = require('node:http').createServer(pages({}));
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  t.after(() => app.close());
  const url = 'http://127.0.0.1:' + app.address().port + '/api/journal/importSearch';
  const headers = { origin: 'https://l3via.cc.cd', 'content-type': 'application/json' };
  const preflight = await fetch(url, { method: 'OPTIONS', headers });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), headers.origin);
  assert.equal((await fetch(url, { method: 'POST', headers, body: '{}' })).status, 401);
  assert.equal((await fetch(url, { method: 'OPTIONS', headers: { origin: 'https://other.invalid' } })).status, 403);
});

test('Direct imports isolate tabs, preserve duplicate protection and export only confirmed artwork', async () => {
  const config = fixture();
  config.licenses['image.tmdb.org'].previewOnly = true;
  const perform = sessions(config);
  const editor = randomUUID();
  const api = (action, p, owner = 'a') => perform('import' + action, { editor, catalog: source, ...p }, owner);
  await assert.rejects(api('Credentials'), { status: 404 });
  await assert.rejects(api('Publish'), { status: 404 });
  const result = await api('Search', { input: '降临', instant: true });
  assert.equal(result.status, 'UNIQUE_MATCH');
  const batch = await api('Start', { input: '降临\n星际穿越\n沙丘\n降临' });
  assert.equal(batch.length, 3);
  const ids = batch.map(j => j.id);
  await assert.rejects(api('Status', { ids }, 'b'), { status: 410 });
  await assert.rejects(api('Status', { ids, editor: randomUUID() }), { status: 410 });
  let jobs;
  for (let i = 0; i < 300; i++) {
    jobs = (await api('Status', { ids })).jobs;
    if (jobs.every(j => ['READY_TO_IMPORT', 'FAILED', 'NEEDS_SELECTION', 'ALREADY_EXISTS'].includes(j.status))) break;
    await wait(40);
  }
  assert.deepEqual(jobs.map(j => j.status), ['READY_TO_IMPORT', 'ALREADY_EXISTS', 'NEEDS_SELECTION']);
  const { id, rev } = jobs[0];
  const basic = await api('Prepare', { entry: { id, rev } });
  assert.equal(basic.film.title, '降临');
  assert.equal(basic.film.director[0], 'Denis Villeneuve');
  assert.equal(basic.film.cover, '');
  assert.equal(basic.files.length, 0);
  assert(!JSON.stringify(basic).includes('image.tmdb.org'));
  const pair = await api('Prepare', { entry: { id, rev, allowArt: true } });
  assert.equal(pair.files.length, 2);
  for (const { side, image } of pair.files) {
    const ref = pair.film.visual.posters[side];
    assert.equal(ref.contentHash, createHash('sha256').update(Buffer.from(image,'base64')).digest('hex'));
    assert.equal(ref.previewOnly, undefined);
  }
  await assert.rejects(api('Prepare', { entry: { id, rev: rev - 1 } }), { status: 409 });
});
