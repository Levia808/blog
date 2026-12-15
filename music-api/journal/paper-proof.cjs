'use strict';
// Local-only proofs. No uploads, remote sources, credentials or writes to the catalog.
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { bake, atomic, signature } = require('./paper-wear.cjs');
const root = path.resolve(__dirname, '../..');
const source = path.join(root, 'assets/perception/films/preview');
const cache = path.join(source, 'paper');
const origin = 'http://127.0.0.1:1313';
const read = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
async function films() {
  const { films } = await read(path.join(root, 'data/perception-films.json'));
  return films.filter((f) => !f.cover && !f.hidden && /^[a-z0-9][a-z0-9-]{0,79}$/.test(f.id));
}
const manifest = (id) => path.join(cache, id + '.json');
async function prior(film) {
  try {
    const entry = await read(manifest(film.id));
    if (entry.inputHash === signature(film.visual?.paperWear || {})) return entry;
  } catch (e) {
    if (e.code !== 'ENOENT') console.error(film.id, e.message);
  }
}
async function generate(film, settings, preview = false) {
  const { id } = film;
  const bytes = await fs.readFile(path.join(source, id + '.jpg'));
  const start = performance.now();
  const { images, config, configHash, sourceHash } = await bake({
    bytes,
    id,
    settings,
    cache,
    preview,
    allowed: true,
  });
  if (preview) return images.thumb?.data;
  const record = {
    id,
    sourceHash,
    configHash,
    config,
    inputHash: signature(film.visual?.paperWear || {}),
    full: images.full?.name,
    thumb: images.thumb?.name,
  };
  const json = JSON.stringify(record, null, 2);
  if (json !== JSON.stringify(await prior(film), null, 2)) {
    await fs.mkdir(cache, { recursive: true });
    await atomic(manifest(id), json);
  }
  console.log(
    JSON.stringify({
      id,
      ms: +(performance.now() - start).toFixed(2),
      hits: Object.values(images).filter((i) => i.hit).length,
      intensity: config.intensity,
      full: images.full?.data.length,
      thumb: images.thumb?.data.length,
    }),
  );
  return record;
}
async function build() {
  const start = performance.now();
  for (const film of await films()) {
    try {
      const saved = await prior(film);
      await generate(film, saved?.config ?? film.visual?.paperWear);
    } catch (e) {
      process.exitCode = 1;
      console.error(film.id, e.message);
    }
  }
  console.log('Total ms', (performance.now() - start).toFixed(2));
}

function serve() {
  let busy = false;
  http
    .createServer(async (req, res) => {
      if (req.headers.host !== '127.0.0.1:4198' || req.headers.origin !== origin || req.url !== '/paper') {
        res.writeHead(403);
        return res.end();
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        return res.end();
      }
      if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') {
        res.writeHead(405);
        return res.end();
      }
      if (busy) {
        res.writeHead(409);
        return res.end(JSON.stringify({ error: '正在处理另一份校样，请重试。' }));
      }
      busy = true;
      try {
        let body = '';
        for await (const chunk of req) {
          if (body.length + chunk.length > 4096) throw Error('参数过长');
          body += chunk;
        }
        const { id, settings, action } = JSON.parse(body);
        const film = (await films()).find((f) => f.id === id);
        if (!film) throw Error('本地片单中没有这部影片。');
        if (action === 'load')
          return res.end(JSON.stringify({ config: (await prior(film))?.config ?? film.visual?.paperWear }));
        if (action === 'preview') {
          const data = await generate(film, settings, true);
          res.setHeader('Content-Type', 'image/webp');
          return res.end(data);
        }
        if (action !== 'save') throw Error('未知操作');
        res.end(JSON.stringify(await generate(film, settings)));
      } catch (e) {
        res.writeHead(400);
        res.end(JSON.stringify({ error: e.message }));
      } finally {
        busy = false;
      }
    })
    .listen(4198, '127.0.0.1', () => console.log('本地封套校样 ' + origin + '/perception/paper/'));
}
if (require.main === module) {
  if (process.argv.includes('--serve')) serve();
  else build();
}
