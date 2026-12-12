const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { audioExtension, digest, findDuplicate, publishTrack } = require('../static/js/music-upload.js');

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

test('checks audio availability before adding a track to the public player', async () => {
  const target = { id: 'music-1', ...track };
  const existing = { sha: 'manifest-sha' };
  const order = [];
  await publishTrack(target, {
    ensurePlayable: async value => { assert.equal(value, target); order.push('audio'); },
    readPublication: async value => { assert.equal(value, target); order.push('read'); return existing; },
    toManifest: value => { assert.equal(value, target); order.push('manifest'); return { id: value.id }; },
    writePublication: async (value, entry, manifest) => {
      assert.equal(value, target);
      assert.equal(entry, existing);
      assert.deepEqual(manifest, { id: target.id });
      order.push('write');
    }
  });
  assert.deepEqual(order, ['audio', 'read', 'manifest', 'write']);
});

test('does not publish a track when its audio is not publicly playable', async () => {
  let wrote = false;
  await assert.rejects(publishTrack(track, {
    ensurePlayable: async () => { throw new Error('audio not deployed'); },
    readPublication: async () => assert.fail('must not read a manifest'),
    toManifest: () => assert.fail('must not build a manifest'),
    writePublication: async () => { wrote = true; }
  }), /audio not deployed/);
  assert.equal(wrote, false);
});
