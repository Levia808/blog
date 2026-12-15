'use strict';
// Offline, recoverable housekeeping for the private derivative cache only.
// Public images have their own copies. No article or public file is modified.
const fs = require('node:fs');
const path = require('node:path');
const { check } = require('./schema.cjs');
const Store = require('./store.cjs');
function quarantine(directory, root, move = false) {
  check(fs.existsSync(path.join(directory, 'studio.sqlite')), '请选择已有的私有资料库');
  const db = new Store(directory);
  const sources = ['content', 'data', 'assets/film-journal'].map((p) => path.join(root, p));
  check(
    sources.slice(0, 2).every((p) => fs.existsSync(p)),
    '缺少正文或影片数据，不能安全检查引用',
  );
  const active = new Set();
  function scan(file) {
    if (!fs.existsSync(file)) return;
    const info = fs.lstatSync(file);
    check(!info.isSymbolicLink(), '无法扫描符号链接，请人工核验');
    if (info.isDirectory()) {
      for (const entry of fs.readdirSync(file)) scan(path.join(file, entry));
    } else if (/\.(md|markdown|html|json|yaml|yml|toml|txt)$/i.test(file)) {
      for (const h of fs.readFileSync(file, 'utf8').match(/[a-f\d]{64}/g) || []) active.add(h);
    }
  }
  try {
    sources.forEach(scan);
    scan(path.join(db.media, 'proof.json'));
    const results = [];
    for (const hash of fs.readdirSync(db.media)) {
      if (!/^[0-9a-f]{64}$/.test(hash) || active.has(hash) || db.references(hash)) continue;
      const folder = path.join(db.media, hash);
      const info = fs.lstatSync(folder);
      if (!info.isDirectory() || Date.now() - info.mtimeMs < 7 * 86400000) continue;
      results.push(hash);
      if (move) {
        const out = path.join(directory, 'quarantine');
        fs.mkdirSync(out, { mode: 0o700, recursive: true });
        fs.renameSync(folder, path.join(out, hash + '-' + Date.now()));
      }
    }
    return results;
  } finally {
    db.db.close();
  }
}
module.exports = quarantine;
if (require.main === module) {
  const [, , directory, root, flag] = process.argv;
  check(directory && root, '需要指定私有目录与当前博客根目录');
  console.log(quarantine(directory, root, flag === '--move'));
}
