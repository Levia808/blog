import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { host } from './host.mjs'
import { parsePost } from '../src/post.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'levia-cover-'))
console.log('Evidence', dir)
const root = dir + '/site',
  contentDir = dir + '/content'
const image = '/media/posts/post-7d858953-0106-47f9-976e-0acc9f96418c.jpeg'
const content = `---
title: 我还是仍然有许多话想说
description: 近来我愈发渴望表达，却愈发失去了表达的能力。
date: 2026-12-13T20:58:00+08:00
card_style: inherit
entry_scramble: false
background: /images/pwa-192.png
cover:
  image: ${image}
---
原文保留。\n`
fs.mkdirSync(contentDir + '/posts', { recursive: true })
function build(md) {
  fs.writeFileSync(contentDir + '/posts/fixture.md', md)
  execFileSync('hugo', ['--minify', '--contentDir', contentDir, '--destination', root], { cwd: '..' })
}
build(content)
const views = [
  [1440, 900],
  [390, 844],
  [1920, 1080],
  [1366, 768],
  [1024, 768],
  [768, 1024],
  [360, 800],
  [767, 900],
  [769, 900],
  [979, 720],
  [980, 720],
  [981, 720],
  [844, 390],
  [699, 800],
  [700, 800],
  [701, 800],
]
async function read(el) {
  await el.ownerDocument.fonts.ready
  const image = el.querySelector('img')
  if (image) await image.decode()
  const r = el.getBoundingClientRect()
  const result = { card: [r.width, r.height] }
  for (const child of el.querySelectorAll('[data-layer],img')) {
    const rect = child.getBoundingClientRect()
    const breaks = []
    for (const span of child.querySelectorAll('.cv-content span')) {
      const range = el.ownerDocument.createRange()
      for (let i = 0; i < span.textContent.length; i++) {
        range.setStart(span.firstChild, i)
        range.setEnd(span.firstChild, i + 1)
        const y = range.getBoundingClientRect().y
        if (breaks.at(-1)?.y !== y) breaks.push({ y, text: '' })
        breaks.at(-1).text += span.textContent[i]
      }
    }
    result[child.dataset.layer || 'image'] = {
      box: [rect.x - r.x, rect.y - r.y, rect.width, rect.height],
      lines: breaks.map((b) => b.text),
    }
  }
  return result
}
const rounded = (x) => Math.round(x * 10000) / 10000
async function run(browser) {
  const movie = browser === 'chrome' && process.env.MOVIE
  const { p, b, git, errors, requests } = await host({
    root,
    file: 'fixture',
    content,
    browser,
    recordVideo: movie ? { dir, size: { width: 1440, height: 900 } } : undefined,
  })
  const video = p.video()
  p.setDefaultTimeout(7000)
  p.on('dialog', (d) => d.accept())
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const dlg = p.locator('.cv-studio')
  const field = (name) => dlg.getByLabel(name, { exact: true })
  const scene = dlg.frameLocator('iframe').locator('.cv-scene')
  const open = async () => {
    await btn('文章设置').click()
    await btn('封面与标题').click()
    await btn(git.received.length ? '继续编辑' : '编辑全屏封面').click()
    await dlg.waitFor()
    await scene.locator('[data-layer=heading]').waitFor()
    await p.waitForTimeout(350)
  }
  const save = async () => {
    await btn('应用').click()
    await btn('保存更新').click()
    await p.locator('.cv-clear-host[open] button[type=submit]').click()
    await p.locator('.wa-top output').filter({ hasText: 'GitHub 提交成功' }).waitFor()
    return git.readFile(git.file)
  }
  try {
    await open()
    await btn('草地 · 左下标题').click()
    await btn('背景与素材').click()
    await field('倍率').fill('1.08')
    await field('焦点 X').fill('0.47')
    await dlg.locator('.cv-stack button').filter({ hasText: '主标题' }).click()
    await field('字号 %').fill('5.8')
    await dlg.getByText('动效', { exact: true }).click()
    await dlg.getByLabel('入场', { exact: true }).selectOption('reveal')
    await p.keyboard.press('Tab')
    await p.waitForTimeout(200)
    const drag = []
    for (const [id, dx, dy] of [
      ['heading', 1, 0],
      ['quote', 1, -1],
      ['date', -1, -1],
      ['heading', -1, 1],
    ]) {
      const el = dlg.locator('[data-id=' + id + ']'),
        r = await el.boundingBox()
      const x = Math.round(r.x + 42),
        y = Math.round(r.y + r.height / 2)
      await p.mouse.move(x, y)
      await p.mouse.down()
      for (let i = 1; i <= 12; i++) {
        await p.mouse.move(x + i * dx, y + i * dy)
        const pos = await el.boundingBox()
        assert.ok(
          Math.abs(pos.x - r.x - i * dx) < 1 && Math.abs(pos.y - r.y - i * dy) < 1,
          id + ' step ' + i,
        )
      }
      await p.mouse.up()
      await btn('撤销').click()
    }
    console.log('PASS switch and drag at 1px increments')
    await btn('主标题').click()

    for (const z of [0.25, 0.5, 1, 2]) {
      await field('缩放').selectOption(String(z))
      await p.waitForTimeout(150)
      const el = dlg.locator('[data-id=heading]')
      const r = await el.boundingBox(),
        area = await dlg.locator('.cv-stage').boundingBox()
      const x = Math.max(r.x + 15, area.x + 60),
        y = Math.max(r.y + 10, area.y + 25)
      await p.keyboard.down('Alt')
      await p.mouse.move(x, y)
      await p.mouse.down()
      await p.mouse.move(x + 12 * z, y - 8 * z, { steps: 5 })
      await p.mouse.up()
      await p.keyboard.up('Alt')
      const rect = await el.boundingBox()
      const diff = [rounded((rect.x - r.x) / z - 12), rounded((rect.y - r.y) / z + 8)]
      console.log(browser, 'move', z, diff)
      assert.ok(diff.every((n) => Math.abs(n) <= 1))
      await btn('撤销').click()
      await p.waitForTimeout(120)
      const handle = await dlg.locator('.moveable-e').first().boundingBox()
      const hx = handle.x + handle.width / 2,
        hy = handle.y + handle.height / 2
      await p.mouse.move(hx, hy)
      await p.mouse.down()
      await p.mouse.move(hx + 20, hy, { steps: 6 })
      await p.mouse.up()
      const increase = (await el.boundingBox()).width - r.width
      console.log(browser, 'resize', z, increase)
      assert.ok(Math.abs(increase - 20) / z <= 1)
      drag.push({ z, diff, resizeError: rounded((increase - 20) / z) })
      await btn('撤销').click()
      await p.waitForTimeout(130)
    }
    await btn('适合窗口').click()
    await field('预览状态').selectOption('enter')
    await p.waitForTimeout(1050)
    await btn('编辑').click()
    await p.keyboard.press('Control+s')
    await p.waitForTimeout(250)
    assert.equal(git.received.length, 0)
    await btn('手机').click()
    await field('字号').fill('27')
    await btn('背景与素材').click()
    await field('焦点 X').fill('.33')
    await btn('桌面').click()
    await dlg.locator('.cv-stack button').filter({ hasText: '主标题' }).click()
    await p.waitForTimeout(350)
    await p.screenshot({ path: dir + '/' + browser + '-studio.png' })
    const md = await save()
    assert.equal(git.received.length, 1)
    const article = parsePost(md)
    assert.equal(article.data.title, parsePost(content).data.title)
    assert.equal(article.body, parsePost(content).body)
    assert.equal(article.data.background, '/images/pwa-192.png')
    assert.equal(article.data.cover.design.overrides.mobile.heading.size, 27)
    assert.equal(article.data.cover.design.overrides.mobile.background.fx, 0.33)
    build(md)
    await p.reload()
    await open()
    await p.waitForTimeout(450)
    if (movie) await p.waitForTimeout(850)
    const expected = {}
    await p.setViewportSize({ width: 2520, height: 1370 })
    await btn('预览').click()
    await btn('实际尺寸').click()
    for (const [width, height] of views) {
      for (const [name, n] of [
        ['视口宽', width],
        ['视口高', height],
      ]) {
        await field(name).fill(String(n))
        await field(name).press('Tab')
      }
      await btn('实际尺寸').click()
      await p.waitForTimeout(145)
      const a = await scene.evaluate(read)
      expected[width] = a
      if ([1440, 390].includes(width)) {
        const r = await dlg.locator('.cv-plane').boundingBox()
        await p.screenshot({
          path: dir + '/' + browser + '-edit-' + width + '.png',
          clip: {
            x: Math.round(r.x),
            y: Math.round(r.y),
            width: Math.floor(r.width),
            height: Math.floor(r.height),
          },
        })
      }
    }
    fs.writeFileSync(dir + '/' + browser + '-expected.json', JSON.stringify(expected, null, 2))
    await p.setViewportSize({ width: 390, height: 844 })
    await btn('编辑').click()
    await btn('手机').click()
    await p.waitForTimeout(200)
    await p.screenshot({ path: dir + '/' + browser + '-narrow.png' })
    await btn('取消').click()
    requests.length = 0
    await p.goto('http://127.0.0.1:37802/', { waitUntil: 'domcontentloaded' })
    const card = p.locator('article[data-cover-v1]')
    await card.locator('[data-layer=heading]').waitFor({ state: 'attached' })
    const rows = []
    await p.waitForTimeout(1400)
    for (const [width, height] of views) {
      await p.setViewportSize({ width, height })
      await card.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
      await p.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => requestAnimationFrame(() => done(true))),
            ),
          ),
      )
      await p.waitForTimeout(240)
      const real = await card.locator('.cv-scene').evaluate(read),
        a = expected[width]
      const errors = { card: real.card.map((n, i) => rounded(n - a.card[i])) }
      for (const k of Object.keys(real).filter((k) => k !== 'card')) {
        errors[k] = real[k].box.map((n, i) => rounded(n - a[k].box[i]))
        assert.deepEqual(real[k].lines, a[k].lines, k + ' lines ' + width)
      }
      const max = Math.max(...Object.values(errors).flat().map(Math.abs))
      console.log(browser, width, real.card, 'max', max)
      rows.push({ width, height, real, errors, max })
      if ([1440, 390].includes(width)) {
        const path = dir + '/' + browser + '-front-' + width + '.png'
        await card.locator('.cv-scene').screenshot({ path, animations: 'disabled' })
        assert.ok(fs.statSync(path).size > 40000, 'incomplete screenshot')
      }
    }
    fs.writeFileSync(dir + '/' + browser + '.json', JSON.stringify({ drag, rows }, null, 2))
    assert.ok(rows.every((r) => r.max <= 1))
    assert.equal(await card.locator('a').count(), 1)
    assert.equal(await card.locator('h2').count(), 1)
    assert.equal(await p.locator('#welcome').count(), 1)
    assert.equal(await p.locator('#latest-posts').count(), 1)
    assert.ok(!requests.some(([u]) => u.includes('writing/chunks')))
    await card.locator('a').focus()
    await p.keyboard.press('Enter')
    await p.waitForURL('**/posts/fixture/')
    assert.deepEqual(errors, [])
    console.log('PASS', browser, b.version())
  } catch (e) {
    await p.screenshot({ path: dir + '/' + browser + '-error.png' }).catch(() => {})
    throw e
  } finally {
    const recording = await video?.path()
    await p.close()
    await b.close()
    if (recording) fs.renameSync(recording, dir + '/cover.webm')
  }
}
for (const browser of process.env.BROWSER ? [process.env.BROWSER] : ['chrome', 'webkit'])
  await run(browser)
