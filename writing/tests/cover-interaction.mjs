import assert from 'node:assert/strict'
import { host } from './host.mjs'
import { parsePost } from '../src/post.js'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'cover-interaction-'))
console.log('Evidence', out)
const content =
  '---\ntitle: 我还是仍然有许多话想说\ndescription: 风吹过草地。\ndate: 2026-11-20\ncard_style: fullscreen\ncover:\n  image: /media/posts/post-7d858953-0106-47f9-976e-0acc9f96418c.jpeg\n---\n正文保持。\n'
const { b, p, git, errors } = await host({
  root: process.env.COVER_SITE || '../static',
  content,
  file: 'test',
  hasTouch: true,
  dark: true,
})
const dlg = p.locator('dialog.cv-studio'),
  btn = (name) => p.getByRole('button', { name, exact: true }),
  field = (name) => dlg.getByLabel(name, { exact: true }),
  frame = dlg.frameLocator('iframe')
const dialogs = []
p.setDefaultTimeout(5500)
p.on('dialog', (d) => {
  dialogs.push(d.message())
  d.accept()
})
const open = async () => {
  await btn('文章设置').click()
  await btn('封面与标题').click()
  await btn(git.received.length ? '继续编辑' : '编辑全屏封面').click()
  await frame.locator('[data-layer=heading]').waitFor()
  await p.waitForTimeout(300)
}
try {
  await open()
  await btn('草地 · 左下标题').click()
  await p.screenshot({ path: out + '/editor-dark.png' })
  const pos = async () => Number(await field('X').inputValue())
  const start = await pos()
  await dlg.locator('.cv-stage').focus()
  await p.keyboard.press('ArrowRight')
  await p.keyboard.press('Shift+ArrowRight')
  assert.ok(Math.abs((await pos()) - start - 11) < 0.01)
  await p.keyboard.press('Control+z')
  assert.ok(Math.abs((await pos()) - start - 1) < 0.01)
  await p.keyboard.press('Control+Shift+z')
  assert.ok(Math.abs((await pos()) - start - 11) < 0.01)
  await p.keyboard.press('Control+d')
  assert.equal(await dlg.locator('.cv-stack>div').count(), 6)
  await p.keyboard.press('Delete')
  assert.equal(await dlg.locator('.cv-stack>div').count(), 5)
  await btn('主标题').click()
  await btn('日期').click({ modifiers: ['Shift'] })
  await btn('组合').click()
  await btn('解组').click()
  await btn('主标题').click()
  await btn('竖排').click()
  assert.equal(
    await frame.locator('[data-layer=heading]').evaluate((el) => getComputedStyle(el).writingMode),
    'vertical-rl',
  )
  await btn('竖排').click()
  await btn('文字').click()
  await field('封面文案').fill('第一个字\n\n天气 ☀️')
  await field('封面文案').press('Control+Home')
  await field('封面文案').press('Shift+ArrowRight')
  await field('选区字号').fill('58')
  await frame.locator('span[style*="58px"]').first().waitFor()
  await field('封面文案').focus()
  await field('封面文案').evaluate((el) =>
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', isComposing: true, bubbles: true })),
  )
  assert.equal(await dlg.locator('.cv-stack>div').count(), 6)
  await p.keyboard.press('Control+s')
  await p.waitForTimeout(700)
  assert.equal(git.received.length, 0)
  await p.reload()
  await p.getByText('恢复草稿', {exact:true}).click()
  await open()
  assert.ok(!dialogs.some((s) => s.includes('未应用封面')))
  const prompt = dlg.locator('.cv-flight:not([inert]) .cv-confirm')
  await prompt.getByText('恢复未应用封面？').waitFor()
  await prompt.getByText('继续编辑').click()
  await frame.locator('span[style*="58px"]').first().waitFor()
  await btn('取消').click()
  await prompt.getByText('放弃修改').click()
  await dlg.waitFor({state:'detached'})
  assert.equal(await btn('编辑全屏封面').count(), 1)
  console.log('PASS keys, undo, group, vertical, rich runs, local reload, cancel')
  await btn('编辑全屏封面').click()
  await btn('草地 · 左下标题').click()
  await p.waitForTimeout(350)
  const r = await dlg.locator('[data-id=heading]').boundingBox()
  const cdp = await p.context().newCDPSession(p)
  const x = r.x + 45,
    y = r.y + 40,
    first = await pos()
  for (const [type, dx] of [
    ['touchStart', 0],
    ['touchMove', 30],
    ['touchEnd', 0],
  ]) {
    await cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx, y }],
    })
    await p.waitForTimeout(100)
  }
  console.log('Touch', first, await pos())
  assert.ok((await pos()) > first)
  await dlg.getByText('设计文件与校样', { exact: true }).click()
  const downloading = p.waitForEvent('download', { timeout: 15000 })
  await btn('PNG 静帧').click()
  const download = await downloading
  await download.saveAs(out + '/proof.png')
  assert.ok(fs.statSync(out + '/proof.png').size > 50000)
  console.log('PASS touch and PNG')
  await btn('图片').click()
  await field('选择图片').setInputFiles('../static/images/pwa-192.png')
  await btn('手机').click()
  await field('选择图片').setInputFiles('../static/images/pwa-192.png')
  await p.waitForTimeout(200)
  await btn('应用').click()
  await btn('保存更新').click()
  await p.locator('.cv-clear-host[open] button[type=submit]').click()
  await p.locator('.wa-top output').filter({ hasText: 'GitHub 提交成功' }).waitFor()
  let saved = git.readFile(git.file)
  assert.doesNotMatch(saved, /blob:|__LEVIA_PENDING_MEDIA_|base64,/)
  const post = parsePost(saved)
  const layer = post.data.cover.design.layers.at(-1)
  assert.equal(layer.src, post.data.cover.design.overrides.mobile[layer.id].src)
  assert.equal([...git.files.keys()].filter((k) => k.startsWith('static/media/')).length, 1)
  assert.equal(post.body, parsePost(content).body)
  console.log('PASS nested media in single mock commit')
  for (let i = 0; i < 10; i++) {
    await p.reload()
    await open()
    await btn('应用').click()
    await btn('保存更新').click()
    await p.locator('.cv-clear-host[open] button[type=submit]').click()
    await p.locator('.wa-top output').filter({ hasText: 'GitHub 提交成功' }).waitFor()
    assert.equal(git.readFile(git.file), saved)
  }
  assert.deepEqual(errors, [])
  console.log('PASS 10 identical save and reopen cycles')
} catch (e) {
  console.log(
    'status',
    await dlg
      .locator('header small')
      .textContent({ timeout: 500 })
      .catch(() => ''),
    dialogs.slice(-3),
  )
  await p.screenshot({ path: out + '/failure.png' })
  throw e
} finally {
  await b.close()
}
