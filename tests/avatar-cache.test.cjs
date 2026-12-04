const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const script = readFileSync(join(__dirname, '../static/js/avatar-cache.js'), 'utf8');
const origin = 'https://l3via.cc.cd';
const pagesOrigin = 'https://blog-go3.pages.dev';
const github = 'https://avatars.githubusercontent.com/u/42?v=4';
const upload = pagesOrigin + '/media/avatars/alice/avatar.webp?v=28a60d20-92cd-4d5d-974c-7fa1461b25d7';
function image() {
  let src = '/favicon.svg';
  return { get src() { return src; }, getAttribute: () => src, setAttribute: (_, value) => { src = value; } };
}
function storage() {
  const entries = new Map();
  return { entries, open: async () => ({
    match: async (key) => entries.get(key)?.clone(), put: async (key, response) => entries.set(key, response),
    keys: async () => [...entries.keys()], delete: async (key) => entries.delete(key)
  }) };
}
function page(caches, handle = async () => new Response('pixels', { headers: { 'content-type': 'image/webp' } })) {
  const requests = [];
  const window = { BLOG_PAGES_MEDIA_ORIGIN: pagesOrigin };
  runInNewContext(script, { window, caches, URL, AbortSignal, Response, location: { origin }, fetch: (url, options) => {
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    requests.push(url);
    return handle(url);
  } });
  return { avatar: window.BlogAvatar, requests };
}

test('same avatar fetches once across elements and page reload, then updates on a new version URL', async () => {
  const caches = storage();
  const first = page(caches);
  const a = image(), b = image();
  await Promise.all([first.avatar.set([a, b], 'alice', github), first.avatar.set([image()], 'alice', github)]);
  assert.deepEqual(first.requests, [github]);
  assert.match(a.src, /^blob:/);
  assert.match(b.src, /^blob:/);
  const reload = page(caches);
  const img = image();
  await reload.avatar.set([img], 'alice');
  const cached = img.src;
  assert.match(cached, /^blob:/);
  await reload.avatar.set([img], 'alice', github);
  assert.equal(img.src, cached);
  assert.deepEqual(reload.requests, []);
  await reload.avatar.set([img], 'alice', upload);
  assert.notEqual(img.src, cached);
  assert.deepEqual(reload.requests, [upload]);
  const reopened = page(caches);
  await reopened.avatar.set([image()], 'alice', upload);
  assert.deepEqual(reopened.requests, []);
});

test('restores only the current account and ignores late image fetches after sign-out', async () => {
  const caches = storage();
  const { avatar } = page(caches);
  const img = image();
  await avatar.set([img], 'alice', github);
  const next = avatar.set([img], 'bob');
  assert.equal(img.src, '/favicon.svg');
  await next;
  assert.equal(img.src, '/favicon.svg');
  let release;
  const slow = page(caches, () => new Promise((resolve) => { release = resolve; }));
  const loading = slow.avatar.set([img], 'bob', upload);
  await new Promise(setImmediate);
  await slow.avatar.set([img], null);
  release(new Response('pixels', { headers: { 'content-type': 'image/webp' } }));
  await loading;
  assert.equal(img.src, '/favicon.svg');
});

test('signed URLs and local previews are not fetched or persisted; storage and CORS failures fall back', async () => {
  const caches = storage();
  const { avatar, requests } = page(caches);
  const img = image();
  const signed = pagesOrigin + '/media/avatars/alice/avatar.webp?token=private';
  await avatar.set([img], 'alice', github);
  await avatar.set([img], 'alice', 'blob:upload-in-progress');
  assert.equal(caches.entries.size, 1, 'a temporary preview preserves the last published avatar');
  for (const value of [signed, 'blob:pending-local-preview']) {
    await avatar.set([img], 'alice', value);
    assert.equal(img.src, value);
  }
  assert.equal(caches.entries.size, 0);
  assert.deepEqual(requests, [github]);
  await page({ open: async () => { throw Error('denied'); } }).avatar.set([img], 'alice', github);
  assert.equal(img.src, github);
  const offline = page(caches, () => { throw Error('CORS'); });
  await offline.avatar.set([img], 'alice', upload);
  assert.equal(img.src, upload);
  assert.equal(caches.entries.size, 0);
});
