import { host } from './host.mjs'
import assert from 'node:assert/strict'
import { parsePost } from '../src/post.js'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'cover-entry-'))
console.log('Evidence', out)
for (const [browser, width, style, dark] of [
  ['chrome', 1440, 'feature', false],
  ['webkit', 390, 'inherit', true],
  ['chrome', 360, 'grid', true],
  ['chrome', 320, 'feature', false],
  ['webkit', 820, 'horizontal', false],
  ['chrome', 1280, 'fullscreen', true],
]) {
  const content = `---
title: 山与风的来信
description: 风从草地的另一头吹来。
date: 2026-12-13T20:58:00+08:00
card_style: ${style}
draft: ${width === 320}
cover:
  image: /media/posts/post-7d858953-0106-47f9-976e-0acc9f96418c.jpeg
---
正文保留。
`
  const { p, b, errors, git } = await host({
    file: 'sample',
    content,
    browser,
    width,
    dark,
    root: process.env.COVER_SITE || '../static',
  })
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const shortcut = btn('封面编辑器')
  const modal = p.locator('.cv-studio')
  const full = style === 'fullscreen' || style === 'inherit'
  try {
    p.setDefaultTimeout(7000)
    p.on('dialog', (dialog) => dialog.accept())
    await p.emulateMedia({ reducedMotion: 'reduce' })
    await shortcut.waitFor()
    await p.screenshot({ path: out + '/' + width + '.png' })
    assert.ok(await shortcut.isVisible())
    assert.ok(await p.locator('.wa-top').evaluate((el) => el.scrollWidth <= el.clientWidth))
    await shortcut.focus()
    await p.keyboard.press('Enter')
    await modal.waitFor()
    await btn(full ? '应用' : '应用并切换全屏').waitFor()
    await btn('取消').click()
    await modal.waitFor({ state: 'detached' })
    assert.equal(git.received.length, 0)
    await p.screenshot({ path: out + '/' + width + '-panel.png' })
    await btn('卡片设计').click()
    assert.equal(
      await p.locator('.wa-card[aria-pressed=true] .wa-sketch').getAttribute('class'),
      'wa-sketch ' + style,
    )
    await shortcut.click()
    await btn(full ? '应用' : '应用并切换全屏').click()
    await btn('继续编辑').waitFor()
    await btn('关闭设置').click()
    await btn(width === 320 ? '保存草稿' : '保存更新').click()
    await p.locator('.cv-clear-host[open] button[type=submit]').click()
    await p.locator('.wa-top output').filter({ hasText: 'GitHub 提交成功' }).waitFor()
    assert.equal(git.received.length, 1)
    const saved = parsePost(git.readFile(git.file)).data
    assert.equal(saved.card_style, full ? style : 'fullscreen')
    assert.ok(saved.cover.design.enabled)
    await shortcut.click()
    await modal.waitFor()
    await btn('取消').click()
    assert.deepEqual(errors, [])
    console.log('PASS', browser, width, style)
  } finally {
    await b.close()
  }
}
