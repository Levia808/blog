import { host } from './host.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const content = `---
title: 潮水退去以后
date: 2026-11-12T13:22:00+08:00
description: 清晨的堤岸，沿着旧渡口走到海边。
card_style: feature
draft: true
entry_title_font: song
entry_title_color: '#ffffff'
entry_title_size: 90
cover:
  image: /images/kaws-companion-kaws-3840x2160-9353.jpg
---

从最后一班夜车下来，天还没有亮。码头边卖早餐的摊子刚刚支好，蒸笼里的热气被风一吹就散了。

## 六点，旧渡口

我在这里等过许多次船。后来跨海大桥通了，渡轮每天只剩下**早晚两班**。沿着候船室往东走，有一条通往海边的小路。

> 潮水退去以后，石阶会多出七级。

### 沿着堤岸走

记得小时候总要数一数，今天也一样。石阶上细细的水线还没有干，一只螃蟹从裂缝里探出头来。

## 岛上的来信

岸边有一家很小的邮局。柜台里放着几张明信片，画的都是这片海。

### 写在明信片上

我选了那张没有船的，把日期写在背面。

## 回程

太阳升起来了。回去的路上，我终于听见了汽笛。
`
fs.mkdirSync('report/screens', { recursive: true })
for (const [width, height, dark, scene] of [
  [1280, 800, false, 'light'],
  [1440, 900, true, 'dark'],
  [1920, 1080, false, 'cover'],
  [2880, 1800, true, 'design'],
  [390, 844, false, 'mobile'],
  [360, 760, true, 'phone'],
  [820, 820, true, 'source'],
]) {
  const { p, b, errors } = await host({ file: 'sample', content, width, height, dark })
  try {
    const btn = (n) => p.getByRole('button', { name: n, exact: true })
    await p.locator('.wa .ProseMirror').waitFor({ timeout: 5000 })
    if (['cover', 'design', 'phone'].includes(scene)) {
      await btn('文章设置').click()
      await btn(scene === 'design' ? '卡片设计' : '封面与标题').click()
      if (scene !== 'design') await p.locator('.fp-live-preview').waitFor()
    }
    if (scene === 'source') {
      await btn('源码').click()
      await p.locator('.wa-source .cm-content').waitFor()
    }
    await p.waitForTimeout(460)
    const metrics = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          '.wa,.wa>main,.wa-panel>section:not([hidden]),.wa-top,.wa>footer',
        ),
      ].map((e) => [e.tagName, e.clientWidth, e.scrollWidth]),
    )
    console.log(scene, JSON.stringify(metrics))
    for (const [name, client, width] of metrics) assert.equal(width, client, scene + ' ' + name)
    await p.screenshot({ path: 'report/screens/' + scene + '.png' })
    assert.deepEqual(errors, [])
  } finally {
    await b.close()
  }
}
