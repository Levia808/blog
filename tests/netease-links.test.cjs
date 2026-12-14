const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const context = { window: {}, URL, URLSearchParams };
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../static/js/netease-links.js'), 'utf8'), context);
const find = value => Array.from(context.window.NeteaseLinks.find(value));

test('shared NetEase parser accepts approved song and album links only', () => {
  for (const [url, kind, id] of [
    ['https://music.163.com/#/album?id=73', 'album', '73'],
    ['https://music.163.com/song?id=21', 'song', '21'],
    ['https://y.music.163.com/m/album?id=73', 'album', '73'],
    ['https://music.163.com/outchain/player?type=1&id=73', 'album', '73'],
    ['https://163cn.tv/r1', 'short', undefined]
  ]) {
    const [link] = find(url);
    assert.equal(link?.kind, kind, url);
    assert.equal(link?.id, id, url);
  }
  for (const url of [
    'https://example.com/album?id=73',
    'https://music.163.com.evil.test/album?id=73',
    'javascript://music.163.com/album?id=73',
    'https://music.163.com/album?id=not-numeric',
    'https://163cn.tv.evil.test/r1'
  ]) assert.deepEqual(find(url), [], url);
  assert.equal(find('share https://music.163.com/#/album?id=73 thanks')[0].start, 6);
});
