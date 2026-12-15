'use strict';
const sharp = require('sharp');
const { createHash } = require('node:crypto');
const fs = require('node:fs'),
  path = require('node:path');
const { check } = require('./schema.cjs');
const digest = (data) => createHash('sha256').update(data).digest('hex');
async function processImage(dir, bytes, mime, original = false) {
  check(bytes.length <= 16 * 1024 * 1024, '图片超过 16 MiB');
  const expected = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpeg' }[mime];
  check(
    expected &&
      {
        webp: bytes.toString('ascii', 8, 12) === 'WEBP',
        png: bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
        jpeg: bytes[0] === 255 && bytes[1] === 216,
      }[expected],
    '请上传真实 JPEG、PNG 或 WebP',
  );
  const hash = digest(bytes);
  const folder = path.join(dir, hash);
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const file = path.join(folder, 'info.json');
  if (!fs.existsSync(file)) {
    const img = sharp(bytes, { limitInputPixels: 30000000, failOn: 'warning' }).rotate();
    const meta = await img.metadata();
    check(
      meta.format === expected && !(meta.pages > 1) && Math.min(meta.width, meta.height) >= 240,
      '请使用短边至少 240px 的静态图片',
    );
    const { width, height } = meta.autoOrient || meta;
    const widths = [...new Set([280, 680, 1280, 1920, 3200].map((w) => Math.min(w, width)))];
    const sample = await img.clone().resize(256).png().toBuffer();
    const { sharpness } = await sharp(sample).stats();
    for (const w of widths)
      await img
        .clone()
        .resize(w)
        .webp({ quality: w < 500 ? 78 : 88 })
        .toFile(path.join(folder, w + '.webp'));
    fs.writeFileSync(
      file,
      JSON.stringify({ width, height, widths, sharpness: Math.round(sharpness * 100) / 100 }),
    );
  }
  if (original && !fs.existsSync(path.join(folder, 'original')))
    fs.writeFileSync(path.join(folder, 'original'), bytes);
  return hash;
}
function assetsFor(dir, doc, base) {
  return Object.fromEntries(
    doc.media.flatMap(({ hash }) => {
      const file = path.join(dir, hash, 'info.json');
      if (!fs.existsSync(file)) return [];
      const info = JSON.parse(fs.readFileSync(file));
      if (!info.widths.every((w) => fs.existsSync(path.join(dir, hash, w + '.webp')))) return [];
      return [[hash, { ...info, base: base + hash + '-' }]];
    }),
  );
}
function edition(dir, doc, film, proof = false) {
  const { render } = require('./render.cjs');
  const folder = 'film-journal/' + (proof ? 'proof' : 'editions') + '/' + film.id + '/';
  const assets = assetsFor(dir, doc, '/' + folder);
  const files = new Map();
  for (const id of new Set(doc.blocks.flatMap((b) => b.mediaIds))) {
    const hash = doc.media.find((m) => m.id === id)?.hash;
    check(assets[hash], '缺少本地图像');
    for (const w of assets[hash].widths)
      files.set('assets/' + folder + hash + '-' + w + '.webp', fs.readFileSync(path.join(dir, hash, w + '.webp')));
  }
  files.set(
    'assets/' + folder + 'index.json',
    Buffer.from(
      JSON.stringify({
        id: film.id,
        title: film.title + ' · ' + film.originalTitle,
        description: film.title + ' / ' + film.year + ' · ' + film.director.join(', ') + ' · 电影专题',
        proof,
        html: render(doc, film, assets, proof),
      }),
    ),
  );
  return files;
}
module.exports = { processImage, assetsFor, edition, digest };
