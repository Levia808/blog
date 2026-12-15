'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { check, blank, verify, protect, structure, uid } = require('./schema.cjs');
class Store {
  constructor(directory, fixtures = false) {
    fs.mkdirSync(directory, { mode: 0o700, recursive: true });
    check(!(fs.statSync(directory).mode & 0o077), '私有数据目录需为 0700');
    this.media = path.join(directory, 'media');
    this.fixtures = fixtures;
    const db = (this.db = new DatabaseSync(path.join(directory, 'studio.sqlite')));
    db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;
      CREATE TABLE IF NOT EXISTS records (kind TEXT,key TEXT,value TEXT NOT NULL,PRIMARY KEY(kind,key));
      CREATE TABLE IF NOT EXISTS revisions (film TEXT,n INTEGER,stamp TEXT,reason TEXT,doc TEXT,PRIMARY KEY(film,n));`);
    this.read = db.prepare('SELECT value FROM records WHERE kind=? AND key=?');
    this.write = db.prepare('INSERT OR REPLACE INTO records VALUES(?,?,?)');
    this.list = db.prepare('SELECT value FROM records WHERE kind=? ORDER BY rowid DESC');
  }
  get(kind, key) {
    const row = this.read.get(kind, key);
    return row && JSON.parse(row.value);
  }
  set(kind, key, value) {
    this.write.run(kind, key, JSON.stringify(value));
    return value;
  }
  all(kind) {
    return this.list.all(kind).map((r) => JSON.parse(r.value));
  }
  draft(id) {
    const row = this.db.prepare('SELECT n,doc FROM revisions WHERE film=? ORDER BY n DESC LIMIT 1').get(id);
    if (row) return { rev: row.n, doc: JSON.parse(row.doc) };
    const file = path.join(this.media, 'proof.json');
    const seed = this.fixtures && fs.existsSync(file) && JSON.parse(fs.readFileSync(file));
    return { rev: 0, doc: seed?.filmId === id ? verify(seed, id) : blank(id) };
  }
  save(id, rev, doc, reason = '手动保存', human = true) {
    verify(doc, id);
    const previous = this.draft(id);
    check(previous.rev === rev, '草稿版本冲突，请保留本地内容并重新加载', 409);
    if (human) protect(previous.doc, doc);
    this.db
      .prepare('INSERT INTO revisions VALUES(?,?,?,?,?)')
      .run(id, rev + 1, new Date().toISOString(), reason, JSON.stringify(doc));
    return { rev: rev + 1, doc };
  }
  history(id) {
    return this.db.prepare('SELECT n,stamp,reason FROM revisions WHERE film=? ORDER BY n DESC').all(id);
  }
  version(id, n) {
    const row = this.db.prepare('SELECT doc FROM revisions WHERE film=? AND n=?').get(id, n);
    check(row, '找不到快照');
    return JSON.parse(row.doc);
  }
  template(id, name) {
    check(typeof name === 'string' && name.trim() && name.length <= 100, '请输入模板名称');
    const version = 1 + this.all('template').filter((t) => t.name === name).length;
    const key = uid();
    return this.set('template', key, { key, name, revision: version, ...structure(this.draft(id).doc) });
  }
  notes() {
    return this.all('private').flatMap((n) => n.text.split(/\n+/).filter(Boolean));
  }
  relevant(film, theme) {
    const words = [film.title, film.originalTitle, ...film.director, ...theme.split(/[，,、\s]+/)].filter(
      (v) => v?.length > 1,
    );
    const segment = new Intl.Segmenter('zh', { granularity: 'word' });
    const parts = (t) =>
      new Set(
        [...segment.segment(t.toLowerCase())]
          .filter((w) => w.isWordLike && w.segment.length > 1)
          .map((w) => w.segment),
      );
    const terms = parts(words.join(' '));
    return this.all('private')
      .filter((n) => n.allow)
      .flatMap((n) =>
        n.text
          .split(/\n+/)
          .filter(Boolean)
          .map((text) => {
            const tokens = parts(text + ' ' + n.tags);
            const hits = [...terms].filter((x) => tokens.has(x)).length;
            const score = hits / Math.sqrt(1 + tokens.size) + (n.filmId === film.id ? 0.3 : 0);
            return { score, text: text.slice(0, 280) };
          }),
      )
      .filter((v) => v.score > 0.12)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((v) => v.text);
  }
  references(hash) {
    check(/^[a-f0-9]{64}$/.test(hash), '无效媒体哈希');
    return this.db
      .prepare(
        'SELECT count(*) n FROM (SELECT doc FROM revisions UNION ALL SELECT value FROM records) WHERE instr(doc,?)>0',
      )
      .get(hash).n;
  }
}
module.exports = Store;
