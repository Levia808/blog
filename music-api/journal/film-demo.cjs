// Loopback-only preview. TMDB credentials stay on the live service.
'use strict';
const http = require('node:http'),
  fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  crypto = require('node:crypto');
const { promisify } = require('node:util');
const { create } = require('./service.cjs');
const root = path.resolve(__dirname, '../..');
const live = process.argv.includes('--live');
const { fixture } = live ? {} : require('./test/film-fixture.cjs');
const { request } = require('./network.cjs');
const proxyUrl = process.env.HTTPS_PROXY || process.env.https_proxy;
let proxyAgent;
if (live && proxyUrl) {
  const u = new URL(proxyUrl);
  if (u.protocol !== 'http:' || !['127.0.0.1', '::1', 'localhost'].includes(u.hostname))
    throw Error('Live preview accepts only a loopback HTTP CONNECT proxy');
  const { HttpsProxyAgent } = require('https-proxy-agent');
  proxyAgent = new HttpsProxyAgent(proxyUrl);
}
const port = Number(process.env.FILM_DEMO_PORT || (live ? 4218 : 4217)),
  host = '127.0.0.1:' + port,
  origin = 'http://' + host;
process.umask(0o077);
const resume = process.env.FILM_DEMO_DIR;
if (
  resume &&
  (!/^\/tmp\/levia-import-[a-zA-Z0-9]+$/.test(resume) ||
    fs.realpathSync(resume) !== resume ||
    fs.statSync(resume).uid !== process.getuid() ||
    fs.statSync(resume).mode & 0o077 ||
    !fs.existsSync(path.join(resume, 'studio.sqlite')))
)
  throw Error('需要独立的本机预览目录');
const dir = resume || fs.mkdtempSync(path.join(os.tmpdir(), 'levia-import-')),
  site = path.join(dir, 'site'),
  dist = path.join(site, 'public');
const preview = crypto.randomBytes(32).toString('hex');
const catalog = path.join(site, 'data/perception-films.json');
const copy = (part) =>
  fs.cpSync(path.join(root, part), path.join(site, part), {
    recursive: true,
    mode: fs.constants.COPYFILE_FICLONE,
    filter: (p) =>
      p !== path.join(root, 'static/media') &&
      !p.includes('/films/preview') &&
      !p.includes('/film-journal/proof'),
  });
const marker = path.join(dir, 'mode');
const mode = live ? 'live' : 'fixture';
if (resume && fs.readFileSync(marker, 'utf8') !== mode) throw Error('禁止混用 Live 和 Fixture 目录');
if (!resume) fs.writeFileSync(marker, mode);
for (const part of ['hugo.yaml', 'themes', 'assets', 'content', 'static']) copy(part);
if (!resume) {
  copy('data');
  if (!live) fs.copyFileSync(require.resolve('./test/film-catalog.json'), catalog);
}
fs.writeFileSync(
  path.join(site, 'hugo.yaml'),
  fs
    .readFileSync(path.join(site, 'hugo.yaml'), 'utf8')
    .replace(/^params:$/m, 'params:\n  journalEnabled: true'),
);
const build = () =>
  promisify(require('node:child_process').execFile)('hugo', ['--baseURL', origin + '/', '--quiet'], {
    cwd: site,
    env: { PATH: process.env.PATH, HOME: dir },
  });
const config = {
  ...(live
    ? {
        fixture: false,
        tmdb: process.env.JOURNAL_TMDB_TOKEN || null,
        tmdbKey: process.env.JOURNAL_TMDB_API_KEY || null,
        mappings: JSON.parse(process.env.JOURNAL_FILM_MAPPINGS || '{}'),
        language: process.env.JOURNAL_POSTER_LANGUAGE,
        licenses: Object.fromEntries(
          Object.entries(JSON.parse(process.env.JOURNAL_LICENSES || '{}')).map(([host, rule]) => [
            host,
            { ...rule, previewOnly: true },
          ]),
        ),
        ...(proxyAgent
          ? {
              posterRequest(url, hosts, options) {
                const hostname = new URL(url).hostname;
                if (!['api.themoviedb.org', 'image.tmdb.org'].includes(hostname) || !hosts.includes(hostname))
                  throw Error('TMDB proxy target is not allowed');
                return request(url, hosts, { ...options, agent: proxyAgent });
              },
            }
          : {}),
      }
    : fixture()),
  directory: dir,
  catalog,
  origin,
  port,
  preview,
  livePreview: live,
  async localPublish(files) {
    const before = fs.readFileSync(catalog);
    for (const [key, file] of files) {
      if (!/^static\/media\/media\/perception-films\/[a-z0-9-]+\/[a-f0-9]{64}\.webp$/.test(key)) continue;
      const target = path.join(site, key);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, file);
    }
    fs.writeFileSync(catalog, files.get('data/perception-films.json'));
    try {
      await build();
    } catch (e) {
      fs.writeFileSync(catalog, before);
      throw e;
    }
    return 'preview-' + crypto.randomUUID();
  },
};
const service = create(config);
const types = {
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.html': 'text/html',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.mp3': 'audio/mpeg',
};
function admin() {
  const html = fs.readFileSync(path.join(dist, 'admin/index.html'), 'utf8');
  const panel = html.match(
    /<section[^>]+data-admin-panel="perception-films"[\s\S]*?<\/template>\s*<\/section>/,
  )[0];
  const css = html.match(/href="([^"]*admin-modern[^"]*\.css[^"]*)"/)[1];
  return `<!doctype html><html lang="zh-CN" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,"><title>感知 · 电影导入预览</title><link rel="stylesheet" href="${css}">
<style>body.admin-modern-dark{overflow:auto;height:auto;min-height:100dvh;margin:0;font:14px/1.55 "Noto Sans CJK SC",sans-serif;background:var(--admin-bg);color:var(--admin-text)}*{box-sizing:border-box}
main{width:min(1420px,94vw);margin:clamp(16px,3vh,40px) auto 80px} .film-admin .an-head h3,.film-admin .an-head p{margin:0;line-height:1.5;letter-spacing:0} .film-admin .an-head .an-actions{width:auto;flex:none} .film-admin .an-head{display:flex;justify-content:space-between;align-items:center}
.film-admin .an-head h3{font-size:28px} .film-admin .an-actions{display:flex;gap:8px;flex-wrap:wrap} .film-admin .an-head-sub{font-size:13px;color:var(--admin-text-soft)}
#filmAdminAuth,#filmAdminSave,#filmAdminSaveBottom,#filmAdminJournal,.film-admin [data-film-action]{display:none!important}
@media(max-width:760px){.film-admin .an-head{flex-direction:row;align-items:center}.film-admin .an-head h3{font-size:22px}.film-admin #filmAdminReload{display:none}}</style></head>
<body class="admin-modern-dark"><main>${panel}</main><script src="/js/perception-films-data.js"></script>
<script type="module">
const panel=document.querySelector('.film-admin');
panel.hidden=false;
const toggle=panel.querySelector('[data-theme-toggle]');
const paint=value=>{document.documentElement.dataset.theme=value;toggle.textContent=value==='dark'?'浅色':'深色'};
paint(localStorage.getItem('theme')||'dark');
toggle.hidden=false;
toggle.onclick=()=>{paint(document.documentElement.dataset.theme==='dark'?'light':'dark');localStorage.setItem('theme',document.documentElement.dataset.theme)};
const session=async()=>({access_token:'${preview}'});
window.Auth={session};
window.GitHubMedia={from:()=>({getPublicUrl:p=>({data:{publicUrl:'/media/media/'+p}})})};
const {mount}=await import(panel.dataset.editor);
const load=async()=>({content:await (await fetch('/demo-catalog')).text(),sha:'local'});
await mount(panel,{getGhToken:()=>false,base64Decode:s=>s,ghFetch:load});
const params=new URLSearchParams(location.search);
if(params.get('settings')==='tmdb')panel.querySelector('[data-tmdb-open]:not([hidden])')?.click();
const film=params.get('film');
if(film&&!document.querySelector('#filmAdminWorkspace').disabled){
  panel.querySelector('[data-film-new]').click();
  const input=panel.querySelector('[data-query]');
  input.value=film;input.dispatchEvent(new Event('input',{bubbles:true}));
}
</script></body></html>`;
}
const server = http.createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  // Keep one origin for API authentication, local storage and deep links.
  if (
    req.socket.remoteAddress === '127.0.0.1' &&
    req.headers.host === 'localhost:' + port &&
    ['GET', 'HEAD'].includes(req.method) &&
    req.url.startsWith('/')
  ) {
    res.writeHead(307, { Location: origin + req.url });
    return res.end();
  }
  if (req.headers.host !== host || req.socket.remoteAddress !== '127.0.0.1') {
    res.writeHead(403);
    return res.end();
  }
  if (/^\/api\/journal\/(?:import[A-Z]\w*|poster[A-Z]\w*|paper)$/.test(req.url))
    return service.handle(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    return res.end();
  }
  const route = req.url.split('?')[0];
  if (route === '/' || route === '/admin/' || route === '/admin' || route === '/admin/index.html') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    return res.end(admin());
  }
  if (route === '/demo-catalog') {
    res.setHeader('Content-Type', 'application/json');
    return res.end(fs.readFileSync(catalog));
  }
  let base = dist;
  if (
    /^\/media\/[a-zA-Z0-9_/-]+\.(webp|png|jpg|woff2|woff)$/.test(route) &&
    !fs.existsSync(path.join(dist, route))
  )
    base = path.join(root, 'static');
  const file = path.join(base, route, route.endsWith('/') ? 'index.html' : '');
  if (
    !file.startsWith(base + '/') ||
    !fs.existsSync(file) ||
    !fs.statSync(file).isFile() ||
    !fs.realpathSync(file).startsWith(base + '/')
  ) {
    res.writeHead(404);
    return res.end();
  }
  res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self' blob: data: 'unsafe-inline' 'unsafe-eval'; connect-src 'self'; frame-ancestors 'self'",
  );
  fs.createReadStream(file).pipe(res);
});
build()
  .then(() => server.listen(port, '127.0.0.1', () => console.log(origin + '/admin/#perception-films', dir)))
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
