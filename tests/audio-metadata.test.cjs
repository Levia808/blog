const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { extract, extractCover, makeCover } = require('../static/js/audio-metadata.js');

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
      assert.equal(track.coverStatus, 'missing', ext);
    }
    // Match a real import: Vorbis UTF-8 tags, an embedded JPEG, and a generic browser MIME type.
    const artwork = path.join(dir, 'artwork.jpg');
    const flac = path.join(dir, 'with-cover.flac');
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=firebrick:s=640x640', '-frames:v', '1', '-threads', '1', artwork]);
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=1.4', '-i', artwork, '-map', '0:a', '-map', '1:v',
      '-c:a', 'flac', '-c:v', 'copy', '-disposition:v', 'attached_pic', '-metadata', 'title=标题 = Title',
      '-metadata', 'artist=Artist, 路灯', '-metadata', 'album=专辑', flac]);
    const jpeg = fs.readFileSync(artwork);
    const audio = fs.readFileSync(flac);
    const damaged = Buffer.from([0xff, 0xd8, 0xff, 0, 0]);
    let embeddedImage;
    const decoded = [];
    const canvas = {
      getContext: () => ({ fillRect() {}, drawImage() {} }),
      toDataURL: () => 'data:image/jpeg;base64,' + jpeg.toString('base64')
    };
    global.Image = class {
      naturalWidth = 640;
      naturalHeight = 640;
      async decode() {
        embeddedImage = await fetch(this.src).then(response => response.blob());
        decoded.push(embeddedImage.size);
        if (embeddedImage.size === damaged.length) throw new Error('JPEG decoder rejected the corrupt front image');
      }
    };
    global.document = { createElement: () => canvas };
    try {
      const track = await extract(new Blob([audio], { type: 'application/octet-stream' }));
      assert.equal(track.title, '标题 = Title');
      assert.equal(track.artist, 'Artist, 路灯');
      assert.equal(track.album, '专辑');
      assert.equal(track.duration, 1);
      assert.equal(embeddedImage?.type, 'image/jpeg');
      assert.deepEqual(Buffer.from(await embeddedImage.arrayBuffer()), jpeg);
      assert.match(track.coverDataUrl, /^data:image\/jpeg;base64,/);
      assert.equal(track.coverStatus, 'found');
      assert.match(await makeCover(new Blob([jpeg], { type: 'application/octet-stream' })), /^data:image\/jpeg;base64,/);
      assert.equal(await makeCover(new Blob(['<svg/>'], { type: 'image/png' })), null);

      // Add a corrupt front-picture block after the valid picture, so preference and fallback are both exercised.
      let block = 4;
      while ((audio[block] & 127) !== 6) block += 4 + audio.readUIntBE(block + 1, 3);
      const imageStart = audio.indexOf(jpeg, block + 4);
      const pictureEnd = block + 4 + audio.readUIntBE(block + 1, 3);
      assert.equal(imageStart + jpeg.length, pictureEnd);
      const front = Buffer.concat([audio.subarray(block, imageStart), damaged]);
      front.writeUIntBE(front.length - 4, 1, 3);
      front.writeUInt32BE(3, 4);
      front.writeUInt32BE(damaged.length, imageStart - block - 4);
      decoded.length = 0;
      const twoPictures = await extractCover(new Blob([audio.subarray(0, pictureEnd), front, audio.subarray(pictureEnd)]));
      assert.equal(twoPictures.coverStatus, 'found');
      assert.deepEqual(decoded, [damaged.length, jpeg.length]);
      assert.deepEqual(await extractCover(new Blob([audio.subarray(0, block), front, audio.subarray(pictureEnd)])),
        { coverDataUrl: null, coverStatus: 'unreadable' });
    } finally { delete global.Image; delete global.document; }
    const bytes = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=1', '-c:a', 'libmp3lame', '-f', 'mp3', 'pipe:1']);
    const untagged = await extract(new File([bytes], '不是歌名.mp3', { type: 'audio/mpeg' }));
    assert.equal(untagged.title, '');
    assert.equal(untagged.artist, '');
    assert.equal(untagged.coverDataUrl, null);
    console.log('Metadata: MP3, M4A, OGG, FLAC, WAV tags, embedded cover preference and fallback, and untagged filename fallback verified.');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
