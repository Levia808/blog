'use strict';
const { hidden, web, verify } = require('./schema.cjs');
const cinema = require('./cinema.cjs');
const md = require('markdown-it')({ html: false, linkify: false }).disable(['image', 'autolink', 'code', 'fence']);
const e = md.utils.escapeHtml;
md.validateLink = web;
md.renderer.rules.link_open = (tokens, i) =>
  '<a rel="noopener noreferrer" target="_blank" href="' + e(tokens[i].attrGet('href')) + '">';
const num = (n) => String(n).padStart(2, '0');
const labels = {
  hero: '卷首',
  heading: '',
  chapter: '',
  references: '参考来源',
  notes: '观影手记',
  facts: '影片档案',
  footnotes: '注释',
};
function render(doc, film, assets, proof = false) {
  verify(doc, film.id);
  const theme=cinema.constrain(doc.theme);
  const style=Object.keys(cinema.colors).map(k=>'--fj-'+k+':'+theme[k]).join(';');
  const sourceIds = [],
    nav = [];
  const cite = (id, secret) => {
    const key = id + (secret ? '-spoiler' : '');
    if (!sourceIds.some((s) => s.key === key)) sourceIds.push({ key, id, secret });
    const n = 1 + sourceIds.findIndex((s) => s.key === key);
    return '<sup><a href="#fj-ref-' + key + '" aria-label="来源 ' + n + '">[' + n + ']</a></sup>';
  };
  let chapter = 0,
    picture = 0;
  function photos(b, secret) {
    return b.mediaIds
      .map((id, i) => {
        const m = doc.media.find((m) => m.id === id);
        const a = m && assets[m.hash];
        if (!a) return '<p>图片待补充</p>';
        const credit = e(m.credit),
          caption = e((i === 0 && b.caption) || m.caption);
        const sizes = ['pair', 'collage', 'gallery'].includes(b.type) ? '(max-width:760px) 95vw, 52vw' : '100vw';
        const set = a.widths.map((w) => a.base + w + '.webp ' + w + 'w').join(',');
        const src = a.base + a.widths.at(-1) + '.webp';
        return `<figure><a href="${src}" data-still="${b.id}" aria-label="放大 · ${e(m.alt)}"><img src="${src}" srcset="${set}" sizes="${sizes}" width="${a.width}" height="${a.height}" alt="${e(m.alt)}" loading="${b.type === 'hero' ? 'eager' : 'lazy'}" decoding="async"></a><figcaption><b>${num(++picture)}</b> ${caption} <span>${credit} ${cite(m.sourceId, secret)}</span></figcaption></figure>`;
      })
      .join('');
  }
  const sections = doc.blocks.map((b) => {
    const kind = b.type,
      secret = hidden(b, doc),
      l = kind==='hero' ? {...b.layout,preset:doc.theme?.heroTemplate||b.layout.preset||theme.heroTemplate} : b.layout;
    const title = e(b.heading || labels[kind] || '');
    const anchor = 'fj-' + b.id;
    const attrs =
      (kind==='hero' && (Array.from(b.heading).reduce((n,c)=>n+(/[^\x00-\x7f]/.test(c)?2:1),0)>14 || !b.mediaIds.length)?' data-long':'') +
      (b.section ? ' data-chapter="' + e(b.section) + '"' : '') +
      Object.entries(l)
        .map(([k, v]) => ' data-' + k + '="' + v + '"')
        .join('');
    const byline = [b.mode, b.author === 'AI' && b.mode.startsWith('AI') ? '' : b.author]
      .filter(Boolean)
      .map(e)
      .join(' · ');
    const line = byline ? '<small class="fj-author">' + byline + '</small>' : '';
    const refs = b.sourceIds.map((id) => cite(id, secret)).join('');
    const images = photos(b, secret);
    const text = md.render(b.body);
    const h = title ? '<h2>' + title + '</h2>' : '';
    const copy = '<div class="fj-copy">' + h + text + refs + line + '</div>';
    let html = copy;
    if (kind in labels && kind !== 'facts')
      nav.push([anchor, secret ? '剧透章节' : kind === 'hero' ? '卷首' : title]);
    switch (kind) {
      case 'hero':
        html = `${images}<div class="fj-title"><h1>${title}</h1></div>
          <div class="fj-meta"><strong>${e(film.title)}</strong><span>${e(film.director.join(' / '))}</span><span>${film.year}${film.runtime ? '　/　'+film.runtime+' min':''}</span></div>
          <div class="fj-sub">${text}${refs}${line}${proof?'<small>本地校样</small>':''}</div>`;
        break;
      case 'heading':
      case 'chapter':
        html =
          '<div class="fj-num">' + num(++chapter) + '</div><div>' + h + text + refs + line + '</div>' + images;
        break;
      case 'full':
      case 'wide':
      case 'gallery':
      case 'collage':
        html = h + images + '<div>' + text + refs + line + '</div>';
        break;
      case 'pair':
        html = '<div>' + images + '</div>' + copy;
        break;
      case 'quote':
        html = '<blockquote>' + text + '<footer>' + e(b.caption) + refs + line + '</footer></blockquote>';
        break;
      case 'facts':
        html =
          h +
          '<dl>' +
          [
            ['片名', film.title],
            ['原名', film.originalTitle],
            ['导演', film.director.join(' / ')],
            ['年份', film.year],
            ['片长', film.runtime && film.runtime + ' 分钟'],
            ['TMDB', film.tmdbId],
          ]
            .filter((x) => x[1])
            .map(([k, v]) => '<div><dt>' + k + '</dt><dd>' + e(String(v)) + '</dd></div>')
            .join('') +
          '</dl><div>' +
          text +
          refs +
          line +
          '</div>';
        break;
      case 'references':
        html = h + '<ol class="fj-list"></ol>' + text + line;
        break;
    }
    const grid = '<div class="fj-grid">' + html + '</div>';
    return `<section data-block="${b.id}" class="fj-block fj-${kind}" id="${anchor}"${attrs}>${secret ? '<details data-nosnippet><summary>内含剧透，展开阅读</summary>' + grid + '</details>' : grid}</section>`;
  });
  const list = sourceIds
    .map(({ key, id, secret }, i) => {
      const s = doc.sources.find((x) => x.id === id);
      const content = !s
        ? '来源待补充'
        : (web(s.url)
            ? '<a href="' +
              e(s.url) +
              '" rel="noopener noreferrer" target="_blank">' +
              e(s.title || s.url) +
              '</a>'
            : e(s.title)) +
          '<small>' +
          [s.site, s.author, s.date, s.credit, proof && !s.verified ? '授权待核验' : '']
            .filter(Boolean)
            .map(e)
            .join(' · ') +
          '</small>';
      return (
        '<li id="fj-ref-' +
        key +
        '"><b>[' +
        (i + 1) +
        ']</b>' +
        (secret
          ? '<details data-nosnippet><summary>含剧透的来源</summary>' + content + '</details>'
          : '<div>' + content + '</div>') +
        '</li>'
      );
    })
    .join('');
  return `<article class="journal" style="${style}" lang="zh-CN" aria-label="影视杂志" data-film-id="${film.id}">
    <nav class="fj-nav" style="${style}" aria-label="杂志章节"><a href="/perception/#film-collection" data-back>返回收藏</a>
    <details><summary>目录</summary>${nav.map(([key, label], i) => '<a href="#' + key + '"><b>' + num(i) + '</b><span>' + label + '</span></a>').join('')}</details></nav>
    ${sections.join('').replace('<ol class="fj-list"></ol>', () => '<ol class="fj-list">' + list + '</ol>')}
    <footer class="fj-end"><a href="/perception/#film-collection" data-back>返回影视收藏</a><a href="#${nav[0]?.[0]}">回到卷首</a></footer></article>`;
}
module.exports = { render };
