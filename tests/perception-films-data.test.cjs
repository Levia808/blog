const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const dataTools = require('../static/js/perception-films-data.js');

const catalog = require('../music-api/journal/test/film-catalog.json');
const published = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/perception-films.json'), 'utf8'));
assert.equal(dataTools.validateCatalog(published), '');
assert.deepEqual(dataTools.normalizeCatalog({ startIndex: 0, films: [] }), { startIndex: 0, films: [] });

assert.equal(catalog.films.length, 5);
assert.equal(dataTools.validateCatalog(catalog), '');
assert.equal(dataTools.normalizeCatalog(catalog).startIndex, 2);
assert.equal(dataTools.normalizeCatalog(catalog).films[2].id, 'blade-runner-2049');
assert.equal(dataTools.normalizeFilm({id:'x', title:'X'}).visual.wearIntensity, .12);
assert.equal(dataTools.slug('花样年华'), dataTools.slug('花样年华'));
assert.equal(dataTools.internalPath('/posts/film-note/'), true);
assert.equal(dataTools.internalPath('//example.com/'), false);
assert.equal(dataTools.mediaUrl('https://blog-go3.pages.dev/media/media/perception-films/poster.webp'), true);
assert.equal(dataTools.mediaUrl('https://image.tmdb.org/t/p/w500/poster.jpg'), false);

const hiddenStart = structuredClone(catalog);
hiddenStart.films[2].hidden = true;
assert.equal(dataTools.normalizeCatalog(hiddenStart).startIndex, 0);

const duplicate = structuredClone(catalog);
duplicate.films[1].id = duplicate.films[0].id;
assert.match(dataTools.validateCatalog(duplicate), /ID 重复/);

const badKind = structuredClone(catalog);
badKind.films[0].kind = 'feature';
assert.match(dataTools.validateCatalog(badKind), /类型无效/);

const largeCatalog = {
  startIndex: 50,
  films: Array.from({length:100}, (_, index) => ({
    id:'test-film-' + index,
    title:'测试影片 ' + index,
    year:2000 + index % 24,
    kind:'movie',
    director:['测试导演']
  }))
};
assert.equal(dataTools.validateCatalog(largeCatalog), '');
assert.deepEqual(dataTools.visibleRange(50, 100, 20), {start:30, end:70});
assert.deepEqual(dataTools.visibleRange(999, 1000, 64), {start:935, end:999});

process.stdout.write('影视数据校验通过（含 100 条片单与长列表窗口边界）。\n');
