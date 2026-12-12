const assert = require('node:assert/strict');
const { server, extractNeteaseSongId } = require('../music-api/server.js');

assert.equal(extractNeteaseSongId('https://music.163.com/song?id=123456'), '123456');
assert.equal(extractNeteaseSongId('https://music.163.com/#/song?id=234567'), '234567');
assert.equal(extractNeteaseSongId('https://y.music.163.com/m/song?id=345678'), '345678');
assert.equal(extractNeteaseSongId('https://music.163.com/song/123456?userid=42'), '123456');
assert.equal(extractNeteaseSongId('https://music.163.com/#/song/234567'), '234567');
assert.equal(extractNeteaseSongId('https://music.163.com/outchain/player?type=2&id=123456'), '123456');
assert.equal(extractNeteaseSongId('https://music.163.com/outchain/player?type=0&id=123456'), '');
assert.equal(extractNeteaseSongId('https://evil.example/song?id=123456'), '');
assert.equal(extractNeteaseSongId('https://music.163.com/playlist?id=123456'), '');
assert.equal(extractNeteaseSongId('https://music.163.com/?id=12#/song?id=234567'), '234567');
assert.equal(extractNeteaseSongId('https://music.163.com/song?id=123456junk'), '');
assert.equal(extractNeteaseSongId('https://user@music.163.com/song?id=123456'), '');

(async () => {
  const realFetch = global.fetch;
  const requests = [];
  global.fetch = async (input, options) => {
    const url = new URL(input);
    requests.push(url.href);
    assert.equal(options.headers.Cookie, undefined);
    if (url.hostname === '163cn.tv') {
      assert.equal(options.redirect, 'manual');
      const location = url.pathname === '/songLink'
        ? 'https://y.music.163.com/m/song?id=123456'
        : 'https://untrusted.invalid/song?id=123456';
      return new Response(null, { status: 302, headers: { location } });
    }
    if (url.pathname === '/api/song/detail/') {
      const id = Number(url.searchParams.get('id'));
      return Response.json({ code: 200, songs: [{ id, name: '样例歌曲', artists: [{ name: '歌手' }], album: { name: '专辑', picUrl: 'http://p1.music.126.net/cover.jpg' } }] });
    }
    if (url.pathname === '/api/song/enhance/player/url') throw new Error('Audio upstream timed out');
    throw new Error('Unexpected upstream request: ' + url.href);
  };
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}/api/netease/song?url=`;
    const lookup = (url) => realFetch(base + encodeURIComponent(url));
    assert.equal((await lookup('https://evil.example/song?id=1')).status, 400);
    assert.equal((await lookup('https://163cn.tv/redirectAway')).status, 400);
    assert.deepEqual(requests, ['https://163cn.tv/redirectAway'], 'never fetch an unrelated redirect target');
    const response = await lookup('http://163cn.tv/songLink');
    assert.equal(response.status, 200, 'missing audio still returns the song card data');
    assert.deepEqual((await response.json()).track, {
      id: 123456, name: '样例歌曲', artist: '歌手', album: '专辑',
      cover: 'https://p1.music.126.net/cover.jpg', url: ''
    });
    assert.ok(requests.includes('https://163cn.tv/songLink'));
    const withWww = await lookup('https://www.163cn.tv/songLink?from=app');
    assert.equal(withWww.status, 200);
    assert.equal((await withWww.json()).track.id, 123456);
  } finally {
    global.fetch = realFetch;
    await new Promise((resolve) => server.close(resolve));
  }
  console.log('NetEase song links: direct and short URLs, redirect allowlist, and metadata without audio passed');
})().catch((error) => { console.error(error); process.exitCode = 1; });
