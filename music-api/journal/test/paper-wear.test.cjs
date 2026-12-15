'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const { bake, weather } = require('../paper-wear.cjs');
const { paperConfig, validateCatalog } = require('../../../static/js/perception-films-data.js');
const films = require('../../../data/perception-films.json').films;
const tmp = async () => fs.mkdtemp(path.join(os.tmpdir(), 'paper-test-'));
const cover = (background = '#222222') =>
  sharp({ create: { width: 480, height: 720, channels: background.length === 9 ? 4 : 3, background } })
    .png()
    .toBuffer();

test('老片单无需迁移，种子、默认强度和校验按影片独立', async () => {
  const configs = await Promise.all(films.map((f) => paperConfig(f.id)));
  assert.equal(new Set(configs.map((c) => c.seed)).size, films.length);
  for (const c of configs) {
    assert(c.intensity >= 0.12 && c.intensity <= 0.3 && c.preset === 'light' && c.protectCenter);
    assert.deepEqual(await paperConfig('another', c), c);
  }
  for (const invalid of [
    { grain: -0.1 },
    { scratches: 2 },
    { seed: '../a' },
    { algorithmVersion: 2 },
    { preset: 'unlisted' },
    { enabled: 'true' },
  ]) {
    await assert.rejects(paperConfig('film', invalid));
    assert.match(
      validateCatalog({ films: [{ ...films[0], visual: { paperWear: invalid } }] }),
      /纸张|预设|种子/,
    );
  }
  for (const preset of ['pristine', 'natural', 'archive', 'heavy'])
    assert.equal((await paperConfig('film', { preset })).preset, preset);
  assert.match(
    validateCatalog({ films: [{ ...films[0], collectionPoster: { full: 'https://invalid.example' } }] }),
    /封套/,
  );
});

test('缓存按内容和规范化参数复用，重建和换种、换图、修改参数互不污染', async () => {
  const bytes = await cover(),
    cache = await tmp();
  const options = { bytes, id: 'film', cache, allowed: true };
  const a = await bake(options);
  const b = await bake({ ...options, settings: Object.fromEntries(Object.entries(a.config).reverse()) });
  assert(b.images.thumb.hit && b.images.full.hit);
  assert.equal(b.images.full.name, a.images.full.name);
  const c = await bake({ ...options, cache: await tmp() });
  assert.deepEqual(c.images.full.data, a.images.full.data);
  for (const change of [
    { settings: { seed: 'new' } },
    { settings: { grain: 0.42 } },
    { bytes: await cover('#666666') },
  ]) {
    const d = await bake({ ...options, ...change });
    assert.notEqual(d.images.thumb.name, a.images.thumb.name);
    assert(!d.images.full.hit);
    assert.notDeepEqual(d.images.full.data, a.images.full.data);
  }
  await fs.writeFile(path.join(cache, a.images.thumb.name), 'broken');
  const repaired = await bake(options);
  assert(repaired.images.full.hit && !repaired.images.thumb.hit);
  assert.deepEqual(repaired.images.thumb.data, a.images.thumb.data);
  assert.deepEqual(bytes, await cover());
  for (const [key, width] of [
    ['thumb', 400],
    ['full', 480],
  ]) {
    const meta = await sharp(a.images[key].data).metadata();
    assert.equal(meta.format, 'webp');
    assert.equal(meta.width, width);
    assert.equal(meta.height, width * 1.5);
  }
});

test('拒绝未授权或错误输入，预览和全新状态不写正式缓存', async () => {
  const cache = await tmp();
  const options = { bytes: await cover(), id: 'one', cache, allowed: true };
  await assert.rejects(bake({ ...options, allowed: false }), /许可/);
  await assert.rejects(bake({ ...options, bytes: Buffer.from('123') }));
  await assert.rejects(bake({ ...options, id: '../f' }));
  for (const settings of [{ enabled: false }, { preset: 'pristine' }, { intensity: 0 }]) {
    assert.deepEqual((await bake({ ...options, settings })).images, {});
  }
  const proof = await bake({ ...options, preview: true });
  assert.deepEqual(Object.keys(proof.images), ['thumb']);
  assert.deepEqual(await fs.readdir(cache), []);
  const alpha = await bake({ ...options, bytes: await cover('#33333399') });
  assert((await sharp(alpha.images.thumb.data).metadata()).hasAlpha);
});

test('中心保护与磨损分布，关闭各通道时底图保持不变', async () => {
  const w = 400,
    h = 600,
    blank = Buffer.alloc(w * h * 3, 65);
  const config = await paperConfig('test');
  const sample = Buffer.from(blank);
  weather(sample, w, h, config);
  let center = 0,
    edge = 0,
    nc = 0,
    ne = 0;
  for (let i = 0; i < w * h; i++) {
    const x = i % w,
      y = Math.floor(i / w);
    const d = Math.min(x, y, w - 1 - x, h - 1 - y);
    const delta = Math.abs(sample[i * 3] - 65);
    if (d < 4) {
      edge += delta;
      ne++;
    }
    if (d > 100) {
      center += delta;
      nc++;
    }
  }
  assert(center / nc < 1.5 && edge / ne > (center / nc) * 4);
  const untouched = Buffer.from(blank);
  weather(untouched, w, h, {
    ...config,
    grain: 0,
    edgeWear: 0,
    cornerWear: 0,
    creases: 0,
    inkFade: 0,
    scratches: 0,
  });
  assert.deepEqual(untouched, blank);
});
