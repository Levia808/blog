// Rebuild with "npm run build:admin" in writing/. Use the same parser as the writer.
// Splice just the scalar ranges so unrelated YAML, comments and Markdown stay byte-identical.
import { parseDocument, isMap, isScalar, isSeq } from 'yaml'

export function documentFields(source) {
  const doc = parseDocument(source)
  if (!isMap(doc.contents) || doc.errors.length || doc.warnings.length)
    throw Error('无法解析文件，请核对 YAML 格式后再试。')
  function get(key) {
    const node = doc.get(key, true)
    if (node === undefined) return undefined
    if (!isScalar(node) || node.anchor || !node.range) throw Error('字段格式异常：' + key)
    return node.value
  }
  function update(changes) {
    let text = source
    const edits = []
    const additions = []
    for (const [key, value] of Object.entries(changes)) {
      if (get(key) === value) continue
      const node = doc.get(key, true)
      if (!node) {
        additions.push(key + ': ' + JSON.stringify(value))
        continue
      }
      if (!['PLAIN', 'QUOTE_SINGLE', 'QUOTE_DOUBLE'].includes(node.type)) throw Error('请先核对字段 ' + key)
      edits.push([node.range[0], node.range[1], JSON.stringify(value)])
    }
    for (const [start, end, replacement] of edits.sort((a, b) => b[0] - a[0]))
      text = text.slice(0, start) + replacement + text.slice(end)
    const newline = source.includes('\r\n') ? '\r\n' : '\n'
    if (additions.length) text = additions.join(newline) + newline + text
    const result = documentFields(text)
    for (const [key, value] of Object.entries(changes)) {
      if (result.get(key) !== value) throw Error('修改校验失败：' + key)
    }
    return text
  }
  function terms(key) {
    if (!['tags', 'categories'].includes(key)) throw Error('未知的分类字段')
    const value = doc.get(key, true)
    if (!value) return []
    const entries = isSeq(value) ? value.items : [value]
    if (entries.some((v) => !isScalar(v) || typeof v.value !== 'string')) return []
    return entries.map((v) => v.value)
  }
  function rename(key, from, to) {
    const old = terms(key)
    const node = doc.get(key, true)
    if (
      !old.includes(from) ||
      !to.trim() ||
      node.anchor ||
      node.items?.some((i) => i.anchor || i.comment || i.commentBefore)
    )
      throw Error('分类字段已变化或含注释，请在编辑器核对。')
    const next = [...new Set(old.map((v) => (v === from ? to : v)))]
    const [start, end] = node.range
    const list = JSON.stringify(next)
    const out =
      source.slice(0, start) +
      list +
      source.slice(start, end).slice(source.slice(start, end).trimEnd().length) +
      source.slice(end)
    if (JSON.stringify(documentFields(out).terms(key)) !== list) throw Error('分类保存校验失败')
    return out
  }
  return { get, update, terms, rename }
}

export function article(source) {
  const match = /^(\uFEFF?---[ \t]*\r?\n)([\s\S]*?\r?\n)---[ \t]*(?:\r?\n|$)/.exec(source)
  if (!match) throw Error('找不到文章头部，已停止修改。')
  const fields = documentFields(match[2])
  const title = fields.get('title')
  if (typeof title !== 'string' || !title.trim()) throw Error('文章标题缺失。')
  for (const key of ['draft', 'archived']) {
    if (![true, false, undefined].includes(fields.get(key))) throw Error('文章状态无效：' + key)
  }
  return {
    title,
    tags: fields.terms('tags'),
    categories: fields.terms('categories'),
    rename(key, from, to) {
      return match[1] + fields.rename(key, from, to) + source.slice(match[1].length + match[2].length)
    },
    date: String(fields.get('date') || ''),
    draft: !!fields.get('draft'),
    archived: !!fields.get('archived'),
    slug: fields.get('slug'),
    url: fields.get('url'),
    entryTitleFont: fields.get('entry_title_font'),
    entryTitleFontFile: fields.get('entry_title_font_file'),
    entryTitleFontName: fields.get('entry_title_font_name'),
    change(key, value) {
      if (!['draft', 'archived'].includes(key) || typeof value !== 'boolean') throw Error('未知的文章操作')
      return match[1] + fields.update({ [key]: value }) + source.slice(match[1].length + match[2].length)
    },
  }
}
