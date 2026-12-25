const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const root = path.join(__dirname, '..')
const context = vm.createContext({ TextDecoder, TextEncoder })
vm.runInContext(fs.readFileSync(path.join(root, 'static/js/admin-documents.js'), 'utf8'), context)
const { article, documentFields } = context.AdminDocuments

test('change one front matter field and preserve comments, Unicode, CRLF, BOM and body', () => {
  const source =
    '\ufeff---\r\ntitle: "影像：阅读"\r\ndraft: false # 草稿\r\ncover:\r\n  draft: false\r\n---\r\ndraft: false\r\n'
  const doc = article(source)
  assert.equal(doc.change('draft', true), source.replace('draft: false', 'draft: true'))
  assert.equal(doc.change('archived', true), source.replace('title:', 'archived: true\r\ntitle:'))
  assert.equal(doc.change('draft', false), source)
  assert.throws(() => doc.change('title', false))
})
test('reject missing, incomplete, ambiguous or invalid front matter', () => {
  for (const source of [
    '正文',
    '---\ntitle: 文章\n',
    '---\ntitle: 文章\ndraft: "false"\n---\n',
    '---\ntitle: 文章\ndraft: true\ndraft: false\n---\n',
    '---\ndate: 2026\n---\n',
    '---\ntitle: [\n---\n',
  ]) {
    assert.throws(() => article(source))
  }
})
test('all repository articles and settings parse without changing original bytes', () => {
  const posts = path.join(root, 'content/posts')
  for (const file of fs.readdirSync(posts).filter((n) => n.endsWith('.md') && n !== '_index.md')) {
    const original = fs.readFileSync(path.join(posts, file), 'utf8')
    const parsed = article(original)
    assert.equal(article(parsed.change('archived', !parsed.archived)).archived, !parsed.archived)
    assert.equal(
      original.split(/\r?\n---\r?\n/).at(-1),
      parsed
        .change('draft', !parsed.draft)
        .split(/\r?\n---\r?\n/)
        .at(-1),
    )
  }
  for (const name of ['welcome', 'player', 'cards', 'site']) {
    const original = fs.readFileSync(path.join(root, 'data', name + '.yaml'), 'utf8')
    assert.equal(documentFields(original).update({}), original)
  }
})
test('Chinese config edits keep unknown fields and validate round trip', () => {
  const source = 'typewriterText: "旧文本" # note\ntypeSpeed: 50\nshapeSize: 1.2\n'
  const text = '新文案：\n"第二行"'
  const updated = documentFields(source).update({ typewriterText: text })
  assert.equal(documentFields(updated).get('typewriterText'), text)
  assert.equal(updated, source.replace('"旧文本"', JSON.stringify(text)))
  assert.throws(() => documentFields(source).update({ typeSpeed: NaN }))
  assert.throws(() => documentFields('title: |\n  旧标题\n').update({ title: '新标题' }))
})

test('merge repeated tags without rewriting the body or touching other terms', () => {
  const source = '---\ntitle: 一篇文章\ntags:\n  - 摄影\n  - 影像\ncategories: [日常]\n---\n摄影'
  const updated = article(source).rename('tags', '摄影', '影像')
  assert.equal(JSON.stringify(article(updated).tags), '["影像"]')
  assert.equal(updated, '---\ntitle: 一篇文章\ntags:\n  ["影像"]\ncategories: [日常]\n---\n摄影')
  assert.throws(() => article(source).rename('categories', '摄影', '其他'))
  assert.throws(() => article(source.replace('  - 摄影', '  - 摄影 # 注释')).rename('tags', '摄影', '其他'))
})
