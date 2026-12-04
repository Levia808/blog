const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { extract } = require('../static/js/audio-metadata.js');

const title = '曲名 · Test';
const artist = '测试歌手';
const album = '测试专辑';
const formats = [
  ['mp3', 'audio/mpeg', 'libmp3lame', 'mp3'],
  ['m4a', 'audio/mp4', 'aac', 'ipod'],
  ['ogg', 'audio/ogg', 'libvorbis', 'ogg'],
  ['flac', 'audio/flac', 'flac', 'flac'],
  ['wav', 'audio/wav', 'pcm_s16le', 'wav']
];

async function run() {
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'blog-music-tags-'));
  try {
    for (const [ext, mime, codec, format] of formats) {
      const output = path.join(dir, 'unrelated-name.' + ext);
      const tags = ['-metadata', 'title=' + title, '-metadata', 'artist=' + artist, '-metadata', 'album=' + album];
      execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=1.4', '-c:a', codec, ...tags, '-f', format, output]);
      const track = await extract(new File([fs.readFileSync(output)], 'unrelated-name.' + ext, { type: mime }));
      assert.equal(track.title, title, ext);
      assert.equal(track.artist, artist, ext);
      assert.equal(track.album, album, ext);
      assert.ok(track.duration > 0, ext);
      assert.equal(track.coverDataUrl, null, ext);
    }
    // Match a real import: Vorbis UTF-8 tags, an embedded JPEG, and a generic browser MIME type.
    const artwork = path.join(dir, 'artwork.jpg');
    const flac = path.join(dir, 'with-cover.flac');
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=firebrick:s=640x640', '-frames:v', '1', '-threads', '1', artwork]);
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=1.4', '-i', artwork, '-map', '0:a', '-map', '1:v',
      '-c:a', 'flac', '-c:v', 'copy', '-disposition:v', 'attached_pic', '-metadata', 'title=标题 = Title',
      '-metadata', 'artist=Artist, 路灯', '-metadata', 'album=专辑', flac]);
    let embeddedImage;
    const canvas = {
      getContext: () => ({ fillRect() {}, drawImage() {} }),
      toDataURL: () => 'data:image/jpeg;base64,' + fs.readFileSync(artwork).toString('base64')
    };
    global.Image = class {
      naturalWidth = 640;
      naturalHeight = 640;
      async decode() { embeddedImage = await fetch(this.src).then(response => response.blob()); }
    };
    global.document = { createElement: () => canvas };
    try {
      const track = await extract(new Blob([fs.readFileSync(flac)], { type: 'application/octet-stream' }));
      assert.equal(track.title, '标题 = Title');
      assert.equal(track.artist, 'Artist, 路灯');
      assert.equal(track.album, '专辑');
      assert.equal(track.duration, 1);
      assert.equal(embeddedImage?.type, 'image/jpeg');
      assert.deepEqual(Buffer.from(await embeddedImage.arrayBuffer()), fs.readFileSync(artwork));
      assert.match(track.coverDataUrl, /^data:image\/jpeg;base64,/);
    } finally { delete global.Image; delete global.document; }
    const bytes = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=1', '-c:a', 'libmp3lame', '-f', 'mp3', 'pipe:1']);
    const untagged = await extract(new File([bytes], '不是歌名.mp3', { type: 'audio/mpeg' }));
    assert.equal(untagged.title, '');
    assert.equal(untagged.artist, '');
    assert.equal(untagged.coverDataUrl, null);
    console.log('Metadata: MP3, M4A, OGG, FLAC, WAV tags, FLAC embedded cover, and untagged filename fallback verified.');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
