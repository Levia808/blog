'use strict';
const { tmdbRequest } = require('./tmdb-config.cjs');
const fs = require('node:fs'),
  path = require('node:path');
const { request, unique, inspect } = require('./network.cjs');
const { link, uid, web } = require('./schema.cjs');
const { processImage } = require('./media.cjs');

// A search hit confers no rights. Only previously reviewed records or an explicit
// server licence for that exact host may be processed without another review.
async function discover(film, config, count, signal) {
  if (!count || !(config.tmdb || config.tmdbKey) || !/^\d+$/.test(film.tmdbId)) return [];
  const {url,headers} = tmdbRequest(
    (film.kind === 'series' ? 'tv' : 'movie') +
    '/' +
    film.tmdbId +
    '/images?include_image_language=null', config);
  const { value } = await request(url, ['api.themoviedb.org'], {
    signal,
    headers,
  });
  if (String(value.id) !== String(film.tmdbId)) return [];
  return (value.backdrops || [])
    .filter((v) => /^\/[a-zA-Z0-9]+\.jpg$/.test(v.file_path) && v.width >= 1000)
    .sort((a, b) => b.width - a.width)
    .slice(0, count)
    .map((v, i) => ({
      ...link(
        film.id,
        'https://www.themoviedb.org/' +
          (film.kind === 'series' ? 'tv' : 'movie') +
          '/' +
          film.tmdbId +
          '/images/backdrops#' +
          v.file_path.slice(1),
      ),
      site: 'TMDB',
      title: film.title + ' · 候选剧照 ' + (i + 1),
      image: 'https://image.tmdb.org/t/p/original' + v.file_path,
    }));
}
async function processResearch(job, config, store, signal) {
  const { film, options: o, out: r } = job;
  const local = job.mock;
  const max = Math.min(o.sources, o.quality === '快速' ? 2 : o.quality === '均衡' ? 6 : 20);
  const automatic = [];
  const pool = unique(
    [...r.base.sources, ...r.found].filter((s) => s.enabled && web(s.url)).sort((a, b) => b.priority - a.priority),
  );
  const sources = [],
    freshMedia = [],
    media = [];
  const permitted = pool.filter((s) => s.verified && s.license);
  const hashes = new Set(r.base.media.map((m) => m.hash));
  let inspected = 0,
    images = 0;
  for (let item of pool) {
    signal.throwIfAborted();
    const host = new URL(item.url).hostname;
    const rule = Object.hasOwn(config.licenses || {}, host) ? config.licenses[host] : null;
    const prior = permitted.includes(item);
    if (!prior && (!rule?.analysis || !rule?.research || !rule?.license || !r.found.includes(item))) continue;
    let s = prior ? item : { ...item, rights: { research: true, analysis: true }, license: rule.license };
    if (s.rights.research && s.rights.analysis && inspected < max) {
      inspected++;
      if (!s.summary && !local) {
        try {
          const extracted = await (config.extractor || inspect)(s, config, signal);
          if (extracted.canonical && new URL(extracted.canonical).hostname !== host) continue;
          s = { ...extracted, verified: false };
        } catch {
          job.warnings.push('无法解析来源 ' + s.id);
          continue;
        }
      }
      const text = (s.title + ' ' + s.summary).toLowerCase();
      if (![film.title, film.originalTitle].some((t) => t && text.includes(t.toLowerCase()))) continue;
      if (!prior) automatic.push(s);
      sources.push({
        id: s.id,
        title: s.title,
        author: s.author,
        summary: s.summary.slice(0, 1200),
        excerpt: s.rights.quote || s.rights.translation ? s.excerpt : '',
        translation: !!s.rights.translation,
      });
    }
    if (!prior || !s.rights.image || !s.rights.storage) continue;
    for (const m of r.base.media.filter((m) => m.sourceId === s.id && m.verified)) {
      if (media.length >= o.images) break;
      const meta = path.join(store.media, m.hash, 'info.json');
      if (!fs.existsSync(meta)) continue;
      const info = JSON.parse(fs.readFileSync(meta));
      if (info.sharpness < 0.5 || info.width < 600) {
        job.warnings.push('清晰度或尺寸不足 · ' + m.id);
        continue;
      }
      media.push({ ...m, width: info.width, height: info.height });
    }
    if (!local && item.image && web(item.image) && images < o.images && media.length < o.images && item.credit) {
      images++;
      try {
        const response = await request(item.image, config.images, {
          signal,
          redirects: 3,
          max: 16 * 1024 * 1024,
          accept: ['image/jpeg', 'image/png', 'image/webp'],
        });
        const hash = await processImage(store.media, response.data, response.mime, true);
        if (hashes.has(hash)) continue;
        hashes.add(hash);
        const m = {
          id: uid(),
          filmId: film.id,
          hash,
          sourceId: item.id,
          credit: item.credit,
          verified: false,
          alt: '',
          tags: '',
          caption: '',
          spoiler: false,
        };
        store.set('owner', film.id + '-' + hash, { sourceId: item.id });
        freshMedia.push(m);
        job.warnings.push('新图待核验归属及剧透 · ' + item.id);
      } catch {
        job.warnings.push('图片导入失败 · ' + item.id);
      }
    }
  }
  if (!sources.length) job.warnings.push('没有获准的相关影评，限短篇，需补充来源');
  if (!media.length) job.warnings.push('暂无已核验图片，略过视觉匹配');
  const size =
    sources.length < 2
      ? '简短'
      : o.length === '自动'
        ? sources.length >= 5 && o.quality === '精细'
          ? '深度'
          : '标准'
        : o.length;
  return {
    sources,
    media,
    automatic,
    freshMedia,
    length: { 简短: '300–500 字', 标准: '1000–2000 字', 深度: '3000–5000 字' }[size],
  };
}
module.exports = { discover, processResearch };
