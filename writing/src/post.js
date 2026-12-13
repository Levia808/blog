import { parse, stringify } from 'yaml'

export function parsePost(source) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source)
  if (!match) throw new Error('文章缺少有效的 YAML Front Matter。')
  const data = parse(match[1])
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw new Error('文章元数据格式无效。')
  return { data, body: source.slice(match[0].length) }
}

export function serializePost(data, body) {
  const frontMatter = { ...data }
  delete frontMatter.body
  if (frontMatter.cover && frontMatter.cover.video === '') {
    frontMatter.cover = { ...frontMatter.cover }
    delete frontMatter.cover.video
  }
  return `---\n${stringify(frontMatter, { lineWidth: 0 })}---\n${body}`
}

export function defaultPost(schema, date = new Date()) {
  const data = {}
  for (const [name, field] of Object.entries(schema)) {
    if (name === 'body') continue
    if (name === 'cover') {
      data.cover = { image: '', video: '' }
      continue
    }
    if (field.default !== undefined) data[name] = field.default
    else if (field.widget === 'list') data[name] = []
    else if (field.widget === 'boolean') data[name] = false
  }
  if (!data.date) {
    const pad = (n) => String(n).padStart(2, '0')
    const offset = -date.getTimezoneOffset()
    const absolute = Math.abs(offset)
    data.date = `${new Date(date.getTime() + offset * 60000).toISOString().slice(0, 19)}${offset < 0 ? '-' : '+'}${pad(Math.floor(absolute / 60))}:${pad(absolute % 60)}`
  }
  if (!Array.isArray(data.tags)) data.tags = []
  if (!Array.isArray(data.categories)) data.categories = []
  return data
}

export function articlePath(data, existing = []) {
  const date = new Date(data.date || Date.now())
  if (!Number.isFinite(date.getTime())) throw new Error('请填写有效的发布日期。')
  const prefix = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  const slug = String(data.title || '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64) || `post-${Math.random().toString(36).slice(2, 8)}`
  const paths = new Set(existing.map((item) => item.path))
  let candidate = `content/posts/${prefix}-${slug}.md`
  let suffix = 2
  while (paths.has(candidate)) candidate = `content/posts/${prefix}-${slug}-${suffix++}.md`
  return candidate
}
