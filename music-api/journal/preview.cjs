'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  http = require('node:http'),
  crypto = require('node:crypto');
const { create } = require('./service.cjs');
process.umask(0o077);
const directory = path.resolve(
  process.argv[2] || path.join(require('node:os').homedir(), '.local/state/levia-film-journal'),
);
const port = Number(process.env.JOURNAL_PORT || 4197);
const preview = crypto.randomBytes(32).toString('hex');
const origin = 'http://127.0.0.1:1313';
const service = create({
  directory,
  port,
  origin,
  preview,
  catalog: path.resolve(__dirname, '../../data/perception-films.json'),
  sources: [],
  images: [],
});
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/api/journal/')) return service.handle(req, res);
  res.writeHead(404);
  res.end();
});
server.listen(port, '127.0.0.1', () => {
  const file = path.join(directory, 'local-login.html');
  fs.writeFileSync(
    file,
    '<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><a href="' +
      origin +
      '/journal/studio.html?film=interstellar#local=' +
      preview +
      '">打开本地影视编辑器</a>',
    { mode: 0o600 },
  );
  console.log('本地校样工作台入口位于 ' + file);
});
