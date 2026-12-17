'use strict';
const { setTimeout: pause } = require('node:timers/promises');
const { check, uid, fresh, types, fields, validBlock, verify, issues, equal } = require('./schema.cjs');
const { search, unique } = require('./network.cjs');
const { discover, processResearch } = require('./research.cjs');
const { generate, estimate } = require('./model.cjs');
const cinema = require('./cinema.cjs');
const stages = [
  '影片上下文',
  '资料检索',
  '核验资料',
  '色彩分析与专题策划',
  '正文生成',
  '图像匹配',
  '杂志编排',
  '校验',
  '候选审核',
  '人工发布',
];
const actions = [
  '整篇生成',
  '生成视觉主题','生成首屏','全篇排版','全篇匹配图片',
  '重写模块',
  '重写段落',
  '重写标题',
  '匹配图片',
  '重写图注',
  '精简',
  '扩写',
  '润色',
  '翻译',
  '深化主题',
  '补充资料',
  '调整排版',
  '核查事实与引用',
  '减少剧透',
  '自定义',
];
const limits = {
  search: [0, 30, 6],
  sources: [1, 20, 5],
  images: [0, 20, 4],
  tokens: [100, 32000, 3000],
  retries: [0, 3, 1],
  parallel: [1, 6, 2],
  paragraph: [1, 500, 1],
};
function options(input = {}) {
  const o = {};
  for (const [k, [lo, hi, defaultValue]] of Object.entries(limits)) {
    o[k] = Number(input[k] ?? defaultValue);
    check(Number.isInteger(o[k]) && o[k] >= lo && o[k] <= hi, '参数范围无效 · ' + k);
  }
  for (const k of ['budget', 'total']) {
    o[k] = Number(input[k] || 0);
    check(Number.isFinite(o[k]) && o[k] >= 0, '预算无效');
  }
  for (const [k, v] of Object.entries({
    length: ['自动', '简短', '标准', '深度'],
    quality: ['均衡', '快速', '精细'],
    action: actions,
    field: ['全部', 'heading', 'body', 'mediaIds', 'caption', 'layout', 'sourceIds'],
  })) {
    o[k] = input[k] || v[0];
    check(v.includes(o[k]), '选项无效');
  }
  for (const k of ['theme', 'instruction', 'blockId']) o[k] = String(input[k] || '').slice(0, 500);
  o.personal = input.personal === true;
  o.vision = input.vision === true;
  return o;
}
function scope(o) {
  return (
    {
      全篇排版:['layout'], 全篇匹配图片:['mediaIds'], 生成视觉主题:[], 生成首屏:[],
      重写标题: ['heading'],
      重写图注: ['caption'],
      匹配图片: ['mediaIds'],
      调整排版: ['layout'],
      补充资料: ['sourceIds'],
      重写段落: ['body'],
      核查事实与引用: [],
    }[o.action] ||
    (o.field === '全部' ? ['heading', 'body', 'caption', 'mediaIds', 'sourceIds', 'layout', 'spoiler'] : [o.field])
  );
}
const direction = o=>['生成视觉主题','生成首屏'].includes(o.action);
const multiple = o=>['整篇生成','全篇排版','全篇匹配图片'].includes(o.action)||direction(o);
const whole = (o) => o.action === '整篇生成';
function propose(base, generated, allowed, options) {
  const candidate = structuredClone(base);
  const changes = [];
  const used = new Set();
  for (const raw of generated) {
    check(raw && typeof raw === 'object' && !Array.isArray(raw), '生成模块无效');
    check(
      Object.keys(raw).every((k) =>
        [
          'id',
          'type',
          'section',
          'heading',
          'body',
          'caption',
          'mediaIds',
          'sourceIds',
          'layout',
          'spoiler',
        ].includes(k),
      ),
      '候选含未授权字段',
    );
    let b = candidate.blocks.find((b) => b.id === raw.id);
    if (!multiple(options) && options.blockId !== raw.id) continue;
    if (whole(options) && !b) b = candidate.blocks.find((b) => b.type === raw.type && !used.has(b.id));
    if (!b) {
      check(whole(options) && Object.hasOwn(types, raw.type) && raw.type !== 'notes', '未知模块');
      b = fresh(raw.type);
      if (b.type === 'hero') candidate.blocks.unshift(b);
      else
        candidate.blocks.splice(
          candidate.blocks.findIndex((v) => v.type === 'references') < 0
            ? candidate.blocks.length
            : candidate.blocks.findIndex((v) => v.type === 'references'),
          0,
          b,
        );
    }
    used.add(b.id);
    if (b.locks.all || b.type === 'notes') continue;
    const before = structuredClone(b);
    for (const k of scope(options)) {
      if (raw[k] === undefined || b.locks[k]) continue;
      let value = raw[k];
      if (k === 'body' && options.action === '重写段落') {
        const p = b.body.split(/\n\n/);
        check(options.paragraph <= p.length, '找不到指定段落');
        p[options.paragraph - 1] = value;
        value = p.join('\n\n');
      }
      if (equal(value, b[k])) continue;
      if (typeof value === 'string') check(!/<\/?[a-z]|https?:|\]\(/i.test(value), '模型不能添加 HTML 或链接');
      b[k] = value;
      b.origins[k] = 'ai';
      b.locks[k] = false;
      changes.push({ id: b.id, field: k, before: before[k], after: value });
    }
    check(validBlock(b), '模型返回的模块或布局无效');
    if (!equal(before, b)) {
      if (!b.locks.mode)
        b.mode =
          options.action === '翻译'
            ? '翻译'
            : b.body && b.origins.body === 'human'
              ? 'AI 辅助编辑'
              : 'AI 综合分析';
      if (!b.locks.author && !b.author) b.author = 'AI';
      if (b.origins.sourceIds === 'ai')
        check(
          b.sourceIds.every((id) => allowed.sources.includes(id)),
          '引用未核验来源',
        );
      if (b.origins.mediaIds === 'ai')
        check(
          b.mediaIds.every((id) => allowed.media.includes(id)),
          '图片未获授权',
        );
    }
  }
  return { doc: verify(candidate, base.filmId), changes };
}
const cost = (job) => job.calls.reduce((total, c) => total + (c.cost || 0), 0);
function fixture(phase, payload) {
  const title = payload.film.title;
  if (phase === 'plan')
    return { theme: payload.theme || '空间与节奏', preset: 'monument', chapters: ['景别与距离'] };
  if (phase === 'audit') return { warnings: ['模拟模式未作外部事实核验'] };
  if (phase === 'visual')
    return {
      matches: payload.media.length ? [{ id: payload.blocks[0]?.id, mediaIds: [payload.media[0].id] }] : [],
    };
  const blocks = payload.blocks.map((b) => ({
    id: b.id,
    type: b.type,
    heading: '模拟候选 · ' + (b.heading || title),
    body: '本地模拟稿，待撰写《' + title + '》的' + (payload.theme || '镜头') + '分析。',
    caption: '模拟图注',
    sourceIds: payload.sources.map((s) => s.id),
    layout: { preset: 'split' },
  }));
  return { blocks };
}
class Queue {
  constructor(store, config = {}) {
    this.store = store;
    this.config = config;
    this.running = new Map();
    this.parallel = 2;
    this.posters = new (require('./posters.cjs').Posters)(this);
    this.jobs = new Map(store.all('job').map((j) => [j.id, j]));
    for (const job of this.jobs.values()) {
      if (['运行', '等待'].includes(job.status)) {
        if (job.reserved) job.unknown = true;
        job.reserved = 0;
        job.status = '暂停';
        job.error = '服务重启，检查用量后继续';
        this.persist(job);
      }
    }
  }
  persist(job) {
    this.store.set('job', job.id, job);
  }
  start(films, input) {
    const o = options(input),
      batch = uid();
    check(
      films.length && films.length <= 25 && new Set(films.map((f) => f.id)).size === films.length,
      '请选择 1 至 25 部不同影片',
    );
    check(films.length === 1 || whole(o), '批量模式仅支持整篇生成');
    if (this.config.model) check(o.budget > 0 && o.total > 0 && input.confirmCost === true, '请确认单片和总预算');
    const tasks = films.map((f) => {
      const base = this.store.draft(f.id);
      check(multiple(o) || base.doc.blocks.some((b) => b.id === o.blockId), '目标模块不存在');
      return {
        id: uid(),
        batch,
        filmId: f.id,
        rev: base.rev,
        options: o,
        film: {
          id: f.id,
          title: f.title,
          originalTitle: f.originalTitle,
          director: f.director,
          year: f.year,
          tmdbId: f.tmdbId,
          ...(f.importStills ? {genres:f.genres, credits:f.credits, links:f.links, posters:f.visual?.posters} : {}),
          runtime: f.runtime,
          kind: f.kind,
        },
        stage: 0,
        status: '等待',
        mock: !this.config.model,
        created: Date.now(),
        calls: [],
        log: [],
        warnings: [],
        out: { base: base.doc, importStills: f.importStills?.map(({ width, height, ...source }) => source) },
      };
    });
    this.parallel = Math.min(o.parallel, this.config.model?.concurrency || 6);
    for (const j of tasks) {
      this.jobs.set(j.id, j);
      this.persist(j);
    }
    this.pump();
    return tasks.map((j) => j.id);
  }
  reserve(j, amount) {
    const batch = [...this.jobs.values()].filter((t) => t.batch === j.batch);
    check(!batch.some((t) => t.unknown), '存在未知费用，需核对后再发起付费调用', 402);
    check(
      cost(j) + amount <= j.options.budget &&
        batch.reduce((s, v) => s + cost(v) + (v.reserved || 0), 0) + amount <= j.options.total,
      '剩余预算不足，已保留阶段结果',
      402,
    );
    j.reserved = amount;
    this.persist(j);
  }
  pump() {
    for (const j of this.jobs.values()) {
      if (this.running.size >= this.parallel) return;
      if (j.status !== '等待' || this.running.has(j.id)) continue;
      this.running.set(j.id, new AbortController());
      this.run(j).finally(() => {
        this.running.delete(j.id);
        this.pump();
      });
    }
  }
  async run(j) {
    const { signal } = this.running.get(j.id);
    j.status = '运行';
    j.error = '';
    try {
      if (j.type==='posters') {
        await this.posters.run(j,signal);
        signal.throwIfAborted();
        j.status=j.warnings.length?'部分完成':'成功';
        return;
      }
      while (j.stage < 9) {
        signal.throwIfAborted();
        this.persist(j);
        const output = await this.step(j, signal);
        signal.throwIfAborted();
        Object.assign(j.out, output);
        j.log.push({ name: stages[j.stage], ended: Date.now() });
        j.stage++;
      }
      j.status = j.warnings.length ? '部分完成' : '成功';
    } catch (err) {
      if(j.type==='posters'&&j.status==='暂停')return;
      j.status = signal.aborted ? '已取消' : err.status === 402 ? '暂停' : '失败';
      j.error = signal.aborted
        ? '已停止后续调用'
        : err.status
          ? err.message.slice(0, 180)
          : '外部服务或解析失败，请核对配置';
    } finally {
      this.persist(j);
    }
  }
  async step(j, signal) {
    const { options: o, film, stage, out: r } = j;
    const { base } = r,
      c = this.config;
    const local = j.mock;
    const ask = async (phase, extra = {}, images = []) => {
      const payload = {
        film,
        theme: r.plan?.theme || o.theme,
        quality: o.quality,
        action: o.action,
        field: o.field,
        instruction: o.instruction,
        ...extra,
      };
      if (local) {
        await pause(60, null, { signal });
        return fixture(phase, payload);
      }
      return generate(c.model, phase, payload, j, this, images, c.fetcher);
    };
    const chosen = base.blocks
      .filter((b) => b.type !== 'notes' && (multiple(o) || b.id === o.blockId))
      .map(({ id, type, heading, body, layout, spoiler, locks }) => ({
        id,
        type,
        heading,
        layout,
        spoiler,
        locks,
        body: locks.body ? '' : o.action === '重写段落' ? body.split(/\n\n/)[o.paragraph - 1] : body,
      }));
    switch (stage) {
      case 0:
        return { context: film, privateHints: o.personal ? this.store.relevant(film, o.theme) : [] };
      case 1: {
        const found = local || (multiple(o)&&!whole(o)) ? [] : await (c.searchProvider || search)(film, o, c, signal);
        const shots = local || (multiple(o)&&!whole(o))
          ? []
          : r.importStills ? [] : await discover(film, c, o.images, signal).catch(() => {
              j.warnings.push('未能获取候选剧照');
              return [];
            });
        return {
          found: [...unique([...base.sources, ...found]).filter((s) => !base.sources.includes(s)), ...shots],
        };
      }
      case 2:
        const research = await processResearch(j, c, this.store, signal);
        // Keep imported stills as unverified references. An image licence is not a research licence.
        const known = new Set([...base.sources, ...research.automatic].map(s => s.url));
        for (const shot of (r.importStills || []).slice(0, o.images)) {
          if (!known.has(shot.url)) research.automatic.push(shot);
        }
        return research;
      case 3: {
        const stats=await cinema.analyse(r.media,this.store.media);
        const images=[];
        if((whole(o)||direction(o))&&!local&&o.vision&&c.model.vision&&o.quality==='精细') {
          for(const m of r.media.filter(m=>!m.spoiler).slice(0,3)){
            const file=require('node:path').join(this.store.media,m.hash,'280.webp');
            if(require('node:fs').existsSync(file)) images.push({type:'image_url',image_url:{url:'data:image/webp;base64,'+require('node:fs').readFileSync(file).toString('base64')}});
          }
        }
        const plan=whole(o)||direction(o)?await ask('plan',{sources:r.sources,length:r.length,media:r.media.map(m=>m.tags),stats},images):{theme:o.theme};
        check(!plan.preset||cinema.presets.includes(plan.preset),'首屏模板不受支持');
        return {stats,plan,art:cinema.direct(stats,plan)};
      }
      case 4: {
        if (o.action === '翻译')
          check(
            r.sources.some((s) => s.translation && s.excerpt),
            '请先添加获准翻译的节选',
          );
        const writing = direction(o)||['全篇匹配图片','匹配图片', '核查事实与引用'].includes(o.action)
          ? { blocks: chosen.map(({ id, type,heading,body }) => ({ id, type,heading,body })) }
          : await ask('write', {
              plan: r.plan, art:r.art,
              length: r.length,
              sources: r.sources,
              privateThemes: r.privateHints,
              blocks: chosen,
            });
        check(writing.blocks.length <= 180, '候选数量太多');
        const blocks = writing.blocks.map((v) => {
          check(v && typeof v === 'object' && !Array.isArray(v), '无效的模型模块');
          const block = { ...v, id: v.id || uid() };
          if (block.type === 'hero' && r.plan.preset && !block.layout) block.layout = { preset: r.plan.preset };
          return block;
        });
        return { writing: blocks };
      }
      case 5: {
        if (!r.media.length || (!whole(o) && !scope(o).includes('mediaIds'))) return { matches: [] };
        const media = r.media.map(({ id, tags, alt, spoiler }) => ({ id, tags, alt, spoiler }));
        const images = [];
        if (!local && o.vision && c.model.vision && o.quality === '精细') {
          for (const m of r.media.filter((m) => !m.tags).slice(0, 2)) {
            const file = require('node:path').join(this.store.media, m.hash, '280.webp');
            images.push(
              { type: 'text', text: m.id },
              {
                type: 'image_url',
                image_url: {
                  url: 'data:image/webp;base64,' + require('node:fs').readFileSync(file).toString('base64'),
                },
              },
            );
          }
        }
        return await ask('visual', { media, blocks: r.writing,art:r.art,stats:r.stats }, images);
      }
      case 6: {
        const blocks = r.writing.map((v) => {
          const matched = r.matches.find((m) => m.id === v.id);
          if (!matched) return v;
          const { mediaIds, caption, spoiler, layout } = matched;
          return {
            ...v,
            mediaIds,
            caption: caption ?? v.caption,
            spoiler: spoiler || v.spoiler,
            layout: layout || v.layout,
          };
        });
        const allowed = { sources: r.sources.map((s) => s.id), media: r.media.map((m) => m.id) };
        const enriched = {
          ...base,
          sources: [...base.sources, ...r.automatic],
          media: [...base.media, ...r.freshMedia],
        };
        const proposal = propose(enriched, blocks, allowed, o);
        if (whole(o)||direction(o)){
          cinema.apply(proposal.doc,r.art,o.action==='生成首屏'?'hero':o.action==='生成视觉主题'?'colors':'all');
          proposal.changes.push({id:film.id,field:'theme',before:base.theme,after:proposal.doc.theme});
        }
        const leak = r.privateHints.some(
          (s) =>
            s.length >= 8 &&
            proposal.changes.some((change) => typeof change.after === 'string' && change.after.includes(s)),
        );
        check(!leak, '生成结果包含私人原文，已拦截');
        return { proposal };
      }
      case 7: {
        const warnings = issues(
          r.proposal.doc,
          film,
          (m) => require('node:fs').existsSync(require('node:path').join(this.store.media, m.hash, 'info.json')),
          this.store.notes(),
        ).map((x) => x.message);
        if (!direction(o) && (o.quality !== '快速' || o.action === '核查事实与引用')) {
          const audit = await ask('audit', { sources: r.sources, blocks: r.writing });
          warnings.push(...audit.warnings.map((v) => String(v).slice(0, 240)));
        }
        j.warnings = [...new Set([...j.warnings, ...warnings])];
        return { validation: warnings };
      }
      case 8:
        return { review: true };
    }
  }
  control(id, action, params = {}) {
    const j = this.jobs.get(id);
    check(j, '找不到任务');
    const draft = this.store.draft(j.filmId);
    if (action === 'cancel') {
      check(['等待', '运行', '暂停'].includes(j.status), '任务已结束');
      j.status = '已取消';
      this.running.get(id)?.abort();
    } else if (action === 'resume') {
      check(['暂停', '失败', '已取消'].includes(j.status) && !this.running.has(id), '无法继续该任务');
      check(j.mock === !this.config.model, '模型模式已变化，请重新生成');
      if (params.budget || params.total) {
        const o = options({ ...j.options, budget: params.budget, total: params.total });
        check(o.budget && o.total && params.confirmCost, '请确认预算');
        j.options = o;
      }
      if (j.unknown) {
        check(Number.isFinite(params.reconciled) && params.reconciled >= 0, '需核实未结算费用');
        j.calls.push({ phase: '人工核对', cost: params.reconciled });
        j.unknown = false;
      }
      j.status = '等待';
    } else {
      check(j.stage === 9 && !j.decision && ['accept', 'reject'].includes(action), '当前没有可审核候选');
      if (action === 'accept') {
        check(draft.rev === j.rev, '生成后草稿已更改，禁止覆盖新版本', 409);
        check(!j.mock || this.store.fixtures, '正式环境不能采纳模拟内容');
        const next = j.out.proposal.doc;
        for(const key of cinema.keys) check(!draft.doc.themeLocks?.[key]||next.theme?.[key]===draft.doc.theme?.[key],'锁定主题冲突',409);
        for (const b of draft.doc.blocks) {
          const n = next.blocks.find((v) => v.id === b.id);
          check(n && fields.every((k) => !(b.locks.all || b.locks[k]) || equal(b[k], n[k])), '锁定字段冲突', 409);
        }
        j.accepted = this.store.save(j.filmId, j.rev, next, j.mock ? '采纳模拟候选' : '采纳 AI 候选', false).rev;
      }
      j.decision = action;
    }
    this.persist(j);
    this.pump();
    return this.summary(j);
  }
  summary(j) {
    const { id, filmId, status, log, stage, mock, created, calls, error, warnings, decision, unknown } = j;
    return {
      id,
      filmId,
      status,
      log,
      stage,
      mock,
      created,
      calls,
      error,
      warnings,
      decision,
      unknown,
      cost: !calls.length || unknown ? null : cost(j),
      changes: j.out.proposal?.changes || [],
      found: j.out.found || [],
      options: j.options,
    };
  }
}
module.exports = { Queue, actions, limits, options, estimate, stages, fixture, propose };
