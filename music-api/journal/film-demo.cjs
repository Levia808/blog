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
// Use the site's artwork with the offline importer without changing the test fixture.
const collection = !live && process.argv.includes('--collection');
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
const mode = live ? 'live' : collection ? 'collection' : 'fixture';
if (resume && fs.readFileSync(marker, 'utf8') !== mode) throw Error('预览目录与当前模式不一致');
if (!resume) fs.writeFileSync(marker, mode);
for (const part of ['hugo.yaml', 'themes', 'assets', 'content', 'static']) copy(part);
if (!resume) {
  copy('data');
  if (collection || live) {
    // Both site snapshots are served with img-src 'self'. Use the existing local posters.
    const media = '/media/media/perception-films/';
    const snapshot = fs.readFileSync(catalog, 'utf8').replaceAll('https://blog-go3.pages.dev' + media, media);
    fs.writeFileSync(catalog, snapshot);
  } else fs.copyFileSync(require.resolve('./test/film-catalog.json'), catalog);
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
  const controls = html.match(/src="([^"]*\/js\/admin-controls\.js\?v=[a-f0-9]+)"/)[1];
  const filmData = html.match(/src="([^"]*\/js\/perception-films-data\.js\?v=[a-f0-9]+)"/)[1];
  return `<!doctype html><html lang="zh-CN" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,"><title>影视管理 · 本地预览</title><link rel="stylesheet" href="${css}">
<style>
*{box-sizing:border-box}
[hidden]{display:none!important}
html:has(body.admin-only){overflow:auto}
body.admin-only.admin-workspace{height:auto;overflow:visible;margin:0;--desk-bar:64px}
main{width:min(1280px,92vw);margin-inline:auto;padding-bottom:48px;container:pages / inline-size}
[data-demo-header]{display:flex;align-items:center;gap:10px;min-height:64px;border-bottom:1px solid var(--admin-line)}
[data-demo-header] svg{width:22px;color:var(--admin-accent);fill:none;stroke:currentColor;stroke-width:1.75}
[data-demo-header] span,[data-theme-toggle]{color:var(--admin-text-muted);font-size:var(--desk-label-size)}
[data-demo-header] button{margin-left:auto;background:none;border:0;padding:0;min-width:44px;min-height:44px}
[data-demo-header] button:is(:hover,:focus-visible){color:var(--admin-accent)}
#filmAdminAuth,#filmAdminSave,#filmAdminSaveBottom,#filmAdminJournal,.film-admin [data-film-action]{display:none!important}
</style></head>
<body class="admin-only admin-workspace admin-modern-dark"><main>
<header data-demo-header>
<i data-icon="film"></i>
<strong>影视管理</strong><span>${live ? '本地预览 · TMDB' : '本地测试片库'}</span>
</header>${panel}</main><script src="${controls}"></script><script src="${filmData}"></script>
<script type="module">
const panel=document.querySelector('.film-admin');
panel.hidden=false;
const toggle=panel.querySelector('[data-theme-toggle]');
document.querySelector('[data-demo-header]').append(toggle);
const paint=value=>{document.documentElement.dataset.theme=value;toggle.textContent=value==='dark'?'浅色':'深色';toggle.setAttribute('aria-label','切换至'+toggle.textContent+'模式')};
paint(localStorage.getItem('theme')||'dark');
toggle.hidden=false;
toggle.onclick=()=>{paint(document.documentElement.dataset.theme==='dark'?'light':'dark');localStorage.setItem('theme',document.documentElement.dataset.theme)};
const session=async()=>({access_token:'${preview}'});
window.Auth={session};
window.GitHubMedia={from:()=>({getPublicUrl:p=>({data:{publicUrl:'/media/media/'+p}})})};
const toolbar=panel.querySelector('.fm-top');
toolbar.inert=true;
try {
  const {mount}=await import(panel.dataset.editor);
  toolbar.inert=false;
  const load=async()=>({content:await (await fetch('/demo-catalog')).text(),sha:'local'});
  await mount(panel,{getGhToken:()=>false,base64Decode:s=>s,ghFetch:load});
  const params=new URLSearchParams(location.search);
  if(params.get('settings')==='tmdb')panel.querySelector('[data-tmdb-open]:not([hidden])')?.click();
  const film=params.get('film');
  if((film||params.get('add')==='1')&&!document.querySelector('#filmAdminWorkspace').disabled){
    panel.querySelector('[data-film-new]').click();
    if(film){
      const input=panel.querySelector('[data-query]');
      input.value=film;input.dispatchEvent(new Event('input',{bubbles:true}));
    }
  }
} catch(error) {
  console.error(error);
  panel.querySelector('#filmAdminStatus').textContent='本地编辑器未载入，请检查预览服务。';
  panel.querySelector('[data-film-recovery]').hidden=false;
  panel.querySelector('[data-film-retry]').onclick=()=>location.reload();
  panel.querySelector('[data-film-latest]').hidden=true;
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
