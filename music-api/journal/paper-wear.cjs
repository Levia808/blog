'use strict';
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');
const { paperConfig } = require('../../static/js/perception-films-data.js');

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const signature = (config) => hash(JSON.stringify(config, Object.keys(config).sort()));
const clamp = (x) => Math.min(1, Math.max(0, x));
const byte = (x) => Math.min(255, Math.max(0, Math.round(x)));

// Independent Mulberry32 streams keep scratches in place when the grain changes.
function stream(key) {
  let state = parseInt(hash(key).slice(0, 8), 16);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Value noise in print coordinates, never tiled or tied to screen pixels.
function field(seed, sx, sy = sx) {
  const rand = stream(seed);
  const stride = Math.ceil(780 / sx) + 2;
  const grid = Float32Array.from({ length: stride * (Math.ceil(1170 / sy) + 2) }, rand);
  return (x, y) => {
    x /= sx;
    y /= sy;
    const i = (x | 0) + (y | 0) * stride;
    let u = x - (x | 0),
      v = y - (y | 0);
    u *= u * (3 - 2 * u);
    v *= v * (3 - 2 * v);
    return (
      (1 - v) * (grid[i] * (1 - u) + grid[i + 1] * u) +
      v * (grid[i + stride] * (1 - u) + grid[i + stride + 1] * u)
    );
  };
}

function marks(pixels, width, height, config, crease) {
  const rng = stream(config.seed + (crease ? ':crease' : ':scratch'));
  const level = (crease ? config.creases : config.scratches) * config.intensity;
  if (!level) return;
  const scale = width / 780;
  const count = (crease ? 6 : 16) + Math.round(level * 28);
  for (let index = 0; index < count; index++) {
    const side = rng() < 0.65;
    const reach = crease ? 6 : config.protectCenter ? 58 : 320;
    const start = rng() * reach;
    const x0 = rng() < 0.5 ? start : 780 - start;
    const y0 = rng() < 0.5 ? start : 1170 - start;
    const nearCorner = crease && index < 2;
    const inset = 12 + rng() * 31;
    const originX = side ? x0 : nearCorner ? (x0 > 390 ? 780 - inset : inset) : rng() * 780;
    const originY = side ? (nearCorner ? (y0 > 585 ? 1170 - inset : inset) : rng() * 1170) : y0;
    const length = crease ? 21 + rng() * 65 : 4 + rng() * 27;
    const angle =
      (side ? (x0 > 390 ? Math.PI : 0) : y0 > 585 ? -Math.PI / 2 : Math.PI / 2) + (rng() - 0.5) * 2.5;
    const dx = Math.cos(angle),
      dy = Math.sin(angle);
    const bend = (rng() - 0.5) * (crease ? 5 : 1);
    const depth = (0.55 + 0.45 * rng()) * Math.min(crease ? 85 : 65, level * (crease ? 1700 : 2800));
    const radius = (crease ? 1.1 : 0.65) + rng() * 0.5;
    for (
      let y = Math.max(0, Math.floor((originY - length - 4) * scale));
      y < Math.min(height, (originY + length + 4) * scale);
      y++
    ) {
      for (
        let x = Math.max(0, Math.floor((originX - length - 4) * scale));
        x < Math.min(width, (originX + length + 4) * scale);
        x++
      ) {
        const u = (x + 0.5) / scale - originX,
          v = (y + 0.5) / scale - originY;
        const t = (u * dx + v * dy) / length;
        if (t < 0 || t > 1) continue;
        const d = (v * dx - u * dy - bend * t * (1 - t) * 4) / radius;
        if (d < -1 || d > 2) continue;
        const ridge = clamp(1 - Math.abs(d)) - (crease ? 0.55 * clamp(1 - Math.abs(d - 1)) : 0);
        const amount = depth * ridge * Math.sin(Math.PI * t) * (0.45 + 0.55 * rng());
        const i = (y * width + x) * 3;
        for (let c = 0; c < 3; c++) pixels[i + c] = byte(pixels[i + c] + amount);
      }
    }
  }
}

function weather(pixels, width, height, config) {
  const { seed, intensity, grain, edgeWear, cornerWear, inkFade, protectCenter } = config;
  const base = field(seed + ':ink', 98);
  const contact = field(seed + ':edge', 35);
  const pitting = field(seed + ':chips', 5);
  const tooth = field(seed + ':grain', 2.7, 1.35);
  const fiber = stream(seed + ':fibers');
  const stock = stream(seed + ':paper');
  const paper = 211 + stock() * 22;
  const corners = Array.from({ length: 4 }, (_, i) => {
    const random = stream(seed + ':corner:' + i);
    return { rx: 17 + random() * 28, ry: 15 + random() * 36, pressure: 0.47 + random() * 0.53 };
  });
  for (let y = 0; y < height; y++) {
    const v = ((y + 0.5) * 1170) / height,
      ey = Math.min(v, 1170 - v);
    for (let x = 0; x < width; x++) {
      const u = ((x + 0.5) * 780) / width,
        ex = Math.min(u, 780 - u);
      const d = Math.min(ex, ey);
      const i = (y * width + x) * 3;
      const noise = fiber() - 0.5,
        grainValue = tooth(u, v) - 0.5;
      const protect = protectCenter ? 0.16 + 0.84 * clamp(1 - d / 110) ** 2 : 1;
      const pigment = base(u, v);
      let loss = 0;
      if (d < 55) {
        const { rx, ry, pressure } = corners[(u > 390 ? 1 : 0) + (v > 585 ? 2 : 0)];
        const pressureMap = contact(u, v);
        const broken = pitting(u, v) + 0.5 * noise + grainValue * 0.27;
        const rim = (ex < ey ? 1.16 : 0.86) * (pressureMap ** 3 * 8 + 2.4 * broken - 2.47);
        const chip = clamp((rim - d) * 0.85 + 0.35) * clamp(0.18 + broken);
        const arc = ex / rx + ey / ry;
        const corner = clamp(1.08 - arc + 0.76 * (broken - 0.5));
        const rub = clamp(1 - Math.abs(arc - 0.86) * 11) * clamp(broken + 0.18);
        loss = Math.min(
          0.89,
          intensity * (edgeWear * chip * 8.3 + cornerWear * pressure * (corner * 15 + rub * 5)),
        );
      }
      const fade = inkFade * intensity * protect * pigment ** 2 * 2.1;
      const grainDelta = grain * intensity * protect * (grainValue * 235 + noise * 92);
      for (let c = 0; c < 3; c++) {
        const value = pixels[i + c];
        const pulp = paper - 4 * c + noise * 20 - 29 * clamp((value - 170) / 65);
        pixels[i + c] = byte(value + grainDelta + (pulp - value) * (loss + (1 - loss) * fade));
      }
    }
  }
  marks(pixels, width, height, config, true);
  marks(pixels, width, height, config, false);
}

const formats = {
  full: { width: 960, height: 1440, quality: 87 },
  thumb: { width: 400, height: 600, quality: 86 },
};
const encoder = {
  format: 'webp',
  effort: 5,
  fit: 'cover',
  position: 'centre',
  enlarge: false,
  revision: 1,
  vips: sharp.versions.vips,
  webp: sharp.versions.webp,
};

async function atomic(file, bytes) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  await fs.writeFile(tmp, bytes, { mode: 0o600 });
  await fs.rename(tmp, file);
}

async function bake({ bytes, id, settings, cache, preview = false, allowed = false }) {
  if (allowed !== true) throw Error('请先核对海报的衍生处理许可。');
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(id)) throw Error('请先填写有效的影片 ID。');
  const config = await paperConfig(id, settings);
  const sourceHash = hash(bytes),
    configHash = signature(config);
  const result = { sourceHash, configHash, config, images: {} };
  if (!config.enabled || !config.intensity) return result;
  const targets = preview ? ['thumb'] : ['full', 'thumb'];
  const key = hash(JSON.stringify({ sourceHash, configHash, formats, encoder }));
  if (!preview) {
    await fs.mkdir(cache, { recursive: true, mode: 0o700 });
    for (const tier of targets) {
      const name = key + '-' + tier + '.webp';
      const file = path.join(cache, name);
      try {
        const data = await fs.readFile(file);
        if (data.toString('ascii', 8, 12) === 'WEBP' && data.readUInt32LE(4) + 8 === data.length)
          result.images[tier] = { name, data, hit: true };
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
      }
    }
    if (targets.every((tier) => result.images[tier])) return result;
  }

  if (bytes.length > 25 * 1024 * 1024) throw Error('海报不能超过 25 MiB。');
  const source = sharp(bytes, { limitInputPixels: 30000000 }).rotate();
  const meta = await source.metadata();
  if (!['webp', 'jpeg', 'png'].includes(meta.format) || meta.pages > 1)
    throw Error('仅支持静态 JPG、PNG 或 WebP。');
  // Bake on the same centre crop as the 236 x 354 CSS insert. Never enlarge a small source.
  const oriented = meta.autoOrient || meta;
  const unit = Math.floor(
    Math.min(oriented.width / 2, oriented.height / 3, formats[preview ? 'thumb' : 'full'].width / 2),
  );
  if (unit < 1) throw Error('封面尺寸过小。');
  const width = unit * 2,
    height = unit * 3;
  const crop = source.resize(width, height, { fit: 'cover', position: 'centre' }).toColourspace('srgb');
  const alpha = meta.hasAlpha ? await crop.clone().extractChannel('alpha').raw().toBuffer() : null;
  const pixels = await crop.removeAlpha().raw().toBuffer();
  weather(pixels, width, height, config);
  for (const tier of targets) {
    if (result.images[tier]) continue;
    const name = key + '-' + tier + '.webp';
    const spec = formats[tier];
    const print = sharp(pixels, { raw: { width, height, channels: 3 } });
    if (alpha) print.joinChannel(alpha, { raw: { width, height, channels: 1 } });
    const data = await print
      .resize(spec.width, spec.height, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: spec.quality, effort: preview ? 3 : encoder.effort })
      .toBuffer();
    if (!preview) await atomic(path.join(cache, name), data);
    result.images[tier] = { name, data, hit: false };
  }
  return result;
}

module.exports = { bake, atomic, signature, weather };
