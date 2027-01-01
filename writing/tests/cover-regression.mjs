import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { host } from './host.mjs'
import { magazine } from '../src/cover/design.js'
import { serializePost } from '../src/post.js'
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cover-check-'))
const root = dir + '/site'
const contentDir = dir + '/content'
fs.mkdirSync(contentDir + '/posts', { recursive: true })
fs.copyFileSync('../content/archives.md', contentDir + '/archives.md')
const build = () =>
  execFileSync('hugo', ['--minify', '--destination', root, '--contentDir', contentDir], { cwd: '..' })
const rows = ['fullscreen', 'inherit', 'feature', 'grid', 'horizontal', 'fullscreen']
const content = rows.map((card_style, i) => {
  const title = '我还是仍然有许多话想说',
    design = magazine({ title })
  if (i === 5) design.version = 99
  if (i === 0) {
    design.layers[2].opacity = 0
    design.layers[2].effect = 'reveal'
  }
  return serializePost(
    {
      title,
      card_style,
      background: '/images/pwa-192.png',
      date: `2026-11-0${8 - i}`,
      cover: { image: '/images/pwa-512.png', design, ...(i < 2 ? { video: '/missing.mp4' } : {}) },
    },
    '正文。\n',
  )
})
for (const [i, text] of content.entries()) fs.writeFileSync(contentDir + '/posts/p' + i + '.md', text)
build()
const html = (name) => fs.readFileSync(root + '/' + name + 'index.html', 'utf8')
assert.deepEqual(
  [...html('').matchAll(/data-variant="(fullscreen|feature|horizontal|grid)"/g)].map((m) => m[1]),
  ['fullscreen', 'fullscreen', 'feature', 'grid', 'horizontal', 'fullscreen'],
)
assert.equal(html('').match(/data-cover-v1=/g)?.length, 2)
for (const name of ['archives/', 'posts/', 'posts/p0/'])
  assert.ok(!html(name).includes('data-cover-v1='))
assert.ok(html('posts/p0/').includes('pwa-192.png'))
console.log('PASS card types, enabled, inherit, unknown version, list, archives, detail background')
const { p, b, errors } = await host({ file: 'p5', content: content[5], root })
p.setDefaultTimeout(6000)
try {
  await p.getByRole('button', { name: '文章设置' }).click()
  await p.getByRole('button', { name: '封面与标题', exact: true }).click()
  await p.getByText('封面设计版本未知', { exact: false }).waitFor()
  const url = 'http://127.0.0.1:37802/'
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await p.goto(url, { waitUntil: 'domcontentloaded' })
  const card = p.locator('article[data-cover-v1]').first()
  await card.locator('[data-layer=heading]').waitFor({ state: 'attached' })
  assert.equal(
    await card.locator('[data-layer=heading]').evaluate((el) => getComputedStyle(el).opacity),
    '0',
  )
  assert.equal(await card.locator('video').getAttribute('src'), null)
  assert.equal(
    await card
      .locator('.cv-content')
      .first()
      .evaluate((el) => getComputedStyle(el).animationName),
    'none',
  )
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.waitForTimeout(1200)
  await card.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'center' }))
  await p.waitForFunction(() => document.querySelector('[data-cover-v1] video')?.error)
  await card.locator('img').evaluate((el) => el.decode())
  assert.equal(await card.locator('img').evaluate((el) => getComputedStyle(el).visibility), 'visible')
  await card.locator('a').focus()
  await p.keyboard.press('Tab')
  assert.equal(await p.evaluate(() => document.activeElement.getAttribute('href')), '/posts/p1/')
  console.log('PASS unknown version read-only, zero opacity, reduced motion, failed video, Tab')
  await p.route('**/js/cover-home.js', (r) => r.abort())
  await p.reload({ waitUntil: 'domcontentloaded' })
  assert.equal(await card.locator('.cv-fallback img').count(), 1)
  assert.equal(await card.locator('a').getAttribute('href'), '/posts/p0/')
  assert.equal(await card.locator('h2').count(), 1)
  assert.deepEqual(errors, [])
  console.log('PASS static fallback without cover script')
} finally {
  await b.close()
}
