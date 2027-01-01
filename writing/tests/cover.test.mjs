import assert from 'node:assert/strict'
import { parsePost, serializePost } from '../src/post.js'
import { validateDesign, crop, device, resolve, textFor } from '../../static/js/cover-model.js'
import { change, original, magazine, template, prune } from '../src/cover/design.js'
const data = {
  title: '我还是仍然有许多话想说',
  entry_hide_title: true,
  entry_title_opacity: 0,
  entry_title_size: 120,
  background: '/photo.jpg',
  tags: ['摄影'],
}
const design = original(data)
assert.equal(design.layers[2].size, 20)
assert.equal(design.layers[2].opacity, 0)
assert.ok(validateDesign(design))
assert.ok(!validateDesign({ ...design, version: 2 }))
for (const v of [
  { angle: Infinity },
  { font: 'not-a-font' },
  { src: 'data:,abc' },
  { src: '//unknown' },
  { unknown: { x: 2 } },
  { fill: 'red' },
  { text: '__LEVIA_PENDING_MEDIA_1__' },
  { stops: [{}] },
  { x: NaN },
  { runs: [{ text: 'aa', nested: {} }] },
])
  assert.ok(!validateDesign(change(design, 'base', { heading: v })))
const d = change(magazine(data), 'mobile', { heading: { opacity: 0, hidden: false, breaks: '' } })
assert.equal(resolve(d, 'mobile')[2].opacity, 0)
assert.equal(resolve(d, 'mobile')[2].hidden, false)
assert.equal(textFor(d.layers[2], { title: '改题' }), '改题')
assert.ok(validateDesign(template(d)))
assert.ok(!JSON.stringify(template(d)).includes('我还是'))
assert.ok(validateDesign(prune(d, d.layers.slice(0, 2))))
let article = { ...data, cover: { image: '/static.png', design: d } }
for (let i = 0; i < 10; i++) article = parsePost(serializePost(article, 'test')).data
assert.deepEqual(article.cover.design, d)
assert.deepEqual([768, 769, 980, 981].map(device), ['mobile', 'tablet', 'tablet', 'base'])
for (const [W, H, I, J] of [
  [1438, 900, 4032, 2222],
  [388, 265.1875, 1024, 2000],
  [360, 800, 2000, 1000],
]) {
  for (const tilt of [-179, -90, -18, 0, 37, 60, 135, 180]) {
    for (const fx of [0, 0.42, 1]) {
      const { x, y, w, h } = crop({ tilt, fx, fy: 1 - fx, tx: 0.6, ty: 0.2, zoom: 1.03 }, W, H, I, J)
      const c = Math.cos((tilt * Math.PI) / 180),
        s = Math.sin((tilt * Math.PI) / 180)
      for (const dx of [-x - w / 2, W - x - w / 2])
        for (const dy of [-y - h / 2, H - y - h / 2]) {
          assert.ok(Math.abs(dx * c + dy * s) <= w / 2 + 0.0001)
          assert.ok(Math.abs(-dx * s + dy * c) <= h / 2 + 0.0001)
        }
    }
  }
}
console.log('PASS cover schema, inheritance, legacy, 10 YAML cycles and rotated image corners')
