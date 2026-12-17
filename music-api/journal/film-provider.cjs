'use strict';
const { tmdbRequest } = require('./tmdb-config.cjs');
const {
  simplify: simplified,
  parse,
  norm,
  rank,
  candidate,
  idPattern,
  imdbPattern,
  names,
} = require('./film-identity.cjs');
const { check, link } = require('./schema.cjs');
const { clean } = require('./network.cjs');
const { digest } = require('./media.cjs');
const day = 86400000;
const text = (s, n = 160) => clean(s).slice(0, n);
const unique = (a) => [...new Set(a.filter(Boolean))];
const imagePath = (s) => /^\/[\w-]+\.jpg$/.test(s);
const movieURL = (id) => 'https://www.themoviedb.org/movie/' + id;
const externalURL = (key, value) =>
  key === 'douban'
    ? 'https://movie.douban.com/subject/' + value + '/'
    : 'https://letterboxd.com/film/' + value + '/';
class Provider {
  constructor(posters) {
    this.posters = posters;
    this.config = posters.c;
    posters.provider = this;
    this.db = posters.store;
    this.inflight = new Map();
    this.stats = { hits: 0, misses: 0, shared: 0 };
  }
  async connection(signal, candidate) {
    const auth = candidate || this.config;
    if (this.config.fixture)
      return { mode: 'fixture', status: 'fixture', message: '当前使用离线测试数据，不会连接 TMDB。' };
    if (!auth.tmdb && !auth.tmdbKey)
      return {
        mode: 'live',
        status: 'not_configured',
        message: '未配置 TMDB API Key 或 JOURNAL_TMDB_TOKEN，请先配置凭证。',
      };
    try {
      const verify = async (endpoint) => {
        if (!candidate) return this.api(endpoint, {}, day, signal, true);
        const { url, headers } = tmdbRequest(endpoint, candidate);
        const { value } = await this.posters.read(url, ['api.themoviedb.org'], { headers, signal });
        check(value && value.success !== false, 'TMDB 拒绝了新配置。');
        return value;
      };
      if (auth.tmdbKey && auth.tmdb) await verify('authentication');
      const config = await verify('configuration');
      if (
        !/^https:\/\//.test(config.images?.secure_base_url || '') ||
        new URL(config.images.secure_base_url).hostname !== 'image.tmdb.org' ||
        !Array.isArray(config.images.poster_sizes) ||
        !config.images.poster_sizes.length
      )
        return { mode: 'live', status: 'invalid_response', message: 'TMDB 返回的图片配置不完整。' };
      return { mode: 'live', status: 'connected', message: 'TMDB 连接正常，真实电影搜索已就绪。' };
    } catch (error) {
      if (error.remote === 401)
        return { mode: 'live', status: 'invalid_credentials', message: 'TMDB 凭证无效（HTTP 401）。' };
      if (error.remote === 403)
        return { mode: 'live', status: 'forbidden', message: 'TMDB 拒绝访问（HTTP 403），请检查凭证权限。' };
      if (error.remote === 429)
        return { mode: 'live', status: 'rate_limited', message: 'TMDB 请求受限（HTTP 429），请稍后重试。' };
      if (error.remote >= 500)
        return {
          mode: 'live',
          status: 'unavailable',
          message: `TMDB 暂不可用（HTTP ${error.remote}），请稍后重试。`,
        };
      const code = error.code || error.name || '';
      return {
        mode: 'live',
        status: 'unavailable',
        message: /^(?:E[A-Z]+|TimeoutError)$/.test(code)
          ? `无法连接 TMDB（${code}）。`
          : 'TMDB 连接失败，请检查网络和服务配置。',
      };
    }
  }
  async api(endpoint, params, ttl, signal, refresh = false) {
    check(
      this.config.tmdb || this.config.tmdbKey || this.config.fixture,
      '未配置 TMDB 服务，请手动新增。',
      503,
    );
    const suffix = endpoint + '?' + new URLSearchParams(params),
      key = digest(
        JSON.stringify([
          this.config.fixture ? 'fixture' : 'tmdb',
          this.config.livePreview,
          this.config.language,
          this.config.licenses?.['image.tmdb.org'],
          suffix,
        ]),
      );
    const saved = this.db.get('film-cache', key);
    signal?.throwIfAborted();
    if (!refresh && saved?.until > Date.now()) {
      this.stats.hits++;
      return saved.value;
    }
    let pending = this.inflight.get(key);
    if (!pending || pending.controller.signal.aborted) {
      this.stats.misses++;
      const controller = new AbortController();
      const { url, headers } = tmdbRequest(suffix, this.config);
      const promise = this.posters
        .read(url, ['api.themoviedb.org'], {
          signal: controller.signal,
          headers,
          max: 3500000,
        })
        .then(({ value }) => {
          check(value && typeof value === 'object' && value.success !== false, '电影资料响应异常', 502);
          const empty = value.results?.length === 0 || value.movie_results?.length === 0;
          if (endpoint.startsWith('movie/') && !endpoint.slice(6).includes('/'))
            value._fetchedAt = new Date().toISOString();
          const record = { until: Date.now() + (empty ? 30000 : ttl), value, at: new Date().toISOString() };
          this.db.set('film-cache', key, record);
          this.db.db
            .prepare(
              "DELETE FROM records WHERE kind='film-cache' AND rowid IN (SELECT rowid FROM records WHERE kind='film-cache' ORDER BY rowid DESC LIMIT -1 OFFSET 256)",
            )
            .run();
          return value;
        })
        .finally(() => {
          if (this.inflight.get(key)?.controller === controller) this.inflight.delete(key);
        });
      pending = { controller, promise, users: 0 };
      this.inflight.set(key, pending);
    } else this.stats.shared++;
    pending.users++;
    let released = false;
    const leave = () => {
      if (!released && !--pending.users) pending.controller.abort();
      released = true;
    };
    signal?.addEventListener('abort', leave, { once: true });
    try {
      const value = await pending.promise;
      signal?.throwIfAborted();
      return value;
    } finally {
      signal?.removeEventListener('abort', leave);
      leave();
    }
  }
  async search(input, films, signal, refresh = false) {
    const q = parse(input);
    const no = (message, status = 'NO_MATCH') => ({ status, candidates: [], message });
    if (q.type === 'invalid') return no('请输入片名、影片 ID 或支持的电影链接。', 'INVALID_INPUT');
    const rows = [];
    const byId = async (id) => {
      try {
        const r = await this.api('movie/' + id, { language: 'zh-CN' }, day, signal, refresh);
        check(String(r.id) === id, '影片 ID 与请求不符');
        rows.push(candidate(r));
      } catch (e) {
        if (e.remote !== 404) throw e;
      }
    };
    if (['letterboxd', 'douban'].includes(q.type)) {
      const map = this.config.mappings?.[q.type + ':' + q.id];
      if (!map || !idPattern.test(map.tmdbId) || !map.verified)
        return no('链接缺少已核验的对应关系，请改用片名与年份或 TMDB ID。');
      await byId(String(map.tmdbId));
      if (
        !rows[0] ||
        (map.imdbId && map.imdbId !== rows[0].imdbId) ||
        (map.year && map.year !== rows[0].year)
      )
        return no('链接所指版本与资料不一致，请核对 ID。');
    } else if (q.type === 'tmdb') await byId(q.id);
    else if (q.type === 'imdb') {
      const result = await this.api(
        'find/' + q.id,
        { external_source: 'imdb_id', language: 'zh-CN' },
        day,
        signal,
        refresh,
      );
      for (const r of result.movie_results || []) {
        if (r.imdb_id && r.imdb_id !== q.id) return no('IMDb 对应关系不一致，请核对版本。');
        rows.push({ ...candidate(r), imdbId: q.id });
      }
    } else {
      const terms = unique([q.full, q.title, simplified(q.title)]);
      const lookup = async (query) => {
        const response = await this.api(
          'search/movie',
          { query, language: 'zh-CN', include_adult: false },
          300000,
          signal,
          refresh,
        );
        for (const r of response.results.slice(0, 20))
          if (!r.adult && r.id && r.title) rows.push(candidate(r));
      };
      await Promise.all(terms.map(lookup));
      if (q.numeric) await byId(q.numeric);
      if (!rows.length && q.title.length > 4)
        await lookup(q.title.slice(0, Math.ceil(q.title.length * 0.65)).trim());
      // Check previously verified aliases and original titles even if search omitted a translation.
      for (const f of films) {
        if (!idPattern.test(f.tmdbId) || f.kind === 'series' || f.tmdbType === 'tv') continue;
        if (
          !names(f).some((n) => norm(n) === norm(q.title)) &&
          !rows.some((r) => r.tmdbId === String(f.tmdbId))
        )
          continue;
        const { title, originalTitle, englishTitle, alternativeTitles, year, director, imdbId } = f;
        rows.push({
          tmdbId: String(f.tmdbId),
          title,
          originalTitle,
          englishTitle,
          alternativeTitles,
          year,
          director,
          imdbId,
        });
      }
    }
    const result = rank(q, rows, films);
    if (
      ['AMBIGUOUS', 'NO_MATCH'].includes(result.status) &&
      q.type === 'title' &&
      rows.length &&
      !result.candidates.some((x) => x.exact) &&
      !q.numeric &&
      !q.full
    ) {
      // Aliases are cheap compared to full cast, stills and poster downloads.
      const shortlist = result.candidates.length
        ? result.candidates
        : [...new Map(rows.map((r) => [r.tmdbId, r])).values()];
      for (const r of shortlist.slice(0, 3)) {
        const alt = await this.api(
          'movie/' + r.tmdbId + '/alternative_titles',
          {},
          day,
          signal,
          refresh,
        ).catch(() => null);
        if (String(alt?.id) === r.tmdbId)
          (r.alternativeTitles ||= []).push(...(alt.titles || []).map((t) => t.title));
      }
      return rank(q, shortlist, films);
    }
    return result;
  }
  trailers(videos, url) {
    return (videos?.results || [])
      .filter((x) => x.site === 'YouTube' && x.type === 'Trailer' && /^[\w-]{11}$/.test(x.key))
      .sort((a, b) => Number(!!b.official) - Number(!!a.official))
      .slice(0, 4)
      .map((x) => ({
        url: 'https://www.youtube.com/watch?v=' + x.key,
        title: text(x.name),
        platform: x.site,
        official: !!x.official,
        language: x.iso_639_1,
        publishedAt: x.published_at,
        sourceUrl: url,
      }));
  }
  async extras(id, signal) {
    check(idPattern.test(id), '影片 ID 无效');
    const videos = await this.api('movie/' + id + '/videos', { language: 'en-US' }, 3600000, signal);
    check(String(videos.id) === id, '预告片归属不符', 409);
    return this.trailers(videos, movieURL(id));
  }
  async details(chosen, signal, refresh, progressive = false) {
    const id = chosen.tmdbId;
    check(idPattern.test(id), '电影 ID 无效');
    const d = await this.api(
      'movie/' + id,
      {
        language: 'zh-CN',
        append_to_response: progressive
          ? 'credits,images,external_ids,alternative_titles,translations'
          : 'credits,images,videos,external_ids,alternative_titles,translations',
        include_image_language: 'en,zh,null',
      },
      3600000,
      signal,
      refresh,
    );
    const m = candidate(d);
    check(
      m.tmdbId === id &&
        m.year &&
        (!chosen.year || chosen.year === m.year) &&
        (!chosen.originalTitle || norm(chosen.originalTitle) === norm(m.originalTitle)),
      '所选电影的原名、ID 或年份已变化，请重新检索。',
      409,
    );
    for (const key of ['images', 'credits', 'external_ids', 'alternative_titles', 'translations', 'videos'])
      check(!d[key]?.id || String(d[key].id) === id, '附加资料不属于本片。', 409);
    const imdbId = d.external_ids?.imdb_id || m.imdbId;
    check(
      (!imdbId || imdbPattern.test(imdbId)) &&
        (!m.imdbId || m.imdbId === imdbId) &&
        (!chosen.imdbId || chosen.imdbId === imdbId),
      'IMDb 身份冲突，请核对版本。',
      409,
    );
    const translations = d.translations?.translations || [];
    const english = translations.find((v) => v.iso_639_1 === 'en')?.data;
    const original = translations.find((v) => v.iso_639_1 === d.original_language)?.data;
    const crew = (...jobs) =>
      unique((d.credits?.crew || []).filter((c) => jobs.includes(c.job)).map((c) => text(c.name))).slice(
        0,
        20,
      );
    const url = movieURL(id),
      fetchedAt = d._fetchedAt || new Date().toISOString();
    const links = [{ label: 'TMDB', url }];
    if (imdbId) links.push({ label: 'IMDb', url: 'https://www.imdb.com/title/' + imdbId + '/' });
    for (const [k, v] of Object.entries(this.config.mappings || {})) {
      const [type, ref] = k.split(':');
      if (
        v.verified &&
        String(v.tmdbId) === id &&
        (!v.imdbId || v.imdbId === imdbId) &&
        (!v.year || v.year === m.year) &&
        parse(externalURL(type, ref)).type === type
      )
        links.push({ label: type === 'douban' ? '豆瓣' : 'Letterboxd', url: externalURL(type, ref) });
    }
    const ratings =
      Number.isFinite(d.vote_average) &&
      d.vote_average >= 0 &&
      d.vote_average <= 10 &&
      Number.isInteger(d.vote_count) &&
      d.vote_count > 0
        ? [
            {
              provider: 'tmdb',
              value: d.vote_average,
              scale: 10,
              voteCount: d.vote_count,
              sourceUrl: url,
              fetchedAt,
            },
          ]
        : [];
    const trailers = this.trailers(d.videos, url);
    const film = {
      id: 'tmdb-' + id,
      kind: 'movie',
      tmdbId: id,
      imdbId,
      title: text(m.title),
      originalTitle: text(m.originalTitle, 200),
      englishTitle: text(english?.title || (d.original_language === 'en' ? m.originalTitle : '')),
      alternativeTitles: unique([
        ...(d.alternative_titles?.titles || []).map((t) => text(t.title)),
        ...translations.map((t) => text(t.data?.title)),
      ]).slice(0, 30),
      year: m.year,
      releaseDate: /^\d{4}-\d\d-\d\d$/.test(d.release_date) ? d.release_date : null,
      runtime: d.runtime || null,
      genres: (d.genres || []).map((x) => text(x.name)),
      countries: (d.production_countries || []).map((x) => text(x.name)),
      originalLanguage: d.original_language,
      overview: text(d.overview || original?.overview || english?.overview, 4000),
      tagline: text(d.tagline || original?.tagline, 500),
      companies: (d.production_companies || []).slice(0, 15).map((c) => text(c.name)),
      director: crew('Director'),
      credits: {
        writers: crew('Writer', 'Screenplay', 'Story'),
        cinematographers: crew('Director of Photography'),
        editors: crew('Editor'),
        composers: crew('Original Music Composer'),
        cast: (d.credits?.cast || [])
          .slice(0, 16)
          .map((x) => ({ name: text(x.name), character: text(x.character) })),
      },
      ratings,
      links,
      trailers,
    };
    let images = d.images || {};
    if (!d.images || !['en', 'zh'].includes(d.original_language)) {
      const more = await this.api('movie/' + id + '/images', {}, day, signal, refresh).catch(() => null);
      if (more) {
        check(String(more.id) === id, '图片归属不符');
        images = more;
      }
    }
    const seen = new Set();
    const stills = (images.backdrops || [])
      .filter((x) => imagePath(x.file_path) && x.width >= 1000 && x.width > x.height)
      .sort((a, b) => (b.vote_average || 0) - (a.vote_average || 0) || b.width - a.width)
      .filter((x) => !seen.has(x.file_path) && seen.add(x.file_path))
      .slice(0, 10)
      .map((x, i) => ({
        ...link(film.id, url + '/images/backdrops#' + x.file_path.slice(1)),
        site: 'TMDB',
        title: film.title + ' · 候选剧照 ' + (i + 1),
        image: 'https://image.tmdb.org/t/p/original' + x.file_path,
        width: x.width,
        height: x.height,
      }));
    const rule = this.config.licenses?.['image.tmdb.org'];
    if (
      rule?.image &&
      rule.storage &&
      rule.credit &&
      rule.license &&
      !rule.previewOnly &&
      !this.config.livePreview
    )
      for (const still of stills) {
        still.credit = rule.credit;
        still.license = rule.license;
        still.rights.image = true;
        still.rights.storage = true;
      }
    const provenance = Object.fromEntries(
      Object.keys(film)
        .filter((k) => film[k] != null && film[k] !== '' && film[k]?.length !== 0)
        .map((k) => [
          k,
          {
            provider: this.config.fixture ? 'fixture' : 'tmdb',
            sourceUrl: url,
            fetchedAt,
            mode: k === 'id' || k === 'kind' ? 'derived' : 'imported',
            verified: false,
          },
        ]),
    );
    return {
      film,
      stills,
      provenance,
      source: {
        id: d.id,
        original_language: d.original_language,
        original_title: d.original_title,
        release_date: d.release_date,
        poster_path: d.poster_path,
        credits: { crew: (d.credits?.crew || []).filter((x) => x.job === 'Director') },
        images: { posters: (images.posters || []).slice(0, 100) },
      },
    };
  }
}
module.exports = { Provider, imagePath };
