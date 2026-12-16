(function (global) {
  'use strict';

  var kinds = ['movie', 'series', 'animation', 'documentary', 'short'];
  var hex = /^#[\da-f]{6}$/i;

  // Used by the film editor and the offline baker. Leave legacy rows untouched.
  var controls = ['intensity', 'grain', 'edgeWear', 'cornerWear', 'inkFade', 'creases', 'scratches'];
  var presets = {
    pristine: [0, 0, 0, 0, 0, 0, 0],
    light: [.22, .14, .22, .18, .06, .08, .04],
    natural: [.3, .16, .28, .23, .09, .13, .07],
    archive: [.48, .21, .36, .32, .16, .18, .12],
    heavy: [.78, .3, .5, .54, .23, .26, .19]
  };
  function paperError(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return '纸张设置格式不正确。';
    if (value.algorithmVersion !== undefined && value.algorithmVersion !== 1) return '不支持此纸张算法版本。';
    if (value.preset !== undefined && (typeof value.preset !== 'string' || !Object.hasOwn(presets, value.preset))) return '未知的纸张预设。';
    if (value.seed !== undefined && (typeof value.seed !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(value.seed))) return '请重新生成纸张种子。';
    for (var key of ['enabled', 'protectCenter']) {
      if (value[key] !== undefined && typeof value[key] !== 'boolean') return '纸张开关值无效。';
    }
    for (var field of controls) {
      var n = value[field];
      if (n !== undefined && (!Number.isFinite(n) || n < 0 || n > 1)) return '各项纸张强度须在 0 到 1 之间。';
    }
    return '';
  }

  async function paperConfig(id, options = {}) {
    var error = paperError(options);
    if (error) throw new Error(error);
    var digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id + ':paper-wear-v1'));
    var seed = Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join('');
    var preset = options.preset || 'light';
    var config = { enabled: options.enabled ?? true, algorithmVersion: 1, seed: options.seed || seed, preset,
      protectCenter: options.protectCenter ?? true };
    controls.forEach((key, i) => { config[key] = options[key] ?? presets[preset][i]; });
    if (!options.preset && options.intensity === undefined) config.intensity = (12 + Math.round(18 * parseInt(seed.slice(0, 6), 16) / 0xffffff)) / 100;
    return config;
  }

  function text(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  function slug(value, existing) {
    var base = text(value).normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!base) {
      var hash = 2166136261;
      for (var i = 0; i < text(value).length; i += 1) hash = Math.imul(hash ^ text(value).charCodeAt(i), 16777619);
      base = 'film-' + (hash >>> 0).toString(36);
    }
    var candidate = base;
    var suffix = 2;
    while (existing && existing.has(candidate)) candidate = base + '-' + suffix++;
    return candidate;
  }

  const faces = ['front','back'];
  function posters(film) {
    const pair = film.visual?.posters || {};
    return Object.fromEntries(faces.map(side => {
      const legacy = side === 'front' ? film.cover || film.asset : film.backCover || film.backPoster || film.visual?.backCover;
      const saved = pair[side] || {};
      const url = text(saved.url ?? (typeof legacy === 'object' ? legacy?.url : legacy));
      const manual = saved.mode === 'manual' || (!saved.mode && !!(url||saved.assetId));
      return [side, {assetId:null,sourceId:null,mode:manual?'manual':'auto',locked:manual,fit:'contain',
        focalPoint:{x:.5,y:.5},...saved,url}];
    }));
  }
  // Compare 24 x 36 luma samples in the admin uploader and the private service.
  function compareArtwork(A,B,firstHash,secondHash) {
    let best=0;
    for(const mirror of [false,true])for(const zoom of [1,.9,.8,1.11,1.25]){
      for(const inset of [0,5]){
        let n=0,x=0,y=0,xx=0,yy=0,xy=0;
        for(let j=inset;j<36-inset*1.6;j++)for(let i=inset*.6|0;i<24-inset*.6;i++){
          const u=Math.round((i-11.5)*zoom*(mirror?-1:1)+11.5),v=Math.round((j-17.5)*zoom+17.5);
          if(u<0||u>=24||v<0||v>=36)continue;
          const l=A[j*24+i],r=B[v*24+u];
          x+=l;y+=r;xx+=l*l;yy+=r*r;xy+=l*r;n++;
        }
        const denom=Math.sqrt((n*xx-x*x)*(n*yy-y*y));
        if(denom>n*16)best=Math.max(best,(n*xy-x*y)/denom);
      }
    }
    const distance=[...firstHash].filter((x,i)=>x!==secondHash[i]).length;
    return distance<=5&&best>.55?1:best;
  }
  function localPoster(m,id) {
    return m.mode==='manual' && m.reviewed===true && typeof m.credit==='string' && !!m.credit.trim()
      && /^[a-f0-9]{64}$/.test(m.assetId) && m.sourceId==='upload-'+m.assetId
      && typeof m.url==='string' && m.url.endsWith('/perception-films/'+id+'/'+m.assetId+'.webp');
  }
  function posterError(pair, mediaOrigin) {
    if (!pair || typeof pair !== 'object' || Array.isArray(pair)||Object.keys(pair).some(k=>!faces.includes(k))) return '双面配置无效';
    for (const side of faces) {
      const m=pair[side];
      if(m===undefined) continue;
      if(!m || !['auto','manual'].includes(m.mode)||typeof m.locked!=='boolean'||!['contain','cover'].includes(m.fit)||
        ![m.focalPoint?.x,m.focalPoint?.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1)||
        (m.url && (typeof m.url!=='string'||!mediaUrl(m.url,mediaOrigin)))||
        (m.assetId!=null&&(typeof m.assetId!=='string'||!/^[a-f0-9]{64}$/.test(m.assetId)))||
        (m.sourceId!=null&&(typeof m.sourceId!=='string'||!/^[a-z0-9-]{1,96}$/.test(m.sourceId)))||
        (m.assetId&&(!m.sourceId||m.reviewed!==true||!m.url||!m.url.endsWith('/'+m.assetId+'.webp')))||
        (m.credit!==undefined&&(typeof m.credit!=='string'||m.credit.length>320)))return '请核验海报来源、授权、尺寸与焦点';
    }
    if(pair.front&&pair.back&&['url','sourceId','assetId'].some(k=>pair.front[k]&&pair.front[k]===pair.back[k]))return '请使用两张不同构图的海报';
    return '';
  }

  function normalizeFilm(film) {
    var value = Object.assign({}, film || {});
    value.id = text(value.id);
    value.title = text(value.title);
    value.originalTitle = text(value.originalTitle);
    value.director = Array.isArray(value.director) ? value.director.map(text).filter(Boolean) : text(value.director).split(/\n|、|\s\/\s/).map(text).filter(Boolean);
    value.year = Number(value.year) || 0;
    value.kind = kinds.includes(value.kind) ? value.kind : 'movie';
    value.runtime = Number(value.runtime) || 0;
    value.genres = Array.isArray(value.genres) ? value.genres.map(text).filter(Boolean) : text(value.genres).split(/[、,，\n]/).map(text).filter(Boolean);
    value.note = text(value.note);
    value.detail = typeof value.detail === 'string' ? value.detail.trim() : '';
    value.cover = text(value.visual?.posters?.front?.url||value.cover||value.asset?.url||(typeof value.asset==='string'&&value.asset.includes('/media/')?value.asset:''));
    if (value.cover || value.backCover || value.backPoster || value.visual?.backCover || value.visual?.posters)
      value.visual = {...value.visual,posters:posters(value)};
    value.backdrops = Array.isArray(value.backdrops) ? value.backdrops.map(text).filter(Boolean) : [];
    value.relatedArticles = Array.isArray(value.relatedArticles) ? value.relatedArticles.map(text).filter(Boolean) : [];
    value.links = Array.isArray(value.links) ? value.links.filter(function (link) { return link && typeof link === 'object'; }).map(function (link) {
      return { label: text(link.label), url: text(link.url) };
    }) : [];
    value.hidden = Boolean(value.hidden);
    value.favorite = Boolean(value.favorite);
    value.watchedAt = text(value.watchedAt) || null;
    value.visual = Object.assign({ medium: 'vhs', wearIntensity: 0.12 }, value.visual || {});
    value.visual.medium = 'vhs';
    value.visual.wearIntensity = value.visual.wearIntensity === undefined
      ? .12
      : Math.max(0, Math.min(0.4, Number(value.visual.wearIntensity) || 0));
    if (!hex.test(value.visual.spineColor || '')) delete value.visual.spineColor;
    if (!hex.test(value.visual.textColor || '')) delete value.visual.textColor;
    return value;
  }

  function mediaUrl(value, mediaOrigin) {
    if (!value) return true;
    try {
      var origin = new URL(mediaOrigin || 'https://blog-go3.pages.dev').origin;
      var url = new URL(value, origin);
      return url.protocol === 'https:' && url.origin === origin && url.pathname.startsWith('/media/') && !url.username && !url.password;
    } catch (_) {
      return false;
    }
  }

  function internalPath(value) {
    if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || /[\\\x00-\x1f]/.test(value)) return false;
    try { return new URL(value, 'https://blog.invalid').origin === 'https://blog.invalid'; }
    catch (_) { return false; }
  }

  function normalizeCatalog(data) {
    var films = Array.isArray(data && data.films) ? data.films.map(normalizeFilm) : [];
    var sourceIndex = Number.isInteger(Number(data && data.startIndex)) ? Number(data.startIndex) : 0;
    var selectedId = films[sourceIndex] && films[sourceIndex].id;
    var visibleIndex = films.findIndex(function (film) { return film.id === selectedId && !film.hidden; });
    if (visibleIndex < 0) visibleIndex = films.findIndex(function (film) { return !film.hidden; });
    return { startIndex: Math.max(0, visibleIndex), films: films };
  }

  function validateCatalog(data, mediaOrigin) {
    if (!data || !Array.isArray(data.films)) return '影视数据格式不正确。';
    var ids = new Set();
    for (var index = 0; index < data.films.length; index += 1) {
      var film = normalizeFilm(data.films[index]);
      var source = data.films[index] || {};
      var prefix = (film.title || '未命名影片') + ' · ';
      if (!film.id || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(film.id)) return prefix + '请使用 1–80 位小写字母、数字和连字符作为 ID。';
      if (ids.has(film.id)) return prefix + 'ID 重复，请先修改其中一条。';
      ids.add(film.id);
      if (!film.title || film.title.length > 160) return prefix + '片名不能为空且最多 160 个字符。';
      if (!Number.isInteger(film.year) || film.year < 1800 || film.year > 2200) return prefix + '年份需在 1800–2200 之间。';
      if (source.kind && !kinds.includes(source.kind)) return prefix + '影片类型无效。';
      if (film.tmdbId && !/^\d{1,16}$/.test(String(film.tmdbId))) return prefix + 'TMDB ID 只能填写数字。';
      if (source.imdbId && !/^tt\d{7,10}$/.test(source.imdbId)) return prefix + 'IMDb ID 无效。';
      if (source.editionRuntime != null && (!Number.isInteger(source.editionRuntime) || source.editionRuntime < 1 || source.editionRuntime > 1200)) return prefix + '版本时长需在 1–1200 分钟之间。';
      if (source.editionDate && (!/^\d{4}-\d\d-\d\d$/.test(source.editionDate) || isNaN(Date.parse(source.editionDate)) || new Date(source.editionDate).toISOString().slice(0,10)!==source.editionDate)) return prefix + '版本日期无效。';
      if (source.overview && (typeof source.overview!=='string' || source.overview.length>4000)) return prefix + '简介最多 4000 字。';
      if (source.fieldLocks && (typeof source.fieldLocks!=='object' || Array.isArray(source.fieldLocks) || Object.values(source.fieldLocks).some(v=>typeof v!=='boolean'))) return prefix + '字段锁定格式无效。';
      if (film.runtime && (!Number.isInteger(film.runtime) || film.runtime < 1 || film.runtime > 1200)) return prefix + '时长需在 1–1200 分钟之间。';
      if (!mediaUrl(film.cover, mediaOrigin) || film.backdrops.some(function (url) { return !mediaUrl(url, mediaOrigin); })) return prefix + '封面和剧照必须使用博客媒体库地址。';
      if (source.visual?.posters) {
        const problem=posterError(source.visual.posters,mediaOrigin);
        if(problem)return prefix+problem;
        if(Object.values(source.visual.posters).some(m=>m.sourceId?.startsWith('upload-')&&!localPoster(m,film.id)))
          return prefix+'请核对手动海报所属影片、署名及授权。';
        if(source.cover&&source.visual.posters.front?.url&&source.cover!==source.visual.posters.front.url)return prefix+'正面海报与封面不一致。';
      }
      if (film.visual.paperWear !== undefined && paperError(film.visual.paperWear)) return prefix + paperError(film.visual.paperWear);
      var print = film.collectionPoster;
      if (print && (!film.cover || print.source !== film.cover || film.posterDerivatives !== true ||
        !/^[a-f0-9]{64}$/.test(print.sourceHash) || !/^[a-f0-9]{64}$/.test(print.configHash) ||
        !/[a-f0-9]{64}-full\.webp$/.test(print.full) || !/[a-f0-9]{64}-thumb\.webp$/.test(print.thumb) ||
        [print.full, print.thumb].some(url => !url || !mediaUrl(url, mediaOrigin)))) return prefix + '请重新生成媒体库中的封套贴图。';
      if (film.detail.length > 20000 || film.note.length > 1000) return prefix + '观影文字超出长度限制。';
      if (film.links.some(function (link) { try { return new URL(link.url).protocol !== 'https:' || !link.label; } catch (_) { return true; } })) return prefix + '外部链接需要填写名称和 HTTPS 地址。';
      if (film.relatedArticles.some(function (url) { return !internalPath(url); })) return prefix + '关联文章请填写本站路径。';
    }
    return '';
  }

  function visibleRange(index, count, radius) {
    if (!count) return { start: 0, end: -1 };
    var reach = Math.max(1, Math.min(64, Math.floor(radius || 1)));
    return { start: Math.max(0, index - reach), end: Math.min(count - 1, index + reach) };
  }

  var api = { kinds: kinds, slug: slug, normalizeFilm: normalizeFilm, normalizeCatalog: normalizeCatalog, validateCatalog: validateCatalog, visibleRange: visibleRange, mediaUrl: mediaUrl, internalPath: internalPath };
  api.compareArtwork=compareArtwork; api.localPoster=localPoster;
  api.posters=posters; api.posterError=posterError;
  api.paperConfig = paperConfig;
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (global) global.PerceptionFilmsData = api;
}(typeof window !== 'undefined' ? window : globalThis));
