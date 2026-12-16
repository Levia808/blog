// Local-only API responses. The generated prints are typography studies, not film artwork.
'use strict';
const sharp = require('sharp');
const { norm } = require('../film-identity.cjs');
const source = require('./film-catalog.json');
const rows = [
  [
    '424',
    '辛德勒的名单',
    "Schindler's List",
    1993,
    'Steven Spielberg',
    195,
    'tt0108052',
    '历史 剧情',
    '#8a3730',
    '#201d1d',
  ],
  [
    '157336',
    '星际穿越',
    'Interstellar',
    2014,
    'Christopher Nolan',
    169,
    'tt0816692',
    '科幻 冒险',
    '#608292',
    '#142433',
    '星际启示录|星際效應',
  ],
  [
    '335984',
    '银翼杀手 2049',
    'Blade Runner 2049',
    2017,
    'Denis Villeneuve',
    164,
    'tt1856101',
    '科幻 剧情',
    '#c55321',
    '#302321',
  ],
  [
    '843',
    '花样年华',
    '花樣年華',
    2000,
    '王家卫',
    98,
    'tt0118694',
    '爱情 剧情',
    '#8d302f',
    '#2d2027',
    'In the Mood for Love',
  ],
  [
    '120467',
    '布达佩斯大饭店',
    'The Grand Budapest Hotel',
    2014,
    'Wes Anderson',
    99,
    'tt2278388',
    '喜剧 剧情',
    '#bb777c',
    '#482737',
  ],
  [
    '329865',
    '降临',
    'Arrival',
    2016,
    'Denis Villeneuve',
    116,
    'tt2543164',
    '科幻 剧情',
    '#59857c',
    '#142d32',
    '天煞异降|異星入境',
  ],
  [
    '27205',
    '盗梦空间',
    'Inception',
    2010,
    'Christopher Nolan',
    148,
    'tt1375666',
    '科幻 动作',
    '#456983',
    '#132638',
    '全面启动',
  ],
  ['841', '沙丘', 'Dune', 1984, 'David Lynch', 137, 'tt0087182', '科幻 冒险', '#99432a', '#301f1f'],
  ['438631', '沙丘', 'Dune', 2021, 'Denis Villeneuve', 155, 'tt1160419', '科幻 冒险', '#bd6037', '#3d241d'],
  [
    '693134',
    '沙丘2',
    'Dune: Part Two',
    2024,
    'Denis Villeneuve',
    166,
    'tt15239678',
    '科幻 冒险',
    '#bb5c28',
    '#331a11',
    '沙丘第二部',
  ],
  [
    '78',
    '银翼杀手',
    'Blade Runner',
    1982,
    'Ridley Scott',
    117,
    'tt0083658',
    '科幻 剧情',
    '#577e90',
    '#142937',
  ],
];
const extra = {
  329865: {
    overview: '十二艘飞船出现在地球各处。语言学家露易丝试图读懂访客的文字，也开始重新理解时间。',
    cast: ['Amy Adams', 'Jeremy Renner', 'Forest Whitaker'],
    writer: 'Eric Heisserer',
    cinematography: 'Bradford Young',
    music: 'Jóhann Jóhannsson',
    editor: 'Joe Walker',
  },
  157336: {
    overview: '在农作物接连枯萎的年代，一位父亲随探险队穿过虫洞，寻找新的家园。',
    cast: ['Matthew McConaughey', 'Anne Hathaway', 'Jessica Chastain'],
    writer: 'Jonathan Nolan',
    cinematography: 'Hoyte van Hoytema',
    music: 'Hans Zimmer',
    editor: 'Lee Smith',
  },
  438631: {
    overview: '保罗随家族移居厄拉科斯。在这颗沙漠行星上，家族的命运与香料的控制权紧密相连。',
    cast: ['Timothée Chalamet', 'Rebecca Ferguson', 'Oscar Isaac'],
  },
  27205: {
    overview: '一支擅长潜入梦境的团队受托植入一个念头。',
    cast: ['Leonardo DiCaprio', 'Joseph Gordon-Levitt', 'Elliot Page'],
  },
};
async function print(row, side, small) {
  const [id, , title, year, , , , , pigment, ink] = row;
  const paper = '#efe7d4',
    back = side === 'b',
    alt = side === 'c',
    accent = back ? paper : pigment;
  const lines = Array.from({ length: 38 }, (_, i) =>
    back
      ? '<path d="M-15 ' +
        (160 + i * 15) +
        ' Q180 ' +
        (530 - i * 6) +
        ' 410 ' +
        (170 + i * 12) +
        ' T840 ' +
        (100 + i * 22) +
        '" fill="none" stroke="' +
        pigment +
        '" stroke-width="' +
        (2 + i * 0.22) +
        '"/>'
      : '<ellipse cx="390" cy="530" rx="' +
        (330 - i * 6.8) +
        '" ry="' +
        (344 - i * 6) +
        '" transform="rotate(' +
        i * 1.9 +
        ' 390 530)" fill="none" stroke="' +
        (i % 5 ? paper : pigment) +
        '" stroke-width="2.5" opacity="' +
        (1 - i * 0.018) +
        '"/>',
  ).join('');
  const label = title === '花樣年華' ? 'In the Mood for Love' : title;
  const doc =
    '<svg width="780" height="1170" xmlns="http://www.w3.org/2000/svg"><rect width="780" height="1170" fill="' +
    (back ? paper : ink) +
    '"/>' +
    (alt
      ? '<path fill="' +
        pigment +
        '" d="M0 140 780 650 V1020 H0Z"/><circle cx="526" cy="382" r="187" fill="' +
        paper +
        '"/>'
      : back
        ? '<rect x="54" y="118" width="672" height="690" fill="' +
          ink +
          '"/>' +
          lines +
          '<circle cx="550" cy="310" r="103" fill="' +
          accent +
          '"/>'
        : '<circle cx="390" cy="530" r="329" fill="' +
          pigment +
          '"/>' +
          lines +
          '<path fill="' +
          ink +
          '" d="M380 832 L411 515 L453 832Z"/>') +
    '<g font-family="DejaVu Sans" fill="' +
    (back ? ink : paper) +
    '"><text x="52" y="76" font-size="23" letter-spacing="4">LV / PROOF ' +
    (back ? 'B' : alt ? 'C' : 'A') +
    '</text><text x="726" y="76" text-anchor="end" font-size="23">' +
    id +
    '</text>' +
    '<text font-weight="bold" x="45" y="980" font-size="' +
    Math.min(101, 1040 / label.length) +
    '">' +
    label.toUpperCase() +
    '</text>' +
    '<path stroke="currentColor" opacity=".45" d="M54 1025H726"/><text x="52" y="1090" font-size="31">' +
    year +
    '</text><text x="726" y="1090" text-anchor="end" font-size="24">' +
    row[4].toUpperCase() +
    '</text></g></svg>';
  return sharp(Buffer.from(doc))
    .resize(small ? 154 : 780)
    .jpeg({ quality: 92 })
    .toBuffer();
}
function fixture(opts = {}) {
  const requests = [],
    cache = new Map();
  const config = {
    fixture: true,
    images: [],
    sources: [],
    requests,
    licenses: {
      'image.tmdb.org': {
        poster: true,
        storage: true,
        image: true,
        credit: 'Levia · 测试印样',
        license: '本地演示专用，不供正式发布',
      },
    },
    mappings: {
      'letterboxd:interstellar': { tmdbId: '157336', year: 2014, verified: true },
      'douban:1889243': { tmdbId: '157336', year: 2014, verified: true },
    },
    async posterRequest(raw, hosts, { signal }) {
      signal?.throwIfAborted();
      requests.push(raw);
      const u = new URL(raw),
        route = u.pathname.replace(/^\/3\//, ''),
        query = u.searchParams;
      if (opts.hook) await opts.hook(u, requests, signal);
      if (route === 'configuration')
        return {
          value: {
            images: { secure_base_url: 'https://image.tmdb.org/t/p/', poster_sizes: ['w154', 'w780'] },
          },
        };
      if (u.hostname === 'image.tmdb.org') {
        const [, id, side] = route.match(/\/(\d+)-([abc])\.jpg$/) || [];
        if (!cache.has(raw))
          cache.set(
            raw,
            await print(
              rows.find((f) => f[0] === id),
              side,
              route.includes('/w154/'),
            ),
          );
        return { data: cache.get(raw), mime: 'image/jpeg' };
      }
      const short = ([id, title, original_title, year, director]) => ({
        id: +id,
        title,
        original_title,
        release_date: String(year),
        poster_path: '/' + id + '-a.jpg',
        credits: { crew: [{ name: director, job: 'Director' }] },
      });
      if (route === 'search/movie') {
        const q = norm(query.get('query'));
        const matches = rows.filter((r) =>
          [r[1], r[2], ...(r[10] || '').split('|')].some(
            (t) => norm(t).includes(q) || (q.length >= 5 && norm(t).slice(0, 4) === q.slice(0, 4)),
          ),
        );
        return { value: { results: matches.map(short) } };
      }
      if (route.startsWith('find/'))
        return { value: { movie_results: rows.filter((f) => f[6] === route.split('/')[1]).map(short) } };
      const row = rows.find((r) => r[0] === route.split('/')[1]);
      if (!row) throw Object.assign(Error('未找到电影'), { remote: 404, status: 502 });
      const [id, title, , year, director, runtime, imdb_id, genres] = row;
      const d = extra[id] || {};
      const titles = (row[10] || '')
        .split('|')
        .filter(Boolean)
        .map((title) => ({ title }));
      if (route.endsWith('/alternative_titles')) return { value: { id: +id, titles } };
      const images = {
        id: +id,
        posters: ['a', 'a', 'b', 'c'].slice(0, opts.single ? 2 : 4).map((v) => ({
          file_path: '/' + id + '-' + v + '.jpg',
          width: 780,
          height: 1170,
          iso_639_1: 'en',
        })),
        backdrops: [],
      };
      if (route.endsWith('/images')) return { value: images };
      const crew = Object.entries({
        Director: director,
        Screenplay: d.writer,
        'Director of Photography': d.cinematography,
        Editor: d.editor,
        'Original Music Composer': d.music,
      })
        .filter(([, name]) => name)
        .map(([job, name]) => ({ job, name }));
      return {
        value: {
          ...short(row),
          runtime,
          imdb_id,
          overview: d.overview,
          original_language: id === '843' ? 'cn' : 'en',
          genres: genres.split(' ').map((name) => ({ name })),
          credits: { crew, cast: (d.cast || []).map((name) => ({ name })) },
          alternative_titles: { titles },
          images,
        },
      };
    },
  };
  return config;
}
module.exports = { fixture, rows, source, print };
