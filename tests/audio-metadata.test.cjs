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
    const bytes = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=1', '-c:a', 'libmp3lame', '-f', 'mp3', 'pipe:1']);
    const untagged = await extract(new File([bytes], '不是歌名.mp3', { type: 'audio/mpeg' }));
    assert.equal(untagged.title, '');
    assert.equal(untagged.artist, '');
    assert.equal(untagged.coverDataUrl, null);
    console.log('Metadata: MP3, M4A, OGG, FLAC, WAV tags and untagged filename fallback verified.');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
