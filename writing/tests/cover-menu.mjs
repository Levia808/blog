import { host } from './host.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'levia-menu-'))
console.log('Evidence', dir)
for (const browser of ['chrome', 'webkit']) {
  const { p, b, git, errors } = await host({
    file: 'sample',
    browser,
    dark: browser === 'webkit',
    root: process.env.COVER_SITE || '../static',
    content:
      '---\ntitle: 山与风的来信\ndate: 2026-12-13\ncard_style: fullscreen\ncover:\n  image: /media/posts/post-7d858953-0106-47f9-976e-0acc9f96418c.jpeg\n---\n正文。\n',
  })
  const d = p.locator('dialog.cv-studio')
  const menu = d.getByRole('menu', { name: '图层快捷操作' })
  const cmd = (name) => menu.getByRole('menuitem', { name, exact: true })
  const btn = (name) => d.getByRole('button', { name, exact: true })
  const row = (id) => d.locator('[data-layer-row="' + id + '"]')
  const right = async (el) => {
    const box = await el.boundingBox()
    await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
    await menu.waitFor()
    assert.equal(await p.locator('blog-context #main:visible').count(), 0)
    const r = await menu.boundingBox()
    const { width, height } = p.viewportSize()
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width <= width && r.y + r.height <= height)
  }
  try {
    p.setDefaultTimeout(4000)
    p.on('dialog', (dialog) => dialog.accept())
    await p.getByRole('button', { name: '封面编辑器' }).click()
    await btn('草地 · 左下标题').click()
    await btn('日期').click()
    const heading = d.locator('.cv-proxy[data-id=heading]')
    await right(heading)
    assert.equal(await row('heading').getAttribute('data-selected'), 'true')
    await p.screenshot({ path: dir + '/' + browser + '-text.png' })
    await p.keyboard.press('ArrowDown')
    await p.keyboard.press('Escape')
    await menu.waitFor({ state: 'hidden' })
    assert.ok(await d.isVisible())
    await right(heading)
    await cmd('编辑标题断行').click()
    assert.ok(await d.getByLabel('封面文案').evaluate((el) => el === document.activeElement))
    const native = await d
      .getByLabel('封面文案')
      .evaluate((el) =>
        el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })),
      )
    assert.ok(native)
    await right(row('heading').locator('button').first())
    await cmd('置顶').click()
    assert.equal(
      await d.locator('[data-layer-row]').first().getAttribute('data-layer-row'),
      'heading',
    )
    await btn('撤销').click()
    await right(heading)
    const area = await d.locator('.cv-plane').boundingBox()
    await cmd('中线').click()
    const rect = await heading.boundingBox()
    assert.ok(Math.abs(rect.x + rect.width / 2 - area.x - area.width / 2) < 1)
    await btn('撤销').click()
    await right(heading)
    await cmd('复制图层').click()
    assert.equal(await d.locator('.cv-stack>div').count(), 6)
    await btn('撤销').click()
    await btn('主标题').click()
    await btn('日期').click({ modifiers: ['Shift'] })
    await right(heading)
    assert.equal(await menu.locator('strong').innerText(), '已选 2 个图层')
    await cmd('组合').click()
    await right(row('date').locator('button').first())
    await cmd('解组').click()
    await right(heading)
    await cmd('锁定').click()
    await right(row('heading').locator('button').first())
    assert.equal(await cmd('删除图层').count(), 0)
    await cmd('解锁').click()
    await right(heading)
    await cmd('隐藏').click()
    await right(row('heading').locator('button').first())
    await cmd('显示').click()
    await right(row('background').locator('button').first())
    assert.equal(await cmd('删除图层').count(), 0)
    await cmd('进入构图').click()
    await btn('结束构图').click()
    await btn('图片').click()
    await btn('更多操作').click()
    await cmd('水平翻转').click()
    assert.equal(await btn('水平翻转').getAttribute('aria-pressed'), 'true')
    await btn('撤销').click()
    assert.equal(await btn('水平翻转').getAttribute('aria-pressed'), 'false')
    await btn('删除').click()
    await btn('文字').click()
    await btn('更多操作').click()
    await cmd('删除图层').click()
    assert.equal(await d.locator('.cv-stack>div').count(), 5)
    await row('heading').locator('button').first().focus()
    await p.keyboard.press('Shift+F10')
    await menu.waitFor()
    await btn('日期').click()
    await menu.waitFor({ state: 'hidden' })
    await p.setViewportSize({ width: 390, height: 660 })
    await btn('图层').click()
    await btn('更多操作').click()
    await menu.waitFor()
    const r = await menu.boundingBox()
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width <= 390 && r.y + r.height <= 660)
    await p.screenshot({ path: dir + '/' + browser + '-phone.png' })
    assert.deepEqual(errors, [])
    assert.equal(git.received.length, 0)
    console.log(
      'PASS',
      browser,
      'context, selection, text, group, lock, hide, crop, delete, keys, phone',
    )
  } catch (e) {
    await p.screenshot({ path: dir + '/failure.png' })
    throw e
  } finally {
    await b.close()
  }
}
