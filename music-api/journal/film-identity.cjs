'use strict';
const simplify = require('opencc-js').Converter({ from: 'tw', to: 'cn' });
const { check } = require('./schema.cjs');
const norm = (value) =>
  simplify(
    String(value || '')
      .normalize('NFKC')
      .toLowerCase(),
  ).replace(/[^\p{L}\p{N}]/gu, '');
const idPattern = /^[1-9]\d{0,14}$/;
const imdbPattern = /^tt\d{7,10}$/;
function parse(input) {
  const invalid = { type: 'invalid' };
  if (typeof input !== 'string' || input.length > 500) return invalid;
  const s = input.normalize('NFKC').trim();
  if (!s || /[\x00-\x1f<>\\]/.test(s)) return invalid;
  const lower = s.toLowerCase();
  if (/^tmdb:\s*[1-9]\d{0,14}$/.test(lower)) return { type: 'tmdb', id: lower.split(':')[1].trim() };
  if (/^(?:imdb:\s*)?tt\d{7,10}$/.test(lower)) return { type: 'imdb', id: lower.match(/tt\d+/)[0] };
  if (/^https?:\/\//i.test(s)) {
    let u;
    try {
      u = new URL(s);
    } catch {
      return invalid;
    }
    if (
      u.username ||
      u.password ||
      u.port ||
      (s.includes('%') && u.pathname.includes('%')) ||
      /\/\.\.?\//.test(s)
    )
      return invalid;
    const h = u.hostname.replace(/^www\./, ''),
      p = u.pathname;
    let m;
    if (h === 'themoviedb.org' && (m = p.match(/^\/movie\/([1-9]\d{0,14})(?:-[\w-]+)?\/?$/)))
      return { type: 'tmdb', id: m[1] };
    if (['imdb.com', 'm.imdb.com'].includes(h) && (m = p.match(/^\/title\/(tt\d{7,10})\/?$/)))
      return { type: 'imdb', id: m[1] };
    if (h === 'movie.douban.com' && (m = p.match(/^\/subject\/([1-9]\d{1,14})\/?$/)))
      return { type: 'douban', id: m[1] };
    if (h === 'letterboxd.com' && (m = p.match(/^\/film\/([a-z0-9-]{1,150})\/?$/)))
      return { type: 'letterboxd', id: m[1] };
    return invalid;
  }
  if (
    /^(?:[\w+.-]+:\/|(?:tmdb|imdb|file|ftp|javascript|data):|\/|tt\d+$)|^[^\s]+\.[a-z]{2,}\//i.test(s) ||
    s.length > 160
  )
    return invalid;
  if (/^\d+$/.test(s) && s.length >= 5)
    return idPattern.test(s) ? { type: 'tmdb', id: s, numeric: true } : invalid;
  // A bare four-digit subtitle may be part of the title. Search the full string as well.
  const m = s.match(/^(.+?)(?:\s*\(((?:18|19|20|21)\d\d)\)|\s+((?:18|19|20|21)\d\d))$/);
  const year = m && +(m[2] || m[3]);
  const ambiguousYear = m?.[3] && year > new Date().getFullYear() + 2;
  const title = (m && !ambiguousYear ? m[1] : s).trim();
  if (!norm(title)) return invalid;
  return {
    type: 'title',
    title,
    year: ambiguousYear ? null : year,
    full: m?.[3] ? s : null,
    numeric: idPattern.test(s) ? s : null,
  };
}
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const old = row;
    row = [i];
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(row[j - 1] + 1, old[j] + 1, old[j - 1] + (a[i - 1] !== b[j - 1] ? 1 : 0));
  }
  return row[b.length];
}
const names = (f) =>
  [f.title, f.originalTitle, f.englishTitle, ...(f.alternativeTitles || [])].filter(Boolean);
const directors = (f) => (Array.isArray(f.director) ? f.director : [f.director].filter(Boolean));
const sameTitle = (a, b) => names(a).some((n) => names(b).some((t) => norm(n) === norm(t)));
function duplicate(f, films) {
  const rows = films.filter((x) => x.kind !== 'series' && x.tmdbType !== 'tv');
  const match = (x, k) => !!(x[k] && f[k] && String(x[k]) === String(f[k]));
  const conflict = (x, k) => x[k] && f[k] && !match(x, k);
  const found = rows.filter((x) => match(x, 'tmdbId') || match(x, 'imdbId'));
  if (found.length > 1 || found.some((x) => conflict(x, 'tmdbId') || conflict(x, 'imdbId')))
    return { conflict: true };
  if (found.length) return { existing: found[0] };
  const byTitle = rows.filter(
    (x) =>
      x.year === f.year &&
      sameTitle(x, f) &&
      (!x.director?.length ||
        !f.director?.length ||
        directors(x).some((d) => directors(f).some((v) => norm(v) === norm(d)))),
  );
  if (!byTitle.length) return {};
  if (byTitle.length > 1 || byTitle.some((x) => conflict(x, 'tmdbId') || conflict(x, 'imdbId')))
    return { conflict: true };
  return { existing: byTitle[0] };
}
function rank(q, rows, films = []) {
  const target = norm(q.title),
    full = norm(q.full),
    unique = new Map();
  for (const row of rows) {
    if (!idPattern.test(row.tmdbId) || !row.title || row.kind === 'series') continue;
    const f = unique.get(row.tmdbId);
    if (f) f.alternativeTitles = [...new Set([...f.alternativeTitles, ...names(row)])];
    else unique.set(row.tmdbId, { ...row, alternativeTitles: [...(row.alternativeTitles || [])] });
  }
  const ranked = [];
  for (const f of unique.values()) {
    let score = 0,
      exact = false,
      related = false;
    if (q.type === 'title') {
      for (const name of names(f)) {
        const s = norm(name);
        if (!s) continue;
        const yearOK = !q.year || q.year === f.year;
        if ((full && s === full) || (target === s && yearOK)) {
          exact = true;
          score = 100;
          continue;
        }
        if (s === target) {
          score = Math.max(score, 68);
          continue;
        }
        if (s.startsWith(target) || (target.startsWith(s) && !/^\d+$/.test(target.slice(s.length))))
          related = true;
        const ratio = 1 - distance(target, s) / Math.max(target.length, s.length);
        score = Math.max(
          score,
          s.includes(target) || target.includes(s) ? 64 : 0,
          Math.round(88 * ratio) - (yearOK ? 0 : 20),
        );
      }
      if (q.numeric === f.tmdbId) score = Math.max(score, 62);
      if (score < 50) continue;
    } else {
      exact = true;
      score = 120;
    }
    ranked.push({ ...f, score, exact, related });
  }
  ranked.sort((a, b) => b.score - a.score || Number(b.popularity || 0) - Number(a.popularity || 0));
  if (!ranked.length)
    return { status: 'NO_MATCH', candidates: [], message: '未找到可靠匹配，请补充原片名、年份或 TMDB ID。' };
  const best = ranked[0];
  const ambiguous =
    !best.exact ||
    q.numeric === true ||
    (q.type === 'title' && q.numeric) ||
    ranked.slice(1).some((f) => best.score - f.score < 17 || (!q.year && f.related));
  if (ambiguous) return { status: 'AMBIGUOUS', candidates: ranked.slice(0, 40) };
  const { existing, conflict } = duplicate(best, films);
  if (conflict)
    return { status: 'AMBIGUOUS', candidates: ranked, message: '已有收藏的标识有冲突，请核对后手动处理。' };
  return {
    status: existing ? 'ALREADY_EXISTS' : 'UNIQUE_MATCH',
    candidates: ranked.slice(0, 40),
    existing: existing?.id,
  };
}
function candidate(r) {
  check(idPattern.test(r?.id) && !r.first_air_date && (r.title || r.original_title), '电影身份无效');
  return {
    tmdbId: String(r.id),
    imdbId: imdbPattern.test(r.imdb_id) ? r.imdb_id : null,
    title: r.title || r.original_title,
    originalTitle: r.original_title,
    year: +r.release_date?.slice(0, 4) || null,
    poster: r.poster_path,
    popularity: r.popularity,
    director: r.credits?.crew?.filter((x) => x.job === 'Director').map((x) => x.name) || [],
  };
}
module.exports = { simplify, norm, parse, rank, duplicate, candidate, idPattern, imdbPattern, names };
