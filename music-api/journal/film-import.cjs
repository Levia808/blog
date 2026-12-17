'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const { check, uid } = require('./schema.cjs');
const { head, commitFiles } = require('./publish.cjs');
const { Provider, imagePath } = require('./film-provider.cjs');
const { duplicate } = require('./film-identity.cjs');
const { digest } = require('./media.cjs');
const cinema = require('./cinema.cjs');
const { distinct } = require('./posters.cjs');
const data = require('../../static/js/perception-films-data.js');
const sides = ['front', 'back'];
const workflow = [
  'QUEUED',
  'RESOLVING',
  'FETCHING_METADATA',
  'FETCHING_MEDIA',
  'PREPARING_VISUALS',
  'VALIDATING',
];
const ready = (j) => ['READY_TO_IMPORT', 'PARTIALLY_COMPLETED'].includes(j.status);
const { FilmWorkspace, active, hash, patch, empty } = require('./film-workspace.cjs');
const errorText = (e) =>
  e.remote === 401
    ? 'TMDB 凭证无效（HTTP 401），请检查 API Key 或服务端 JOURNAL_TMDB_TOKEN。'
    : e.remote === 403
      ? 'TMDB 拒绝访问（HTTP 403），请检查凭证权限。'
      : e.remote === 429
        ? 'TMDB 请求受限（HTTP 429），请稍后重试。'
        : e.remote >= 500
          ? `TMDB 暂不可用（HTTP ${e.remote}），请稍后重试。`
          : e.remote === 404
            ? '找不到该影片，请核对 ID。'
            : e.status
              ? e.message
              : '网络或图片处理失败，可从此阶段重试。';
const editable = ['title', 'overview', 'edition', 'editionRuntime', 'editionDate', 'spineColor', 'textColor'];
const publicPath = (f, m) => '/media/media/perception-films/' + f.id + '/' + m.assetId + '.webp';
async function colors(store, sha) {
  if (!sha) return { spineColor: '#454545', textColor: '#f6f4ee' };
  const key = 'v1-' + sha;
  const cached = store.get('film-colors', key);
  if (cached) return cached;
  const { palette } = await cinema.analyse([{ hash: sha }], store.media);
  const score = ({ color, weight }) => {
    const rgb = color
      .slice(1)
      .match(/../g)
      .map((n) => parseInt(n, 16));
    const y = rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
    return (
      Math.sqrt(weight) *
      (0.2 + (Math.max(...rgb) - Math.min(...rgb)) / 130) *
      Math.max(0.1, 1 - Math.abs(120 - y) / 130)
    );
  };
  const spineColor = palette.sort((a, b) => score(b) - score(a))[0]?.color || '#454545';
  const textColor = ['#fcfaf5', '#0b0b0b', '#ffffff', '#000000'].find(
    (t) => cinema.contrast(spineColor, t) >= 4.5,
  );
  return store.set('film-colors', key, { spineColor, textColor });
}
class Imports extends FilmWorkspace {
  constructor(queue, catalog, git) {
    super();
    this.queue = queue;
    this.store = queue.store;
    this.c = queue.config;
    this.catalog = catalog;
    this.git = git;
    this.posters = queue.posters;
    this.credentials = this.c.direct ? null : require('./tmdb-config.cjs').settings(this.c);
    this.provider = new Provider(this.posters);
    this.parallel = 2;
    this.running = new Map();
    this.jobs = new Map();
    this.metrics = { max: 0 };
    const restored = this.store
      .all('film-import')
      .reverse()
      .sort((a, b) => a.created - b.created || (a.position || 0) - (b.position || 0));
    for (const j of restored) {
      // Legacy imports stopped before visual() could create a preview.
      if (j.status === 'FAILED' && j.message === '两面构图相同或过于相似' && j.info && j.records)
        j.posterConflict = true;
      if (active(j)) {
        if (j.status === 'PAUSING' || j.progressive || j.target) {
          j.status =
            j.status === 'PAUSING' || (this.prefs(j.owner).paused && j.kind === 'fill') ? 'PAUSED' : 'QUEUED';
          j.rev++;
          this.store.set('film-import', j.id, j);
        } else {
          j.status = 'FAILED';
          j.rev++;
          j.message = '服务已重启，可继续上次处理。';
          this.store.set('film-import', j.id, j);
        }
      }
      this.jobs.set(j.id, j);
    }
    const next = restored.find((j) => j.status === 'QUEUED');
    if (next) {
      this.parallel = this.prefs(next.owner).parallel;
      queueMicrotask(() => this.pump());
    }
  }
  stage(j, status, message = '') {
    j.status = status;
    j.message = message;
    j.rev++;
    j.changed = Date.now();
    this.store.set('film-import', j.id, j);
  }
  get(id, owner) {
    const j = this.jobs.get(id);
    check(j && j.owner === owner, '无权操作该任务', 404);
    return j;
  }
  summary(j) {
    const {
      id,
      batch,
      input,
      status,
      message,
      rev,
      match,
      existing,
      duplicateOf,
      candidates,
      film,
      stills,
      changes,
      provenance,
      warnings,
      selection,
      editorial,
      published,
      timings,
    } = j;
    const found = j.found?.map(
      ({ sourceId, credit, license, width, height, language, preview, provider, url }) => ({
        sourceId,
        credit,
        license,
        width,
        height,
        language,
        preview,
        provider,
        url,
      }),
    );
    return {
      protected: j.protected,
      kind: j.kind,
      applied: j.applied,
      target: j.target,
      core: j.info?.film || j.chosen,
      previewOnly: !!this.c.livePreview,
      posterConflict: j.status === 'FAILED' && !!j.posterConflict,
      canConfirm: !j.posterConflict && (!!this.c.direct || !!j.existing || !!(j.saved || j.film)?.cover),
      replaceable: j.replaceable,
      chosenId: j.chosen?.tmdbId,
      id,
      batch,
      input,
      status,
      message,
      rev,
      match,
      existing,
      duplicateOf,
      candidates,
      film: j.saved || j.preview || film,
      stills,
      changes,
      provenance,
      warnings,
      selection,
      found,
      editorial,
      published,
      timings,
      missing: j.missing,
      retryable: j.retryable,
      mediaFailure: j.mediaFailure,
    };
  }
  start(p, owner) {
    check(typeof p.input === 'string' && p.input.length <= 12500, '片单过长');
    const inputs = [
      ...new Set(
        p.input
          .split(/\r?\n/)
          .map((s) => s.trim().normalize('NFKC'))
          .filter(Boolean),
      ),
    ];
    check(
      inputs.length && inputs.length <= 25 && inputs.every((s) => s.length <= 500),
      '每批 1–25 部，每行最多 500 字',
    );
    const parallel = p.parallel ?? this.prefs(owner).parallel;
    check(Number.isInteger(parallel) && parallel >= 1 && parallel <= 6, '并发需为 1–6');
    const current = [...this.jobs.values()];
    if (p.requestId) {
      check(/^[a-zA-Z0-9-]{1,80}$/.test(p.requestId), '请求编号不正确');
      const existing = current.filter((j) => j.owner === owner && j.requestId === p.requestId);
      if (existing.length) return existing.map((j) => this.summary(j));
    }
    check(
      current.filter((j) => workflow.includes(j.status)).length + inputs.length <= 50,
      '队列已满，请稍后再试',
      429,
    );
    if (inputs.length === 1 && p.progressive && !p.refresh) {
      const same = current.findLast(
        (j) =>
          j.owner === owner &&
          j.progressive &&
          !j.target &&
          j.input === inputs[0] &&
          j.choice === p.choice &&
          (active(j) || (ready(j) && Date.now() - j.changed < 300000)) &&
          !j.published,
      );
      if (same && !this.drafts(owner).some((d) => d.saved.tmdbId === same.chosen?.tmdbId))
        return [this.summary(same)];
    }
    this.parallel = parallel;
    const batch = uid();
    const jobs = inputs.map((input, position) => {
      const j = {
        id: uid(),
        owner,
        input,
        batch,
        position,
        progressive: !!p.progressive,
        priority: inputs.length === 1 ? 1 : 2,
        kind: inputs.length === 1 ? 'import' : 'batch',
        rev: 0,
        requestId: p.requestId,
        created: Date.now(),
        timings: {},
        warnings: [],
        choice: inputs.length === 1 ? p.choice : null,
        refresh: !!p.refresh,
        update: !!p.update,
      };
      this.jobs.set(j.id, j);
      this.stage(j, 'QUEUED');
      return j;
    });
    this.pump();
    return jobs.map((j) => this.summary(j));
  }
  pump() {
    const priority = (j) => (j.priority || 2) - Math.floor((Date.now() - j.created) / 30000);
    const waiting = [...this.jobs.values()]
      .filter((j) => j.status === 'QUEUED')
      .sort((a, b) => priority(a) - priority(b));
    for (const j of waiting) {
      if (this.running.size >= this.parallel) return;
      if (j.status !== 'QUEUED' || this.running.has(j.id)) continue;
      const controller = new AbortController();
      this.running.set(j.id, controller);
      this.metrics.max = Math.max(this.metrics.max, this.running.size);
      this.run(j, controller.signal)
        .catch((e) => {
          if (controller.signal.aborted) return;
          if (e.code === 'POSTER_CONFLICT') j.posterConflict = true;
          j.retryable = ![401, 403, 404].includes(e.remote) && ![400, 403, 409].includes(e.status);
          this.stage(j, 'FAILED', errorText(e));
        })
        .finally(() => {
          this.running.delete(j.id);
          if (j.status === 'PAUSING') {
            const resume = j.resumeAfter;
            delete j.resumeAfter;
            this.stage(j, resume ? 'QUEUED' : 'PAUSED', '已保留上次进度');
          }
          this.pump();
        });
    }
  }
  async run(j, signal) {
    const films = j.target || j.update ? [...this.collection(j.owner).values()] : this.catalog().films;
    if (j.kind === 'extras') {
      this.stage(j, 'ENRICHING', '正在补全预告片');
      const trailers = await this.provider.extras(j.chosen.tmdbId, signal);
      signal.throwIfAborted();
      const { id, tmdbId, year, originalTitle } = j.original;
      j.film = { id, tmdbId, year, originalTitle, trailers, visual: {} };
      j.provenance = {
        trailers: { provider: 'tmdb', fetchedAt: new Date().toISOString(), mode: 'imported' },
      };
      if (!trailers.length) j.warnings = ['暂无可核验的预告片'];
      return this.applyMissing(j, signal);
    }
    const step = async (stage, work) => {
      signal.throwIfAborted();
      this.stage(j, stage);
      const start = performance.now();
      const value = await work();
      signal.throwIfAborted();
      j.timings[stage] = Math.round(performance.now() - start);
      return value;
    };
    if (!j.chosen) {
      const r = await step('RESOLVING', () => this.provider.search(j.input, films, signal, j.refresh));
      j.match = r.status;
      j.candidates = r.candidates;
      if (!r.candidates.length) {
        j.retryable = false;
        return this.stage(j, 'FAILED', r.message);
      }
      if (r.status === 'AMBIGUOUS' && !j.choice) {
        await this.thumbnails(r.candidates, signal);
        signal.throwIfAborted();
        return this.stage(j, 'NEEDS_SELECTION', r.message || '请选择影片版本。');
      }
      j.chosen = j.choice ? r.candidates.find((x) => x.tmdbId === j.choice) : r.candidates[0];
      check(j.chosen, '请选择检索结果中的影片。');
    }
    const { existing, conflict } = duplicate(j.chosen, films);
    check(!conflict, '已收藏电影的 ID 不一致，请先人工核对。', 409);
    if (j.target) check(existing?.id === j.target, '补全身份存在歧义，请核对片名与年份。', 409);
    if (existing) {
      j.protected = existing.fieldLocks;
      j.replaceable = sides.filter((k) => data.posters(existing)[k].url);
      j.existing = existing.id;
      j.match = 'ALREADY_EXISTS';
      j.base ??= hash(existing);
      if (!j.update) return this.stage(j, 'ALREADY_EXISTS', '已在收藏中。可查看原条目或只补全空缺。');
    }
    const pending = [...this.jobs.values()].find(
      (v) =>
        v !== j &&
        v.owner === j.owner &&
        v.chosen?.tmdbId === j.chosen.tmdbId &&
        ((v.status === 'IMPORTED' && !v.published) ||
          (v.batch === j.batch && (ready(v) || (workflow.includes(v.status) && v.claimed)))),
    );
    if (pending && !j.target && !j.update) {
      j.duplicateOf = pending.id;
      j.existing ||= pending.saved?.id;
      return this.stage(j, 'ALREADY_EXISTS', '同一影片已在本批次或待发布列表中。');
    }
    j.claimed = true;
    j.base ??= hash(existing);
    if (j.kind !== 'fill') check(hash(existing) === j.base, '收藏已更新，请重新检索。', 409);
    if (!j.info) {
      const info = await step('FETCHING_METADATA', () =>
        this.provider.details(j.chosen, signal, j.refresh, j.progressive),
      );
      const again = duplicate(info.film, films);
      check(!again.conflict && again.existing?.id === existing?.id, '新的外部标识与收藏冲突，请核对。', 409);
      if (existing) {
        check(
          !existing.tmdbId || existing.year === info.film.year,
          '原收藏年份和 TMDB 不一致，请核对版本。',
          409,
        );
        info.film.id = existing.id;
      }
      j.info = info;
    }
    const { film, stills, provenance, source } = j.info;
    const mediaFilm = existing
      ? {
          ...film,
          director: existing.director?.length ? existing.director : film.director,
          kind: existing.kind || film.kind,
        }
      : film;
    j.stills = stills.map((s) => ({ ...s, filmId: film.id }));
    j.provenance = structuredClone(provenance);
    j.warnings = [];
    if (!j.mediaComplete) {
      await step('FETCHING_MEDIA', async () => {
        const pair = data.posters(existing || {});
        if (sides.every((k) => pair[k].locked || pair[k].url)) {
          j.found = [];
          j.selection = {};
          return;
        }
        const task = { film: mediaFilm, pair, warnings: [], side: j.side, fast: j.progressive && !this.c.direct };
        try {
          if (!j.selection || j.incomplete) {
            await this.posters.run(task, signal, source, (msg) => {
              if (!signal.aborted) {
                j.message = msg;
                if (task.found?.length) {
                  j.found = task.found;
                  j.rev++;
                }
              }
            });
            j.found = task.found;
            j.selection = task.selection;
            j.incomplete = !!task.incomplete;
            if (j.incomplete) j.mediaFailure = true;
            j.warnings.push(...task.warnings);
          }
          j.records ||= {};
          const results = await Promise.allSettled(
            sides.map(async (k) => {
              if (!j.selection[k] || j.records[k]?.sourceId === j.selection[k]) return;
              const row = j.found.find((r) => r.sourceId === j.selection[k]);
              const record = await this.posters.resolve(mediaFilm, row, signal);
              signal.throwIfAborted();
              j.records[k] = record;
            }),
          );
          const failed = results.find((r) => r.status === 'rejected');
          if (failed) throw failed.reason;
        } catch (e) {
          signal.throwIfAborted();
          j.warnings.push('海报未完全取得。' + errorText(e));
          j.mediaFailure = true;
        }
      });
      j.mediaComplete = !j.mediaFailure;
    }
    await step('PREPARING_VISUALS', () => this.visual(j, existing, signal));
    await step('VALIDATING', async () => {
      const problem = data.validateCatalog({ films: [j.film] }, this.c.mediaOrigin);
      check(!problem, problem);
      if (j.kind !== 'fill')
        check(hash(this.collection(j.owner).get(j.existing)) === j.base, '收藏已更新，请重新检索。', 409);
      if (existing) this.previewUpdate(j, existing);
    });
    if (j.kind === 'fill') return this.applyMissing(j, signal);
    this.finish(j);
  }
  previewUpdate(j, existing) {
    j.changes = patch(existing, j.film);
    // Show retained human fields and the proposed new faces. Replacing an existing face still requires opt-in.
    const combined = this.merge(j, { replace: sides }, existing);
    j.preview = Object.fromEntries(
      Object.keys({ ...j.film, edition: null, editionRuntime: null, editionDate: null }).map((k) => [
        k,
        combined[k],
      ]),
    );
    for (const [key, value] of Object.entries(j.preview)) {
      if (key === 'visual' || empty(value) || hash(value) === hash(j.film[key])) continue;
      j.provenance[key] = { mode: 'retained', provider: '原收藏', fetchedAt: j.provenance.visual.fetchedAt };
    }
  }
  finish(j) {
    const display = j.preview || j.film;
    const missing = [];
    for (const [field, label] of Object.entries({
      runtime: '时长',
      director: '导演',
      genres: '类型',
      overview: '简介',
    }))
      if (empty(display[field])) missing.push(label);
    for (const side of sides)
      if (!display.visual.posters[side].url) missing.push(side === 'front' ? '正面' : '背面');
    j.missing = missing;
    this.stage(
      j,
      j.mediaFailure ? 'PARTIALLY_COMPLETED' : 'READY_TO_IMPORT',
      missing.length ? '待补全 · ' + missing.join('、') : '资料已就绪',
    );
  }
  async visual(j, old, signal) {
    const f = j.info.film,
      pair = data.posters(old || {});
    const records = j.records || {};
    if (Object.keys(records).length) {
      const picked = await this.posters.selected(
        {
          ...f,
          ...(old
            ? { director: old.director?.length ? old.director : f.director, kind: old.kind || f.kind }
            : {}),
          visual: { posters: pair },
        },
        records,
      );
      for (const [k, { assetId, sourceId, reviewed, credit, contentHash }] of Object.entries(picked)) {
        check(!pair[k].locked, '原海报已锁定');
        const row = records[k];
        pair[k] = {
          ...pair[k],
          assetId,
          sourceId,
          credit,
          reviewed,
          ...(row.previewOnly ? { previewOnly: true } : {}),
          contentHash,
          url: publicPath(f, { assetId }),
          mode: row.provider === 'manual' ? 'manual' : 'auto',
          locked: row.provider === 'manual',
        };
      }
    }
    const sha = pair.front.assetId;
    const palette = await colors(
      this.store,
      sha && fs.existsSync(path.join(this.store.media, sha, 'original')) ? sha : null,
    );
    signal?.throwIfAborted();
    const visual = { medium: 'vhs', wearIntensity: 0.12, ...palette, posters: pair };
    j.film = { ...f, cover: pair.front.url, visual };
    j.provenance.visual = {
      mode: 'derived',
      provider: 'cinema',
      sourceHash: pair.front.assetId || null,
      fetchedAt: new Date().toISOString(),
    };
  }
  async changeMedia(j, p, signal = new AbortController().signal) {
    const repair = j.status === 'FAILED' && j.posterConflict;
    const fresh = () =>
      this.jobs.get(j.id) === j &&
      j.rev === p.rev &&
      !this.running.has(j.id) &&
      (ready(j) || (repair && j.status === 'FAILED'));
    check(fresh(), '预览已经更新', 409);
    check(
      ['swap', 'choose', 'upload', 'refetch'].includes(p.op) && !(repair && p.op === 'swap'),
      '请重新选择一面海报',
    );
    const old = this.collection(j.owner).get(j.existing);
    const f = old
      ? {
          ...j.info.film,
          kind: old.kind || j.info.film.kind,
          director: old.director?.length ? old.director : j.info.film.director,
        }
      : j.info.film;
    check(hash(old) === j.base, '影片版本变化', 409);
    const side = p.side;
    check(sides.includes(side) && !data.posters(old || {})[side].locked, '该面已锁定');
    const draft = structuredClone(j);
    draft.records ||= {};
    draft.found ||= [];
    draft.selection ||= {};
    if (p.op === 'swap') {
      check(
        sides.every((k) => draft.records[k] && !data.posters(old || {})[k].locked),
        '两面需均可编辑',
      );
      for (const obj of [draft.records, draft.selection]) [obj.front, obj.back] = [obj.back, obj.front];
    } else if (p.op === 'upload') {
      check(
        p.allowed === true && typeof p.bytes === 'string' && p.bytes.length < 22500000,
        '请核对素材授权和大小。',
      );
      const rec = await this.posters.save(
        f,
        { provider: 'manual', credit: p.credit, license: p.license, url: '' },
        Buffer.from(p.bytes, 'base64'),
        p.mime,
      );
      const preview = fs.readFileSync(path.join(this.store.media, rec.sha, '280.webp')).toString('base64');
      draft.found.unshift({ ...rec, preview });
      draft.records[side] = rec;
      draft.selection[side] = rec.sourceId;
    } else {
      let row;
      if (p.op === 'refetch') {
        const pair = data.posters(j.film || old || {});
        if (repair) {
          for (const k of sides) {
            const record = j.records[k];
            if (record)
              pair[k] = {
                ...pair[k],
                assetId: record.sha,
                sourceId: record.sourceId,
                url: publicPath(f, { assetId: record.sha }),
              };
          }
        }
        const t = {
          film: f,
          pair,
          warnings: [],
          side,
          omit: repair ? new Set(draft.found.map((r) => r.file).filter(Boolean)) : null,
        };
        await this.posters.run(t, signal, repair && !j.repairSearched ? j.info.source : null, () => {});
        signal.throwIfAborted();
        // Keep the selected pair while paging through other artwork for a failed import.
        if (repair && t.found.length) {
          const selected = Object.values(draft.selection);
          const retained = draft.found.filter((r) => selected.includes(r.sourceId));
          const previous = draft.found.filter((r) => !selected.includes(r.sourceId));
          draft.found = [...retained, ...t.found, ...previous].slice(0, 22);
        } else {
          draft.found = [...new Map([...draft.found, ...t.found].map((r) => [r.sourceId, r])).values()];
        }
        if (repair || pair[side].url) {
          check(fresh() && hash(this.collection(j.owner).get(j.existing)) === j.base, '预览已更新', 409);
          j.found = draft.found;
          if (repair) j.repairSearched = true;
          this.stage(j, j.status, repair ? j.message : '已更新候选，保留当前海报。');
          return this.summary(j);
        }
        row = t.found[0];
      } else row = draft.found.find((r) => r.sourceId === p.sourceId);
      check(row, '缺少可用的不同构图，请手动上传。');
      draft.records[side] = row.provider === 'manual' ? row : await this.posters.resolve(f, row, signal);
      draft.selection[side] = row.sourceId;
    }
    await this.visual(draft, old, signal);
    const issue = data.validateCatalog({ films: [draft.film] }, this.c.mediaOrigin);
    check(!issue, issue);
    check(fresh() && hash(this.collection(j.owner).get(j.existing)) === j.base, '预览已更新', 409);
    if (old) this.previewUpdate(draft, old);
    Object.assign(j, draft);
    delete j.posterConflict;
    delete j.repairSearched;
    this.finish(j);
    return this.summary(j);
  }
  merge(j, edit, old) {
    const f = structuredClone(j.film);
    const now = new Date().toISOString();
    let result;
    if (old) {
      const selected = edit.fields ?? j.changes.filter((c) => c.selected).map((c) => c.key);
      check(
        Array.isArray(selected) && selected.every((k) => j.changes.some((c) => c.key === k)),
        '请选择可更新字段',
      );
      result = structuredClone(old);
      result.visual ||= { medium: 'vhs' };
      for (const { key, value } of j.changes) {
        if (!selected.includes(key)) continue;
        if (key.startsWith('visual.')) result.visual[key.slice(7)] = value;
        else if (key !== 'cover') result[key] = value;
      }
      const pair = data.posters(old);
      for (const side of sides) {
        if (!j.records?.[side] || pair[side].locked) continue;
        if (pair[side].url && !edit.replace?.includes(side)) continue;
        pair[side] = f.visual.posters[side];
        if (side === 'front') {
          result.cover = pair.front.url;
          delete result.collectionPoster;
          delete result.posterDerivatives;
        }
      }
      result.visual.posters = pair;
    } else result = { ...f, addedAt: now, hidden: false };
    const locks = { ...result.fieldLocks };
    for (const field of editable) {
      if (locks[field]) continue;
      const value = edit.values?.[field];
      const obj = field.endsWith('Color') ? result.visual : result;
      if (value != null && value !== obj[field]) {
        check(
          typeof value === 'string' && value.trim() && value.length <= (field === 'overview' ? 4000 : 160),
          '手动字段长度无效。',
        );
        if (field === 'editionRuntime')
          check(/^\d{1,4}$/.test(value) && +value >= 1 && +value <= 1200, '版本时长无效。');
        if (field === 'editionDate')
          check(/^\d{4}-\d\d-\d\d$/.test(value) && !isNaN(Date.parse(value)), '版本日期无效。');
        if (field.endsWith('Color')) check(/^#[0-9a-f]{6}$/i.test(value), '颜色格式不正确。');
        obj[field] = field === 'editionRuntime' ? Number(value) : value.trim();
        locks[field] = true;
        j.provenance[field] = { mode: 'manually-edited', fetchedAt: now };
      }
      if (edit.locks?.includes(field)) locks[field] = true;
    }
    result.fieldLocks = locks;
    for (const side of sides) {
      const params = edit[side],
        m = result.visual.posters[side];
      if (!params || !m.url || data.posters(old || {})[side].locked) continue;
      check(
        ['cover', 'contain'].includes(params.fit) &&
          [params.x, params.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
        '请检查裁切位置',
      );
      Object.assign(m, {
        fit: params.fit,
        focalPoint: { x: params.x, y: params.y },
        locked: !!params.locked,
      });
    }
    if (
      result.visual.spineColor &&
      result.visual.textColor &&
      (edit.values?.spineColor || edit.values?.textColor)
    )
      check(
        cinema.contrast(result.visual.spineColor, result.visual.textColor) >= 4.5,
        '侧脊文字对比不足，请调整颜色。',
      );
    return result;
  }
  confirm(p, owner) {
    const entries = p.entries;
    check(!this.publishing, '发布快照写入中，请稍后重试。', 409);
    check(
      Array.isArray(entries) &&
        entries.length &&
        entries.length <= 25 &&
        new Set(entries.map((e) => e.id)).size === entries.length,
      '请选择不同的就绪影片。',
    );
    const jobs = entries.map((e) => this.get(e.id, owner));
    const catalog = this.catalog(),
      pending = [...this.jobs.values()].filter((j) => j.status === 'IMPORTED' && !j.published);
    const selected = [];
    for (const [index, job] of jobs.entries()) {
      if (job.status === 'IMPORTED') continue;
      const edit = entries[index];
      check(ready(job) && job.rev === edit.rev, '预览已变化，请重新检查。', 409);
      const j = structuredClone(job);
      const prior = this.drafts(owner).find((d) => d.saved.id === j.existing);
      const old = prior?.saved || catalog.films.find((f) => f.id === j.existing);
      check(hash(old) === j.base, '已有影片已修改，请重新核对。', 409);
      j.provenance = structuredClone(j.info.provenance);
      j.provenance.visual = job.provenance.visual;
      const f = this.merge(j, edit, old);
      if (prior) {
        j.base = prior.base;
        j.supersedes = prior.id;
        j.stagedAt = prior.stagedAt || prior.created;
        j.position = prior.position;
        j.records = { ...prior.records, ...j.records };
      }
      j.stagedAt ??= Date.now();
      if (old)
        for (const key of Object.keys(j.provenance)) {
          if (job.provenance[key]?.mode === 'retained' && hash(f[key]) === hash(old[key]))
            j.provenance[key] = job.provenance[key];
        }
      const { existing, conflict } = duplicate(f, [
        ...catalog.films.filter((x) => x.id !== old?.id),
        ...pending.filter((x) => x !== prior).map((x) => x.saved),
        ...selected.map((x) => x.saved),
      ]);
      check(
        !existing && !conflict && !catalog.films.some((v) => v.id !== old?.id && v.id === f.id),
        '影片已收藏、已暂存或身份冲突。',
        409,
      );
      const problem = data.validateCatalog({ films: [f] }, this.c.mediaOrigin);
      check(!problem, problem);
      check(j.existing || f.cover, '请先准备可用的正面海报。');
      if (!this.c.fixture) f.importSource = 'tmdb';
      j.saved = f;
      j.missing = j.missing.filter((label) => label !== '简介' || !f.overview);
      selected.push(j);
    }
    const db = this.store.db;
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const j of selected) {
        if (j.supersedes) {
          const previous = structuredClone(this.jobs.get(j.supersedes));
          this.stage(previous, 'CANCELLED', '已有新版本');
        }
        this.stage(j, 'IMPORTED', '已暂存，待发布。');
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    for (const j of selected) {
      if (j.supersedes) this.jobs.set(j.supersedes, this.store.get('film-import', j.supersedes));
      this.jobs.set(j.id, j);
    }
    for (const j of selected) {
      if (j.progressive && j.saved.tmdbId && !j.saved.trailers?.length && !j.saved.fieldLocks?.trailers)
        this.schedule(owner, j.saved, 'extras');
      else if (this.prefs(owner).auto) this.schedule(owner, j.saved, 'fill');
    }
    this.pump();
    if (p.generate === true && selected.length) {
      let message;
      try {
        const model = this.c.model;
        check(model, '未配置模型，专题未启动。');
        check(
          model.key &&
            model.text &&
            model.base &&
            [model.input, model.output].every((x) => Number.isFinite(x) && x >= 0),
          '缺少模型凭证、名称或计价配置，专题未启动。',
        );
        check(p.confirmCost === true && p.budget > 0 && p.total > 0, '未确认预算，专题未启动。');
        const ids = this.queue.start(
          selected.map((j) => ({ ...j.saved, importStills: j.stills })),
          { action: '整篇生成', confirmCost: true, budget: p.budget, total: p.total },
        );
        selected.forEach((j, i) => {
          j.editorial = { job: ids[i], message: '专题已排队，需单独审核。' };
        });
      } catch (e) {
        message = errorText(e);
      }
      for (const j of selected) {
        if (message) j.editorial = { message };
        this.store.set('film-import', j.id, j);
      }
    }
    return jobs.map((j) => this.summary(this.get(j.id, owner)));
  }
  async publish(p, owner) {
    check(
      p.confirm === true &&
        Array.isArray(p.ids) &&
        p.ids.length > 0 &&
        p.ids.length <= 25 &&
        new Set(p.ids).size === p.ids.length,
      '需要明确确认发布。',
      403,
    );
    const jobs = p.ids.map((id) => this.get(id, owner));
    check(
      jobs.every((j) => j.status === 'IMPORTED'),
      '请先暂存',
    );
    if (p.revs)
      check(
        jobs.every((j) => j.rev === p.revs[j.id]),
        '暂存内容刚刚发生变化，请重新核对。',
        409,
      );
    if (jobs.every((j) => j.published)) return { sha: jobs[0].published };
    check(!this.publishing, '正在发布，请稍候', 409);
    check(
      (this.git && !this.c.preview) ||
        ((this.c.fixture || this.c.livePreview) && this.c.preview && this.c.localPublish),
      '发布未配置，已保留待发布条目。',
      403,
    );
    this.publishing = true;
    try {
      const expected = this.git ? await head(this.git) : null;
      const catalog = this.git
        ? JSON.parse(
            Buffer.from(
              (await this.git('/contents/data/perception-films.json?ref=' + expected)).content,
              'base64',
            ),
          )
        : this.catalog();
      const files = new Map(),
        active = jobs
          .filter((j) => !j.published)
          .sort(
            (a, b) =>
              (a.stagedAt || a.created) - (b.stagedAt || b.created) ||
              a.position - b.position ||
              a.created - b.created,
          );
      for (const j of active) {
        const f = j.saved,
          old = catalog.films.find((v) => v.id === f.id);
        if (hash(old) === hash(f)) continue;
        check(hash(old) === j.base, '远端影片已发生修改，保留草稿，请重新核对。', 409);
        const dup = duplicate(
          f,
          catalog.films.filter((v) => v !== old),
        );
        check(!dup.conflict && !dup.existing, '远端已存在相同影片。', 409);
        const records = [];
        for (const side of sides) {
          const m = data.posters(f)[side];
          if (!m.url) continue;
          check(
            !m.previewOnly || (this.c.livePreview && this.c.preview && !this.git),
            '仅限本机的图片不能公开发布。',
            403,
          );
          if (m.url === data.posters(old || {})[side].url) {
            records.push(await this.posters.existing(old, m));
            continue;
          }
          const r = j.records?.[side];
          check(
            r?.reviewed &&
              r.filmId === f.id &&
              r.sourceId === m.sourceId &&
              r.sha === m.assetId &&
              m.url === publicPath(f, m) &&
              r.credit === m.credit,
            '请核对影片及海报归属。',
          );
          if (r.provider !== 'manual') {
            const rule = this.c.licenses?.[new URL(r.url).hostname];
            check(
              ((this.c.livePreview && this.c.preview && !this.git) ||
                (!r.previewOnly && !rule?.previewOnly)) &&
                rule?.image &&
                rule.storage &&
                rule.poster &&
                rule.credit === r.credit &&
                rule.license === r.license,
              '图片授权已变更，请重新确认。',
              403,
            );
          }
          const blob = fs.readFileSync(path.join(this.store.media, m.assetId, 'poster.webp'));
          check(digest(blob) === m.contentHash, '海报内容不一致，已保留草稿。');
          files.set('static' + m.url, blob);
          records.push(r);
        }
        check(distinct(records).length === records.length, '两面海报构图相似。');
        if (old) catalog.films[catalog.films.indexOf(old)] = f;
        else catalog.films.push(f);
      }
      const problem = data.validateCatalog(catalog, this.c.mediaOrigin);
      check(!problem, problem);
      const content = Buffer.from(JSON.stringify(catalog, null, 2) + '\n');
      check(content.length <= 950000, '片单超过大小限制，请拆分后再发布。');
      files.set('data/perception-films.json', content);
      const sha = this.git
        ? await commitFiles(
            this.git,
            expected,
            files,
            '更新感知影视片单与已审核海报',
            (file) =>
              file === 'data/perception-films.json' ||
              /^static\/media\/media\/perception-films\/[a-z0-9-]+\/[a-f0-9]{64}\.webp$/.test(file),
            () => {},
          )
        : await this.c.localPublish(files);
      for (const j of active) {
        j.published = sha;
        this.stage(j, 'IMPORTED', this.git ? '已提交，等待站点构建。' : '已加入本地预览片架。');
      }
      return { sha };
    } finally {
      this.publishing = false;
    }
  }
  async thumbnails(candidates, signal) {
    if (this.c.licenses?.['image.tmdb.org']?.poster) {
      for (const v of candidates.slice(0, 5))
        if (imagePath(v.poster)) {
          signal?.throwIfAborted();
          const url = 'https://image.tmdb.org/t/p/w154' + v.poster;
          const row = await this.posters
            .sample(
              {
                id: 'tmdb-' + v.tmdbId,
                tmdbId: v.tmdbId,
                kind: 'movie',
                year: v.year,
                originalTitle: v.originalTitle,
                director: v.director,
              },
              { url, preview: url },
              signal,
            )
            .catch(() => null);
          if (row) v.preview = row.preview;
        }
    }
  }
  async perform(action, p, owner, signal) {
    if (action === 'importDesk') return this.desk(owner, p);
    if (action === 'importManage') return this.manage(owner, p);
    if (action === 'importEdit') return this.edit(owner, p);
    if (action === 'importCredentials') {
      check(this.credentials, '此服务不支持修改 TMDB 配置。', 403);
      return this.credentials.save(p, this.provider, signal);
    }
    if (action === 'importConnection') return this.provider.connection(signal);
    if (action === 'importThumbs') {
      const r = await this.provider.search(p.input, this.catalog().films, signal);
      await this.thumbnails(r.candidates, signal);
      return r.candidates.slice(0, 5).map(({ tmdbId, preview }) => ({ tmdbId, preview }));
    }
    if (action === 'importSearch') {
      let r;
      try {
        r = await this.provider.search(p.input, this.catalog().films, signal, !!p.refresh);
      } catch (error) {
        if (error.remote) throw Object.assign(Error(errorText(error)), { status: 502 });
        throw error;
      }
      if (r.status === 'AMBIGUOUS' && !p.instant) await this.thumbnails(r.candidates, signal);
      return r;
    }
    if (action === 'importStart') return this.start(p, owner);
    if (action === 'importConfirm') return this.confirm(p, owner);
    if (action === 'importPublish') return this.publish(p, owner);
    if (action === 'importStatus') {
      check(!p.ids || (Array.isArray(p.ids) && p.ids.length <= 50), '任务列表无效');
      const jobs = p.ids
        ? p.ids.map((id) => this.get(id, owner))
        : [...this.jobs.values()]
            .reverse()
            .filter((j) => j.owner === owner && !j.published && j.status !== 'CANCELLED');
      if (p.known && !p.overview) {
        check(p.ids && typeof p.known === 'object', '需要任务编号');
        return { jobs: jobs.filter((j) => j.rev !== p.known[j.id]).map((j) => this.summary(j)) };
      }
      return {
        jobs: p.overview
          ? jobs.map(({ id, status, batch, input, changed }) => ({ id, status, batch, input, changed }))
          : jobs.slice(0, 50).map((j) => this.summary(j)),
        fixture: !!this.c.fixture,
        tmdbConfigured: !this.c.fixture && !!(this.c.tmdb || this.c.tmdbKey),
        localPreview: !!this.c.preview && !!this.c.localPublish,
        model: !!this.c.model,
        publish: !!this.git || !!this.c.localPublish,
      };
    }
    const j = this.get(p.job, owner);
    if (action === 'importDiscard') {
      check(
        j.status === 'IMPORTED' && !j.published && j.rev === p.rev && !this.publishing,
        '暂存状态已更改',
        409,
      );
      this.stage(j, 'CANCELLED', '已撤回暂存，未删除媒体。');
      return this.summary(j);
    }
    if (action === 'importMedia') return this.changeMedia(j, p, signal);
    check(action === 'importControl' && j.status !== 'IMPORTED', '操作无效。');
    if (p.op === 'pause' && active(j)) {
      this.pause(j);
      return this.summary(j);
    }
    if (p.op === 'resume' && ['PAUSED', 'PAUSING'].includes(j.status)) {
      j.groupPaused = false;
      this.resume(j);
      this.pump();
      return this.summary(j);
    }
    if (p.op === 'cancel') {
      this.running.get(j.id)?.abort();
      this.stage(j, 'CANCELLED', '已取消');
    } else {
      check(!this.running.has(j.id), '任务仍在运行。');
      if (p.op === 'select') {
        check(
          j.status === 'NEEDS_SELECTION' && j.candidates.some((f) => f.tmdbId === p.choice),
          '请选择候选影片。',
        );
        j.chosen = j.candidates.find((f) => f.tmdbId === p.choice);
      } else if (p.op === 'update') {
        check(j.existing && j.status === 'ALREADY_EXISTS' && !j.duplicateOf, '没有对应收藏');
        j.update = true;
        j.refresh = true;
      } else {
        check(
          p.op === 'retry' &&
            ((j.status === 'FAILED' && j.retryable !== false) ||
              j.status === 'NEEDS_ATTENTION' ||
              (j.mediaFailure && ready(j))),
          '请修正输入后重新搜索。',
        );
        j.mediaFailure = false;
      }
      this.stage(j, 'QUEUED');
      this.pump();
    }
    return this.summary(j);
  }
}
module.exports = { Imports, patch, colors };
