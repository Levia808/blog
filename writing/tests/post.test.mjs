import assert from 'node:assert/strict'
import { articlePath, defaultPost, parsePost, serializePost } from '../src/post.js'
import { packDraft, unpackDraft } from '../src/drafts.js'

const original = [
  '---',
  'title: 标题|副标题',
  'date: 2026-12-13T16:45:00+08:00',
  'draft: false',
  'tags:',
  '  - 测试',
  'cover:',
  '  image: /cover.webp',
  '  video: ""',
  '---',
  '',
  '  首行保留缩进.' + '  ',
  '',
  '末行不加换行',
].join('\n')
const parsed = parsePost(original)
const roundtrip = parsePost(serializePost(parsed.data, parsed.body))
assert.deepEqual(roundtrip.data, { ...parsed.data, cover: { image: '/cover.webp' } })
assert.equal(roundtrip.body, parsed.body)

const schema = {
  title: { widget: 'string' },
  date: { widget: 'datetime' },
  draft: { widget: 'boolean', default: true },
  tags: { widget: 'list' },
  cover: { widget: 'object' },
}
const defaults = defaultPost(schema, new Date('2026-12-13T04:45:00Z'))
assert.equal(defaults.draft, true)
assert.deepEqual(defaults.tags, [])
assert.deepEqual(defaults.cover, { image: '', video: '' })
assert.equal(Date.parse(defaults.date), Date.parse('2026-12-13T04:45:00Z'))
assert.equal(articlePath({ title: 'A useful title', date: '2026-12-13T12:00:00Z' }), 'content/posts/2026-12-13-a-useful-title.md')
assert.equal(articlePath({ title: '标题', date: '2026-12-13T12:00:00Z' }, [{ path: 'content/posts/2026-12-13-post-abc123.md' }]).startsWith('content/posts/2026-12-13-post-'), true)

const file = new File([new Uint8Array([1, 2, 3])], 'cover.png', { type: 'image/png' })
const url = URL.createObjectURL(file)
const draft = packDraft('test', null, { cover: { image: url } }, `![cover](${url})`, new Map([[url, { file, path: 'static/media/posts/cover.png', publicUrl: '/media/posts/cover.png' }]]))
const restored = unpackDraft(draft)
assert.match(restored.data.cover.image, /^blob:/)
assert.match(restored.body, new RegExp(restored.data.cover.image.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
assert.equal(restored.files[0].path, 'static/media/posts/cover.png')
URL.revokeObjectURL(restored.data.cover.image)
URL.revokeObjectURL(url)
console.log('PASS post model and local draft serialization')
