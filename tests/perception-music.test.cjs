const assert = require('node:assert/strict');
const test = require('node:test');
const { server } = require('../music-api/server.js');

test('anonymous record catalog rate limit keeps the exact public version for saving', async () => {
  const source = require('node:fs').readFileSync(require.resolve('../assets/js/perception-admin-catalog.js'), 'utf8');
  const bytes = Buffer.from('{"albums":[{"title":"测试唱片"}]}\n');
  let requests = 0;
  const read = require('node:vm').runInNewContext(source + '\nreadCatalog', {
    Blob, crypto, TextDecoder, AbortSignal,
    async fetch(url, options) {
      requests++;
      assert.equal(url, 'https://raw.githubusercontent.com/test/blog/main/data/perception.json');
      assert.equal(options.credentials, 'omit');
      assert.equal(options.headers, undefined);
      return new Response(bytes);
    },
  });
  const api = {
    path: '/repos/test/blog/contents/data/perception.json',
    getGhToken: () => false,
    async ghFetch() { throw Object.assign(Error('API rate limit exceeded'), { status: 403 }); },
  };
  const result = await read(api);
  assert.equal(result.source.albums[0].title, '测试唱片');
  assert.equal(result.sha, require('node:crypto').createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex'));
  await assert.rejects(read({ ...api, getGhToken: () => true }), /rate limit/);
  await assert.rejects(read({ ...api, path: '/repos/test/blog/contents/data/other.json' }), /rate limit/);
  assert.equal(requests, 1);
});

test('record import retries the same NetEase artwork when a CDN node or resize fails', async t => {
  const request = global.fetch;
  const path = '/-aAWuK0-91lgZmDGx7V_kA==/109951172658442765.jpg';
  const album = { id: 213252, name: '21', picUrl: 'http://p1.music.126.net' + path };
  const song = { id: 2117027, name: 'Lovesong', artists: [{ name: 'Adele' }], album };
  const jpeg = Buffer.from('ffd8ffabcd', 'hex');
  const attempts = [];
  let failures = 1;
  t.mock.method(global, 'fetch', async (input, options) => {
    const url = new URL(input);
    assert.equal(options.headers.Cookie, undefined);
    assert.equal(options.redirect, 'error');
    if (url.pathname === '/api/song/detail/') return Response.json({ code: 200, songs: [song] });
    attempts.push(url.href);
    if (failures-- > 0) {
      if (attempts.length === 1) throw new DOMException('CDN timeout', 'TimeoutError');
      return new Response('unavailable', { status: 503 });
    }
    return new Response(jpeg, { headers: { 'Content-Type': 'image/jpg' } });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port + '/api/netease/record?url=';
  const lookup = () => request(base + encodeURIComponent('https://music.163.com/song?id=2117027'));
  const first = await lookup();
  assert.equal(first.status, 200);
  const { record } = await first.json();
  assert.equal(record.title, 'Lovesong');
  assert.equal(record.artist, 'Adele');
  assert.equal(record.tracks[0].id, '2117027');
  assert.equal(record.cover, 'data:image/jpeg;base64,' + jpeg.toString('base64'));
  assert.deepEqual(attempts, ['p1', 'p2'].map(host => 'https://' + host + '.music.126.net' + path + '?param=720y720'));
  attempts.length = 0;
  failures = 2;
  album.picUrl = 'https://p2.music.126.net' + path;
  assert.equal((await lookup()).status, 200);
  assert.deepEqual(attempts, [
    'https://p2.music.126.net' + path + '?param=720y720',
    'https://p1.music.126.net' + path + '?param=720y720',
    'https://p2.music.126.net' + path + '?param=600y600',
  ]);
  attempts.length = 0;
  album.picUrl = 'https://untrusted.invalid' + path;
  assert.equal((await lookup()).status, 502);
  assert.deepEqual(attempts, []);
});

test('record import recognizes PNG bytes served as image/jpg without accepting non-images', async t => {
  const request = global.fetch;
  const song = {id:209400, name:'小步舞曲', album:{picUrl:'https://p2.music.126.net/cover.jpg'}};
  let bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==', 'base64');
  t.mock.method(global, 'fetch', async input => {
    if (input.pathname === '/api/song/detail/') return Response.json({code:200, songs:[song]});
    return new Response(bytes, {headers:{'Content-Type':'image/jpg'}});
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port + '/api/netease/';
  const lookup = route => request(base + route + '?url=' + encodeURIComponent('https://music.163.com/song?id=209400'));
  const result = await lookup('record');
  assert.equal(result.status, 200);
  assert.equal((await result.json()).record.cover, 'data:image/png;base64,' + bytes.toString('base64'));
  const {track} = await (await lookup('song')).json();
  assert.equal(track.cover, '', 'song cards keep their strict MIME check');
  bytes = Buffer.from('<html>unavailable</html>');
  assert.equal((await lookup('record')).status, 502);
});

test('import album and single metadata, relay only published audio on demand', async t => {
  const request = global.fetch;
  const cover = Buffer.from('ffd8ffabcd', 'hex');
  const album = { id: 73, name: 'Album', artist: {name:'One'}, publishTime: Date.UTC(2011,11,31,16), picUrl:'https://p1.music.126.net/test.jpg' };
  const songs = [21, 22].map(id => ({ id, artist:'Two', name:'Track '+id, dt:62500, album }));
  let streams = 0;
  const rates = [];
  global.fetch = async (input, options) => {
    const url = new URL(input);
    assert.equal(options.headers?.Cookie, undefined);
    if (url.hostname === '163cn.tv') return Response.redirect('https://y.music.163.com/m/album?id=73');
    assert.equal(options.redirect, 'error');
    if (url.pathname === '/api/v1/album/73') return Response.json({ code:200, album, songs });
    if (url.pathname === '/api/song/detail/') return Response.json({ code:200, songs });
    if (url.hostname === 'p1.music.126.net') {
      assert.equal(url.searchParams.get('param'), '720y720');
      return new Response(cover,{headers:{'Content-Type':'image/jpeg'}});
    }
    if (url.hostname === 'raw.githubusercontent.com') return Response.json({albums:[{tracks:songs},{hidden:true,tracks:[{id:55}]}]});
    if (url.pathname === '/api/song/enhance/player/url') {
      streams++;
      if (url.searchParams.get('ids') === '[21]') {
        rates.push(+url.searchParams.get('br'));
        if (rates.length === 1) return Response.json({data:[]});
      }
      return Response.json({data:[{id:21,code:200,url:'https://m10.music.126.net/a.mp3'},{id:22,code:200,url:'https://invalid.example/b'}]});
    }
    assert.equal(url.hostname,'m10.music.126.net');
    assert.equal(options.headers.Range,'bytes=0-2');
    return new Response(Buffer.from('abc'), {status:206,headers:{'content-type':'audio/mpeg','content-range':'bytes 0-2/42'}});
  };
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { global.fetch = request; server.close(); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/netease/';
  const find = url => request(base + 'record?url=' + encodeURIComponent(url));
  for (const url of ['https://163cn.tv/r1','https://music.163.com/#/album?id=73','https://music.163.com/album/73']) {
    const {record} = await (await find(url)).json();
    assert.deepEqual(record.tracks.map(t=>t.id), ['21','22']);
    assert.equal(record.year, 2012);
    assert.equal(record.artist, 'One');
    assert.equal(record.cover, 'data:image/jpeg;base64,'+cover.toString('base64'));
    assert.equal(JSON.stringify(record).includes('126.net'),false);
  }
  assert.equal((await find('https://example.com/album?id=73')).status,400);
  const {record} = await (await find('https://music.163.com/song?id=21')).json();
  assert.equal(record.kind,'single');
  assert.equal(record.tracks[0].seconds,63);
  assert.equal((await request(base+'preview?id=55')).status,404);
  assert.equal(streams,0);
  assert.equal((await request(base+'preview?id=22')).status,404);
  const r=await request(base+'preview?id=21',{headers:{Range:'bytes=0-2'}});
  assert.equal(r.status,206);
  assert.equal(r.headers.get('content-range'),'bytes 0-2/42');
  assert.equal(await r.text(),'abc');
  assert.deepEqual(rates,[999000,320000]);
  const again = await request(base+'preview?id=21',{headers:{Range:'bytes=0-2'}});
  assert.equal(await again.text(),'abc');
  assert.equal(rates.length,2);
});
