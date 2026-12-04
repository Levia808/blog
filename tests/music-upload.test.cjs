const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { audioExtension, digest, findDuplicate } = require('../static/js/music-upload.js');

const bytes = new TextEncoder().encode('ID3 fixture A').buffer;
const clone = new TextEncoder().encode('ID3 fixture B').buffer;
const track = { storage_path: 'owner/old-name.mp3', audio_url: 'https://example.test/old-name.mp3' };
const gitHash = input => createHash('sha1').update(`blob ${input.byteLength}\0`).update(Buffer.from(input)).digest('hex');

test('matches previous Git blobs and new paths by content, independently of file names', async () => {
  const hash = await digest(bytes);
  assert.equal(audioExtension(bytes, 'flac'), 'mp3');
  assert.equal(await digest(bytes.slice(0)), hash);
  assert.notEqual(await digest(clone), hash);
  const path = `owner/sha256-${hash}.mp3`;
  const matching = async () => new Map([[track.audio_url, gitHash(bytes)]]);
  assert.equal(await findDuplicate([track], path, bytes, hash, matching), track);
  assert.equal(await findDuplicate([track], path, clone, await digest(clone), matching), undefined);
  const canonical = { ...track, storage_path: path };
  assert.equal(await findDuplicate([canonical], path, bytes, hash, () => assert.fail('already matched by path')), canonical);
});

test('actually verifies legacy files from the media backend and stops if they are unavailable', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(bytes));
  const hash = await digest(bytes);
  assert.equal(await findDuplicate([track], 'new', bytes, hash), track);
  fetch.mock.mockImplementation(async () => new Response(clone));
  assert.equal(await findDuplicate([track], 'new', bytes, hash), undefined);
  fetch.mock.mockImplementation(async () => new Response('', { status: 404 }));
  await assert.rejects(findDuplicate([track], 'new', bytes, hash), /无法读取旧音频/);
});
