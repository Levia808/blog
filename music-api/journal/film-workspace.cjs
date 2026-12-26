'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { check, uid } = require('./schema.cjs');
const { digest } = require('./media.cjs');
const { duplicate, norm } = require('./film-identity.cjs');
const { identity, distinct } = require('./posters.cjs');
const data = require('../../static/js/perception-films-data.js');
const hash = (value) => digest(JSON.stringify(value ?? null));
const sides = ['front', 'back'];
const pending = (j) => j.status === 'IMPORTED' && !j.published;
const active = (j) =>
  [
    'QUEUED',
    'RESOLVING',
    'FETCHING_METADATA',
    'FETCHING_MEDIA',
    'PREPARING_VISUALS',
    'VALIDATING',
    'ENRICHING',
    'PAUSING',
  ].includes(j.status);
const empty = (v) => v == null || v === '' || (Array.isArray(v) && !v.length);
const missing = (v) => empty(v) || v === 0;
const omitted = [
  'id',
  'kind',
  'visual',
  'hidden',
  'collectionPoster',
  'posterDerivatives',
  'addedAt',
  'backdrops',
  'note',
  'detail',
  'personalNotes',
  'watchedAt',
  'favorite',
  'fieldLocks',
  'personalRating',
  'editorial',
  'relatedArticles',
];
function patch(before, after) {
  const changes = [];
  for (const [key, value] of Object.entries(after)) {
    if (key === 'cover' || omitted.includes(key) || empty(value) || hash(before[key]) === hash(value))
      continue;
    if (before.fieldLocks?.[key]) continue;
    if (['tmdbId', 'imdbId'].includes(key) && before[key]) continue;
    changes.push({ key, old: before[key], value, selected: missing(before[key]) });
  }
  for (const key of ['spineColor', 'textColor', 'wearIntensity', 'medium']) {
    if (
      !before.fieldLocks?.[key] &&
      after.visual?.[key] != null &&
      before.visual?.[key] !== after.visual[key]
    )
      changes.push({
        key: 'visual.' + key,
        old: before.visual?.[key],
        value: after.visual[key],
        selected: empty(before.visual?.[key]),
      });
  }
  return changes;
}

const editable = [
  'title',
  'originalTitle',
  'tmdbId',
  'year',
  'director',
  'kind',
  'genres',
  'runtime',
  'overview',
  'edition',
  'editionRuntime',
  'editionDate',
  'note',
  'detail',
  'relatedArticles',
  'links',
  'favorite',
  'watchedAt',
  'hidden',
  'fieldLocks',
  'backdrops',
];
const look = ['spineColor', 'textColor', 'spineTitle', 'wearIntensity', 'paperWear', 'posters'];
function gaps(f) {
  const pair = data.posters(f);
  return [
    ...[
      'title',
      'originalTitle',
      'director',
      'runtime',
      'countries',
      'originalLanguage',
      'genres',
      'overview',
      'credits',
      'ratings',
      'links',
      'alternativeTitles',
      'trailers',
    ].filter((k) => !f.fieldLocks?.[k] && missing(f[k])),
    ...['spineColor', 'textColor', 'medium', 'wearIntensity'].filter(
      (k) => !f.fieldLocks?.[k] && f.visual?.[k] == null,
    ),
    ...sides.filter((k) => !pair[k].url && !pair[k].locked),
  ];
}
function sameFilm(a, b) {
  return (
    a &&
    b &&
    a.id === b.id &&
    a.year === b.year &&
    (!a.tmdbId || String(a.tmdbId) === String(b.tmdbId)) &&
    (!a.imdbId || !b.imdbId || a.imdbId === b.imdbId) &&
    (!a.originalTitle || norm(a.originalTitle) === norm(b.originalTitle))
  );
}
// The private copy is the existing IMPORTED checkpoint. There is never a second catalog on disk.
class FilmWorkspace {
  owned(owner) {
    return [...this.jobs.values()].filter((j) => j.owner === owner);
  }
  drafts(owner) {
    return this.owned(owner).filter(pending);
  }
  collection(owner) {
    const films = new Map(this.catalog().films.map((f) => [f.id, f]));
    for (const j of this.drafts(owner)) films.set(j.saved.id, j.saved);
    return films;
  }
  prefs(owner) {
    return this.store.get('film-preferences', owner) || { auto: false, paused: false, parallel: 2 };
  }
  desk(owner, p) {
    const jobs = this.owned(owner).filter((j) => !j.published && j.status !== 'CANCELLED');
    const rows = jobs.map((j) => {
      const f = j.saved || j.preview || j.film || j.info?.film || j.chosen;
      const editorial = this.queue.jobs.get(j.editorial?.job);
      return {
        id: j.id,
        batch: j.batch,
        position: j.position,
        rev: j.rev,
        input: j.input,
        kind: j.kind || 'import',
        status: j.status,
        posterConflict: j.status === 'FAILED' && !!j.posterConflict,
        title: f?.title || j.input,
        year: f?.year,
        filmId: j.target || j.existing || f?.id,
        changed: j.changed,
        message: j.message,
        warning: j.warnings?.join(' '),
        fields: j.applied,
        missing: j.missing,
        retryable: j.retryable,
        editorial: editorial?.status || j.editorial?.message,
        thumb: j.found?.find((r) => r.sourceId === j.selection?.front)?.preview,
      };
    });
    const posters = [...this.queue.jobs.values()]
      .filter(
        (j) =>
          j.type === 'posters' &&
          j.owner === owner &&
          j.status !== '已取消' &&
          this.store.get('poster-latest', j.filmId) === j.id,
      )
      .map((j) => ({
        id: j.id,
        filmId: j.filmId,
        kind: 'poster',
        title: j.film.title,
        status:
          {
            等待: 'QUEUED',
            运行: 'FETCHING_MEDIA',
            暂停: 'PAUSED',
            失败: 'FAILED',
            部分完成: 'NEEDS_ATTENTION',
          }[j.status] || 'COMPLETED',
        message: j.error || j.progress,
        changed: j.created,
        side: j.side,
        thumb: j.found?.[0]?.preview,
      }));
    const films = this.collection(owner);
    const drafts = jobs
      .filter((j) => pending(j) && p.known?.[j.id] !== j.rev)
      .map((j) => {
        const images = {};
        for (const k of sides) {
          const m = data.posters(j.saved)[k];
          if (!m.assetId) continue;
          const thumb = path.join(this.store.media, m.assetId, '280.webp');
          if (fs.existsSync(thumb)) images[m.assetId] = fs.readFileSync(thumb).toString('base64');
        }
        return { id: j.id, rev: j.rev, film: j.saved, images, sources: j.provenance, stills: j.stills };
      });
    const states = Object.fromEntries([...films].map(([id, f]) => [id, { hash: hash(f), gaps: gaps(f) }]));
    // A completed enrichment is already reflected in its staged film.
    const staged = new Set(rows.filter((t) => t.status === 'IMPORTED').map((t) => t.filmId));
    const tasks = [...rows, ...posters]
      .filter(
        (t) => !(t.status === 'COMPLETED' && ['fill', 'extras'].includes(t.kind) && staged.has(t.filmId)),
      )
      .sort((a, b) => b.changed - a.changed);
    for (const t of tasks) if (p.seen?.[t.id] === t.rev && t.rev != null) delete t.thumb;
    return {
      tasks,
      drafts,
      states,
      preferences: this.prefs(owner),
      local: !!this.c.localPublish,
      fixture: !!this.c.fixture,
      previewOnly: !!this.c.livePreview,
      configured: !!(this.c.tmdb || this.c.tmdbKey),
      credentials: this.credentials?.status(),
      publish: !!this.git || !!this.c.localPublish,
      model: !!this.c.model,
    };
  }
  schedule(owner, film, kind, manual = false) {
    const prefs = this.prefs(owner);
    if (!film || film.kind === 'series' || film.tmdbType === 'tv') return;
    const fields = gaps(film);
    const signature = hash([film.tmdbId, film.originalTitle, film.year, fields]);
    const prior = this.owned(owner)
      .reverse()
      .find((j) => j.target === film.id && j.kind === kind && j.status !== 'CANCELLED');
    if (
      prior &&
      (active(prior) ||
        prior.status === 'PAUSED' ||
        (['READY_TO_IMPORT', 'PARTIALLY_COMPLETED'].includes(prior.status) && prior.base === hash(film)))
    )
      return prior;
    if (
      kind === 'fill' &&
      (!fields.length || (!manual && prior?.signature === signature && Date.now() - prior.changed < 86400000))
    )
      return;
    const j = {
      id: uid(),
      owner,
      input: film.title,
      target: film.id,
      existing: film.id,
      batch: uid(),
      position: 0,
      rev: 0,
      kind,
      priority: manual ? 2 : kind === 'extras' ? 3 : 4,
      created: Date.now(),
      timings: {},
      warnings: [],
      update: true,
      refresh: kind === 'check',
      signature,
      sourceDraft: this.drafts(owner).find((d) => d.saved.id === film.id)?.id,
      original: film,
      progressive: kind === 'extras',
    };
    if (film.tmdbId)
      j.chosen = {
        tmdbId: String(film.tmdbId),
        originalTitle: film.originalTitle,
        year: film.year,
        imdbId: film.imdbId,
        title: film.title,
      };
    else j.input = [film.originalTitle || film.title, '(' + film.year + ')'].join(' ');
    this.jobs.set(j.id, j);
    j.groupPaused = prefs.paused && kind === 'fill';
    this.stage(j, j.groupPaused ? 'PAUSED' : 'QUEUED');
    return j;
  }
  manage(owner, p) {
    const pref = this.prefs(owner);
    if (p.parallel != null) {
      check(Number.isInteger(p.parallel) && p.parallel >= 1 && p.parallel <= 6, '并发需为 1–6');
      pref.parallel = this.parallel = p.parallel;
    }
    if (typeof p.auto === 'boolean') pref.auto = p.auto;
    if (typeof p.paused === 'boolean') pref.paused = p.paused;
    this.store.set('film-preferences', owner, pref);
    if (typeof p.paused === 'boolean')
      for (const j of this.owned(owner)) {
        if (j.kind !== 'fill') continue;
        if (p.paused && active(j) && j.status !== 'PAUSING') {
          j.groupPaused = true;
          this.pause(j);
        } else if (!p.paused && j.groupPaused) {
          j.groupPaused = false;
          this.resume(j);
        }
      }
    if (p.op === 'scan' || p.op === 'check' || p.auto === true) {
      const films = this.collection(owner);
      const keys = p.ids || [...films.keys()];
      check(Array.isArray(keys) && keys.every((k) => films.has(k)), '请选择已保存的影片');
      for (const id of new Set(keys))
        this.schedule(owner, films.get(id), p.op === 'check' ? 'check' : 'fill', !!p.ids);
    }
    this.pump();
    return pref;
  }
  pause(j) {
    if (!this.running.has(j.id)) return this.stage(j, 'PAUSED', '已暂停');
    this.stage(j, 'PAUSING', '正在暂停，保留已完成的步骤');
    this.running.get(j.id).abort();
  }
  resume(j) {
    if (j.status === 'PAUSING') {
      j.resumeAfter = true;
      return;
    }
    if (j.status === 'PAUSED') this.stage(j, 'QUEUED');
  }
  saveDraft(owner, f, meta = {}) {
    const old = this.drafts(owner).find((d) => d.saved.id === f.id);
    const source = this.catalog().films.find((v) => v.id === f.id);
    const issue = data.validateCatalog({ films: [f] }, this.c.mediaOrigin);
    check(!issue, issue);
    const rows = [...this.collection(owner).values()].filter((v) => v.id !== f.id);
    const dup = duplicate(f, rows);
    check(!dup.existing && !dup.conflict, '收藏中已有对应影片，请核对身份。', 409);
    const j = old
      ? structuredClone(old)
      : {
          id: uid(),
          batch: uid(),
          owner,
          rev: 0,
          created: Date.now(),
          base: hash(source),
          existing: source?.id,
          input: f.title,
          kind: 'draft',
          warnings: [],
          provenance: {},
          timings: {},
        };
    j.saved = f;
    j.stagedAt ??= j.created;
    j.records = {};
    j.selection = {};
    for (const k of sides) {
      const m = data.posters(f)[k];
      if (!m.assetId) continue;
      const r = this.store.get('poster', m.sourceId);
      if (!r && m.url === data.posters(source || {})[k].url) continue;
      check(
        r && r.sha === m.assetId && r.filmKey === identity(f) && r.credit === m.credit && r.reviewed,
        '海报归属或版本已更改',
        409,
      );
      check(!r.previewOnly || this.c.livePreview, '仅限本机的海报不可暂存到正式环境', 403);
      j.records[k] = r;
      j.selection[k] = r.sourceId;
    }
    check(distinct(Object.values(j.records)).length === Object.keys(j.records).length, '请使用不同构图');
    j.provenance = { ...j.provenance, ...meta.provenance };
    if (meta.stills?.length) j.stills = meta.stills;
    if (meta.found?.length) j.found = meta.found;
    j.applied = [...new Set([...(j.applied || []), ...(meta.applied || [])])];
    this.stage(j, 'IMPORTED', '已暂存，待发布。');
    this.jobs.set(j.id, j);
    return j;
  }
  edit(owner, p) {
    check(!this.publishing, '正在提交快照，请稍后再保存', 409);
    const old = this.collection(owner).get(p.film?.id);
    check(p.base === (old ? hash(old) : null), '影片已更新，请先核对最新资料。', 409);
    const f = structuredClone(old || { id: p.film.id, visual: { medium: 'vhs' } });
    const provenance = {};
    // The form supplies defaults for absent keys. They are not human edits.
    const shown = old ? data.normalizeFilm(old) : {};
    for (const [to, from, keys, before] of [
      [f, p.film, editable, shown],
      [(f.visual ||= {}), p.film.visual || {}, look, shown.visual || {}],
    ]) {
      for (const k of keys)
        if (Object.hasOwn(from, k) && hash(before[k]) !== hash(from[k])) {
          if (k === 'posters') {
            for (const side of sides) {
              const a = data.posters(old || {})[side],
                b = data.posters(p.film)[side];
              if (a.locked && b.locked) check(a.url === b.url, '请先解锁海报');
              check(!b.url || b.assetId || b.url === a.url, '需要已核验的来源');
            }
            f.cover = data.posters(p.film).front.url;
            if (f.cover !== old?.cover) {
              delete f.collectionPoster;
              delete f.posterDerivatives;
            }
          }
          to[k] = from[k];
          provenance[k] = { mode: 'manually-edited', provider: '人工', fetchedAt: new Date().toISOString() };
        }
    }
    check(
      typeof f.title === 'string' &&
        typeof f.id === 'string' &&
        Array.isArray(f.director) &&
        Array.isArray(f.genres || []) &&
        Array.isArray(f.links || []) &&
        Array.isArray(f.relatedArticles || []) &&
        typeof (f.visual.spineTitle || '') === 'string',
      '请检查影片资料',
    );
    const j = this.saveDraft(owner, f, { provenance, applied: Object.keys(provenance) });
    if (this.prefs(owner).auto) {
      this.schedule(owner, f, 'fill');
      this.pump();
    }
    return { id: j.id, rev: j.rev };
  }
  async applyMissing(j, signal) {
    while (this.publishing) await require('node:timers/promises').setTimeout(80, null, { signal });
    signal.throwIfAborted();
    const previous = this.getSource(j);
    const latest = previous?.saved || this.catalog().films.find((v) => v.id === j.target);
    check(
      sameFilm(j.original, latest) && sameFilm(latest, j.film),
      '影片版本或身份已变更，请重新核对。',
      409,
    );
    const result = structuredClone(latest),
      pair = data.posters(latest);
    const applied = [],
      provenance = {};
    for (const { key, value } of patch(latest, j.film)) {
      const visual = key.startsWith('visual.'),
        k = visual ? key.slice(7) : key;
      const obj = visual ? (result.visual ||= {}) : result;
      if (latest.fieldLocks?.[k] || !(visual ? obj[k] == null : missing(obj[k]))) continue;
      obj[k] = value;
      applied.push(key);
      provenance[k] = j.provenance[k] || j.provenance.visual;
    }
    for (const k of sides) {
      if (pair[k].url || pair[k].locked || !j.records?.[k]) continue;
      if (j.records[k].filmKey !== identity(result)) {
        j.warnings.push('影片主创或身份已变更，请重新查找海报。');
        continue;
      }
      pair[k] = data.posters(j.film)[k];
      applied.push(k);
      if (k === 'front') result.cover = pair.front.url;
      (result.visual ||= {}).posters = pair;
    }
    if (applied.length || (j.stills?.length && !previous?.stills?.length))
      this.saveDraft(j.owner, result, { provenance, applied, stills: j.stills, found: j.found });
    j.applied = applied;
    j.signature = hash([result.tmdbId, result.originalTitle, result.year, gaps(result)]);
    const attention = j.mediaFailure || j.warnings.length;
    this.stage(
      j,
      attention ? 'NEEDS_ATTENTION' : 'COMPLETED',
      applied.length ? '已补全 ' + applied.length + ' 项' : '没有可补全的新资料',
    );
  }
  getSource(j) {
    if (j.sourceDraft) check(this.jobs.get(j.sourceDraft)?.status !== 'CANCELLED', '草稿已撤回', 409);
    return this.drafts(j.owner).find((d) => d.saved.id === j.target);
  }
}
module.exports = { FilmWorkspace, active, gaps, hash, patch, empty };
