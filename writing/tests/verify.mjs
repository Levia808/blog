import { host } from './host.mjs'
import assert from 'node:assert/strict'
import { parse } from 'yaml'
const split = (text) => {
  const [, front, body] = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/)
  return [parse(front), body]
}
const example = (body = '你好，世界。') =>
  '---\ntitle: 测试文章|副标题<br>第三行\ndate: 2026-12-03T16:00:00+08:00\ndraft: false\n---\n\n' +
  body +
  '\n'
const edit = '.wa .ProseMirror'
const localDrafts = (page) => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('levia-writing-drafts', 1)
  open.onerror = () => reject(open.error)
  open.onsuccess = () => {
    const db = open.result
    const request = db.transaction('drafts', 'readonly').objectStore('drafts').getAll()
    request.onsuccess = () => { db.close(); resolve(request.result) }
    request.onerror = () => { db.close(); reject(request.error) }
  }
}))
const check = async (name, opts, run) => {
  if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return
  const bag = await host(opts)
  const { p, b, errors } = bag
  p.setDefaultTimeout(4000)
  p.on('dialog', (d) => d.accept())
  try {
    await p.locator('.wa-right .primary:enabled').waitFor()
    await run({
      ...bag,
      btn: (n) => p.getByRole('button', { name: n, exact: true }),
      body: p.locator(edit),
    })
    assert.deepEqual(errors, [])
    console.log('PASS', name, b.version())
  } catch (e) {
    console.log(
      'FAIL',
      name,
      e.message.slice(0, 470),
      'feedback:', (await p.locator('.wa-feedback').innerText().catch(() => '')),
      (await p.locator('body').innerText()).slice(-165),
    )
    process.exitCode = 1
  } finally {
    await b.close()
  }
}
const send = async ({ p, git, btn }, action = '保存更新') => {
  const target = btn(action)
  await target.click()
  await p.locator('.cv-clear-host[open] button[type=submit]').click()
  await p.locator('.wa-top output').filter({ hasText: 'GitHub 提交成功' }).waitFor()
  assert.equal(git.received.length, 1)
  const path = [...git.head.tree.keys()].find((k) => k.startsWith('content/posts/'))
  return split(git.readFile(path))
}
await check('frontmatter', { file: 'example', content: example('原文保持\n\n') }, async (bag) => {
  const { p, btn } = bag
  const [, originalBody] = split(example('原文保持\n\n'))
  await btn('文章设置').click()
  await p.locator('.wa-panel textarea').fill('只修改摘要')
  const [data, body] = await send(bag)
  assert.equal(data.description, '只修改摘要')
  assert.equal(body, originalBody)
})
for (const browser of ['chrome', ...(process.env.EDGE ? ['edge'] : []), ...(process.env.FIREFOX ? ['firefox'] : [])]) {
  await check(browser, { browser }, async (bag) => {
    const { p, btn, body, git } = bag
    await p.locator('.wa-title').fill('题目|下一行<br>你好')
    await body.click()
    await body.dispatchEvent('compositionstart', { data: 'zhong' })
    await p.keyboard.insertText('中文abc，。1/2')
    await body.dispatchEvent('compositionend', { data: '中文' })
    await p.keyboard.press('Control+s')
    await p.waitForTimeout(860)
    assert.equal(git.received.length, 0)
    assert.match(await p.locator('.wa output').innerText(), /本地草稿已保存/)
    await btn('切换主题').click()
    await btn('专注模式').click()
    await btn('退出专注').click()
    await btn('源码').click()
    await p.locator('.wa-source .cm-content').waitFor()
    assert.match(await p.locator('.wa-source .cm-content').innerText(), /中文abc/)
    await btn('查找和替换').click()
    await p.locator('.cm-search').waitFor()
    await btn('可视化').click()
    await body.waitFor()
    await btn('文章设置').click()
    await btn('现在').click()
    await p.getByLabel('分类', { exact: true }).fill('摄影，生活')
    await p.keyboard.press('Enter')
    await btn('卡片设计').click()
    for (const card of await p.locator('.wa-card').all()) await card.click()
    await btn('封面与标题').click()
    assert.equal(await p.locator('.fp-live-preview').textContent(), '题目\n下一行\n你好')
    await p.getByLabel('卡片封面图片', { exact: true }).fill('/a.jpg')
    await p.getByLabel('封面视频', { exact: true }).fill('/a.mp4')
    await p.getByLabel('文章顶部底图', { exact: true }).fill('/b.jpg')
    await p.locator('.wa-pair input').first().fill('145')
    await p.locator('.wa-pair input').last().fill('65')
    await p.locator('.wa').getByLabel('标题位置').selectOption('right-bottom')
    await p.locator('.wa').getByLabel('进场动效').selectOption('shuffle')
    await p.locator('.wa').getByLabel('隐藏标题').check()
    await btn('卡片设计').click()
    await p.locator('.wa-card').first().click()
    const [data, text] = await send(bag, '保存草稿')
    assert.equal(data.title, '题目|下一行<br>你好')
    assert.deepEqual(data.categories, ['摄影', '生活'])
    assert.deepEqual(data.tags, [])
    assert.deepEqual(data.cover, { image: '/a.jpg', video: '/a.mp4' })
    assert.equal(data.entry_title_size, 145)
    assert.equal(data.entry_title_opacity, 65)
    assert.equal(data.entry_title_effect, 'shuffle')
    assert.equal(data.entry_hide_title, true)
    assert.equal(data.entry_align, 'right-bottom')
    assert.equal(data.card_style, 'inherit')
    assert.equal(data.background, '/b.jpg')
    assert.equal(data.draft, true)
    assert.equal(text.trim(), '中文abc，。1/2')
  })
}
await check('publish', {}, async (bag) => {
  const { p, body } = bag
  await p.locator('.wa-title').fill('测试发布')
  await body.click()
  await p.keyboard.insertText('待发布正文')
  const [data] = await send(bag, '发布')
  assert.equal(data.draft, false)
})
await check('archive', { file: 'example', content: example() }, async (bag) => {
  const { p, btn } = bag
  await btn('文章设置').click()
  await btn('发布管理').click()
  await p.getByLabel('归档', { exact: true }).check()
  const [data] = await send(bag, '保存归档')
  assert.equal(data.archived, true)
  assert.equal(data.draft, false)
})
await check('restore', { file: 'example', content: example() }, async ({ p, body, git }) => {
  await body.click()
  await p.keyboard.insertText('本地备份')
  await p.waitForTimeout(1100)
  await p.reload()
  await p.getByText('恢复草稿', { exact: true }).click()
  await p.waitForTimeout(1100)
  await p.waitForTimeout(460)
  assert.match(await body.innerText(), /本地备份/)
  assert.equal(git.received.length, 0)
})
await check('keep-declined-draft', { file: 'declined', content: example() }, async ({ p, body }) => {
  await body.click()
  await p.keyboard.insertText('拒绝恢复后仍保留')
  await p.waitForTimeout(1000)
  await p.reload()
  await p.getByText('暂不恢复', { exact: true }).click()
  await body.waitFor()
  assert.doesNotMatch(await body.innerText(), /拒绝恢复后仍保留/)
  assert.match(JSON.stringify(await localDrafts(p)), /拒绝恢复后仍保留/)
  await p.reload()
  await p.getByText('恢复草稿', { exact: true }).click()
  await body.waitFor()
  assert.match(await body.innerText(), /拒绝恢复后仍保留/)
})
await check('keep-stale-draft', { file: 'stale', content: example() }, async ({ p, body, git }) => {
  await body.click()
  await p.keyboard.insertText('远端变化时保留本地内容')
  await p.waitForTimeout(1000)
  git.commit({ 'content/posts/stale.md': example('远端新版本') })
  await p.reload()
  assert.match(await p.locator('.cv-clear-host[open]').innerText(), /较早 GitHub 版本/)
  await p.getByText('恢复草稿', { exact: true }).click()
  await body.waitFor()
  assert.match(await body.innerText(), /远端变化时保留本地内容/)
  assert.match(JSON.stringify(await localDrafts(p)), /远端变化时保留本地内容/)
})
await check('conflict', { file: 'example', content: example() }, async ({ p, git, btn, body }) => {
  await body.click()
  await p.keyboard.insertText('本机')
  git.commit({ 'content/posts/example.md': example('远程修改') })
  await btn('保存更新').click()
  await p.locator('.cv-clear-host[open] button[type=submit]').click()
  await p.waitForTimeout(950)
  assert.equal(git.received.length, 0)
  assert.match(await p.locator('body').innerText(), /冲突|更新|更改|覆盖|仍.*保存/)
})
await check('offline', { file: 'example', content: example() }, async ({ p, git, btn, body }) => {
  await body.click()
  await p.keyboard.insertText('网络中断')
  await p.route('https://api.github.com/**', (r) => r.abort())
  await btn('保存更新').click()
  await p.locator('.cv-clear-host[open] button[type=submit]').click()
  await p.waitForTimeout(1800)
  assert.equal(git.received.length, 0)
  assert.match(await body.innerText(), /网络中断/)
  assert.match(await p.locator('body').innerText(), /未完成|失败|网络|错误/)
})
const media =
  '## 段落\n\n{{< video src="/clip.mp4" poster="/still.jpg" caption="视频" >}}\n\n{{< audio src="/music.mp3" caption="原声" >}}\n\n段落一。'
await check('media', { file: 'media', content: example(media) }, async (bag) => {
  const { p, btn, git } = bag
  assert.equal(await p.locator('.writer-media').count(), 2)
  await p.locator('.writer-media input[aria-label=说明]').last().fill('新的音频说明')
  await p.locator('.writer-media input[aria-label=视频封面]').fill('/updated.png')
  await p.locator('.wa-right input').setInputFiles('../static/images/pwa-180.png')
  await p.locator('.wa-visual img').first().waitFor()
  await btn('文章设置').click()
  await btn('封面与标题').click()
  await p.getByLabel('上传卡片封面图片').setInputFiles('../static/images/pwa-192.png')
  await p.waitForTimeout(630)
  const [data, text] = await send(bag)
  assert.match(data.cover.image, /^\/media\/posts\/.+\.png$/)
  assert.match(text, /!\[图片说明\]\(\/media\/posts\//)
  assert.match(text, /poster="\/updated.png" caption="视频"/)
  assert.match(text, /caption="新的音频说明"/)
  assert.doesNotMatch(text, /blob:|data:image/)
  assert.equal(
    [...git.head.tree.keys()].filter((x) => x.startsWith('static/media/posts/')).length,
    2,
  )
})
await check('server', { file: 'server', content: example() }, async (bag) => {
  const { p, btn, git } = bag
  const popupUrl = await p.locator('#writerServerMedia').getAttribute('data-server-media')
  await p
    .context()
    .route(popupUrl + '**', (r) =>
      r.fulfill({ body: '<p>local mock</p>', contentType: 'text/html' }),
    )
  await p.evaluate(() => {
    window.copies = 0
    window.GitHubMedia.publishServerCopy = async () => {
      window.copies++
      return { url: '/media/media/ecs/preview.png' }
    }
  })
  const popup = p.waitForEvent('popup')
  await btn('服务器媒体').click()
  const tab = await popup
  await tab.waitForLoadState()
  await tab.evaluate(() =>
    window.opener.postMessage(
      {
        type: 'levia:media-picked',
        nonce: new URLSearchParams(location.hash.slice(1)).get('pick'),
        blob: new Blob(['demo'], { type: 'image/png' }),
        name: 'sample',
      },
      'http://127.0.0.1:37802',
    ),
  )
  await p.locator('[data-publish]:visible').waitFor()
  assert.equal(await p.evaluate(() => window.copies), 0)
  await btn('确认公开发布').click()
  await p.locator('dialog [data-copy]:visible').waitFor()
  assert.equal(await p.evaluate(() => window.copies), 1)
  await p.locator('dialog [data-close]').click()
  await p.waitForTimeout(390)
  assert.equal(git.received.length, 0)
  const [, out] = await send(bag)
  assert.match(out, /!\[图片说明\]\(\/media\/media\/ecs\/preview.png\)/)
})
await check('limits', { file: 'size', content: example() }, async ({ p, git }) => {
  await p.locator('.wa-right input').evaluate((input) => {
    const dt = new DataTransfer()
    dt.items.add(new File([new Uint8Array(26214401)], 'big.png', { type: 'image/png' }))
    input.files = dt.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  assert.match(await p.locator('.wa-feedback').innerText(), /25 MiB/)
  await p
    .locator('.wa-right input')
    .setInputFiles({ name: 'bad.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') })
  assert.match(await p.locator('.wa-feedback').innerText(), /SVG/)
  assert.equal(git.received.length, 0)
})
await check(
  'unsupported',
  {
    file: 'custom',
    content: example(
      '<details><summary>详情</summary>保留原文</details>\n\n{{< custom short="code" >}}',
    ),
  },
  async (bag) => {
    const { p, btn } = bag
    await p.locator('.wa-source .cm-content').waitFor()
    await btn('可视化').click()
    assert.match(await p.locator('.wa-feedback').innerText(), /扩展语法/)
    await btn('文章设置').click()
    await p.locator('.wa-panel textarea').fill('测试')
    const [, out] = await send(bag)
    assert.match(out, /<details><summary>详情<\/summary>保留原文<\/details>/)
    assert.match(out, /\{\{< custom short="code" >\}\}/)
  },
)
await check('slash', { file: 'slash', content: example() }, async ({ p, body }) => {
  await body.click()
  await p.keyboard.press('Control+End')
  await p.keyboard.press('Enter')
  await p.keyboard.type('/audio')
  await p.locator('.milkdown-slash-menu[data-show=true]').waitFor()
  await p.keyboard.press('Enter')
  await p.locator('.writer-media input[aria-label=音频地址]').waitFor()
})
await check('font', { file: 'font', content: example() }, async (bag) => {
  const { p, btn } = bag
  const puts = []
  await p.route('https://api.github.com/repos/Levia808/blog/contents/**', (r) => {
    const headers = { 'access-control-allow-origin': '*' }
    if (r.request().method() === 'PUT') {
      puts.push(new URL(r.request().url()).pathname)
      return r.fulfill({ json: {}, headers })
    }
    return r.fulfill({ status: 404, json: {}, headers })
  })
  await p.evaluate(() => localStorage.setItem('blog_gh_publish_token', 'local-test-only'))
  await btn('文章设置').click()
  await btn('封面与标题').click()
  await btn('资源库').click()
  await p.locator('.fp-library-search').fill('Boxing')
  await p.locator('.fp-lib-item').first().click()
  await p.locator('.fp-upload').setInputFiles('../assets/images/AnJingChenYingBiXingShu-2.ttf')
  await p.waitForFunction(() => !document.querySelector('.fp-root').dataset.uploading)
  assert.equal(puts.length, 2)
  const [data] = await send(bag)
  assert.match(data.entry_title_font, /AnJingChenYingBiXingShu-2.ttf$/)
})
await check('body-font', { file: 'body-font', content: example('Font style persists across the whole post.') }, async (bag) => {
  const { p, body, btn } = bag
  const paragraph = body.locator('p').first()
  await paragraph.dblclick({ position: { x: 10, y: 10 } })
  const fontButton = p.getByRole('button', { name: '更改所选文字的字体' })
  await fontButton.waitFor()
  await fontButton.click()
  await p.getByRole('menuitem', { name: '衬线', exact: true }).click()
  assert.equal(await body.locator('[data-article-font="serif"]').textContent(), 'Font')

  const word = await paragraph.evaluate((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let node = walker.nextNode()
    while (node && !node.textContent.includes('style')) node = walker.nextNode()
    const start = node.textContent.indexOf('style')
    const range = document.createRange()
    range.setStart(node, start)
    range.setEnd(node, start + 5)
    const rect = range.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  })
  await p.mouse.dblclick(word.x, word.y)
  await p.getByRole('button', { name: '更改所选文字的字体' }).click()
  await p.getByRole('menuitem', { name: '等宽', exact: true }).click()
  assert.equal(await body.locator('[data-article-font="mono"]').textContent(), 'style')
  await p.keyboard.press('Control+z')
  assert.equal(await body.locator('[data-article-font="mono"]').count(), 0)
  await p.keyboard.press('Control+Shift+z')
  assert.equal(await body.locator('[data-article-font="mono"]').textContent(), 'style')

  await btn('源码').click()
  const source = await p.locator('.wa-source .cm-content').innerText()
  assert.match(source, /<span data-article-font="serif">Font<\/span>/)
  assert.match(source, /<span data-article-font="mono">style<\/span>/)
  await btn('可视化').click()
  assert.equal(await body.locator('[data-article-font="serif"]').textContent(), 'Font')
  assert.equal(await body.locator('[data-article-font="mono"]').textContent(), 'style')
  const [, savedBody] = await send(bag)
  assert.match(savedBody, /<span data-article-font="serif">Font<\/span>/)
  assert.match(savedBody, /<span data-article-font="mono">style<\/span>/)
})
await check('body-font-load', { file: 'body-font-load', content: example('<span data-article-font="serif">中文 Loaded from Markdown</span>') }, async ({ p, body }) => {
  await body.locator('[data-article-font="serif"]').waitFor()
  assert.equal(await body.locator('[data-article-font="serif"]').textContent(), '中文 Loaded from Markdown')
  assert.equal(await p.locator('.wa-source').isVisible(), false)
  const fonts = await p.evaluate(async () => {
    const [sans, serif] = await Promise.all([
      document.fonts.load('400 16px "Noto Sans SC Variable"', '中文测试'),
      document.fonts.load('400 16px "Noto Serif SC Variable"', '中文测试'),
    ])
    return {
      sans: sans.length > 0,
      serif: serif.length > 0,
      files: performance.getEntriesByType('resource').map((item) => new URL(item.name).pathname),
    }
  })
  assert.equal(fonts.sans, true)
  assert.equal(fonts.serif, true)
  assert.ok(fonts.files.some((file) => /noto-sans-sc-.*\.woff2$/.test(file)))
  assert.ok(fonts.files.some((file) => /noto-serif-sc-.*\.woff2$/.test(file)))
})
await check('body-font-common', { file: 'body-font-common', content: example('&#x20;       黑体 宋体 微软雅黑 楷体 English sans English serif') }, async ({ p, body, btn, git }) => {
  const options = [
    ['黑体', '黑体', 'heiti'],
    ['宋体', '宋体', 'songti'],
    ['微软雅黑', '微软雅黑', 'yahei'],
    ['楷体', '楷体', 'kaiti'],
    ['English sans', '英文无衬线 · Arial', 'english-sans'],
    ['English serif', '英文衬线 · Times New Roman', 'english-serif'],
  ]
  const fontButton = p.getByRole('button', { name: '更改所选文字的字体' })
  let checkedIcon = false
  for (const [text, label, key] of options) {
    await body.evaluate((el, selectedText) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      let node
      while ((node = walker.nextNode())) {
        const start = node.textContent.indexOf(selectedText)
        if (start < 0) continue
        const range = document.createRange()
        range.setStart(node, start)
        range.setEnd(node, start + selectedText.length)
        const selection = window.getSelection()
        selection.removeAllRanges()
        selection.addRange(range)
        return
      }
      throw Error('Could not select ' + selectedText)
    }, text)
    await fontButton.waitFor()
    if (!checkedIcon) {
      assert.ok((await fontButton.locator('svg path').count()) >= 4, 'font control should use the Lucide text icon')
      checkedIcon = true
    }
    await fontButton.click()
    await p.getByRole('menuitem', { name: label, exact: true }).click()
    assert.equal(await body.locator(`[data-article-font="${key}"]`).textContent(), text)
    const family = await body.locator(`[data-article-font="${key}"]`).evaluate((el) => getComputedStyle(el).fontFamily)
    assert.ok(family.length > 0, `missing font family for ${key}`)
  }
  await btn('源码').click()
  const source = await p.locator('.wa-source .cm-content').innerText()
  for (const [, , key] of options) assert.match(source, new RegExp(`<span data-article-font="${key}">`))
  await btn('可视化').click()
  const [, savedBody] = await send({ p, body, btn, git })
  for (const [, , key] of options) assert.match(savedBody, new RegExp(`<span data-article-font="${key}">`))
  assert.match(savedBody, /(?:^|\n)&#x20; +<span data-article-font="heiti">/)
  assert.doesNotMatch(savedBody, /^ {4,}<span data-article-font=/m)
})
await check('body-font-marked-load', { file: 'body-font-marked-load', content: example('<span data-article-font="songti">载入宋体标记。</span>') }, async ({ body }) => {
  await body.locator('[data-article-font="songti"]').waitFor()
  assert.equal(await body.locator('[data-article-font="songti"]').textContent(), '载入宋体标记。')
})
await check('body-font-common-mobile', { file: 'body-font-common-mobile', content: example('移动端宋体测试。'), width: 390, height: 844 }, async ({ p, body }) => {
  await body.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el.querySelector('p'))
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  })
  await p.getByRole('button', { name: '更改所选文字的字体' }).click()
  const menu = p.getByRole('menu', { name: '选择正文文字字体' })
  await menu.waitFor()
  const box = await menu.boundingBox()
  assert.ok(box.x >= 0 && box.x + box.width <= 390, `font menu overflowed: ${JSON.stringify(box)}`)
  await menu.getByRole('menuitem', { name: '宋体', exact: true }).click()
  assert.equal(await body.locator('[data-article-font="songti"]').textContent(), '移动端宋体测试。')
})
await check('paste', { file: 'paste', content: example() }, async (bag) => {
  const { p, body } = bag
  await body.click()
  await body.evaluate(async (el) => {
    const dt = new DataTransfer()
    const blob = await (await fetch('/images/pwa-180.png')).blob()
    dt.items.add(new File([blob], 'sample.png', { type: 'image/png' }))
    el.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }),
    )
  })
  await p.locator('.wa-visual img').first().waitFor()
  const [, text] = await send(bag)
  assert.match(text, /\/media\/posts\//)
  assert.doesNotMatch(text, /blob:/)
})
await check('undo', { file: 'undo', content: example() }, async ({ p, body, git, btn }) => {
  await body.click()
  await p.keyboard.press('Control+End')
  await p.keyboard.insertText(' ABC，中文。')
  await p.keyboard.press('Control+z')
  assert.doesNotMatch(await body.innerText(), /ABC/)
  await p.keyboard.press('Control+Shift+z')
  assert.match(await body.innerText(), /ABC/)
  await p.keyboard.press('Control+a')
  await p.keyboard.press('Control+b')
  await p.locator('.wa .ProseMirror strong').first().waitFor()
  await p.keyboard.press('Control+End')
  await p.keyboard.press('Enter')
  await p.keyboard.insertText('中英文混排 abc '.repeat(1500))
  await p.waitForTimeout(420)
  await btn('源码').click()
  await p.locator('.wa-source .cm-content').waitFor()
  await btn('可视化').click()
  await body.waitFor()
  assert.match(await body.innerText(), /中英文混排/)
  assert.equal(git.received.length, 0)
})
await check('drop', { file: 'drop', content: example() }, async (bag) => {
  const { body, p } = bag
  await body.evaluate(async (el) => {
    const dt = new DataTransfer()
    const blob = await (await fetch('/images/pwa-180.png')).blob()
    dt.items.add(new File([blob], 'demo.png', { type: 'image/png' }))
    const box = el.getBoundingClientRect()
    el.dispatchEvent(
      new DragEvent('drop', {
        clientX: box.left + 28,
        clientY: box.top + 9,
        bubbles: true,
        cancelable: true,
        dataTransfer: dt,
      }),
    )
  })
  await p.locator('.wa-visual img').first().waitFor()
  assert.match((await send(bag))[1], /\/media\/posts\//)
})
await check('discard', { file: 'discard', content: example() }, async ({ p, body, git }) => {
  await body.click()
  await p.keyboard.insertText('待放弃的内容')
  await p.waitForTimeout(1080)
  await p.reload()
  await p.getByText('暂不恢复', { exact: true }).click()
  await p.waitForTimeout(1000)
  assert.doesNotMatch(await body.innerText(), /待放弃/)
  assert.equal(git.received.length, 0)
})
await check('source-edit', { file: 'source-edit', content: example() }, async (bag) => {
  const { p, btn, body } = bag
  await btn('源码').click()
  await p.locator('.wa-source .cm-content').click()
  await p.keyboard.press('Control+a')
  await p.keyboard.insertText(
    '## 新标题\n\n段落\n\n- 任务\n\n---\n\n| A | B |\n| --- | --- |\n| a | b |',
  )
  await btn('可视化').click()
  await body.locator('table:visible').first().waitFor()
  assert.match(await body.innerText(), /新标题/)
  const [, out] = await send(bag)
  assert.match(out, /\| A \| B \|/)
})
await check('reject', { file: 'reject', content: example() }, async ({ p, btn, body, git }) => {
  await body.click()
  await p.keyboard.insertText('未成功提交的内容')
  await p.route('https://api.github.com/repos/Levia808/blog/git/refs/heads/main', (route) =>
    route.fulfill({ status: 403, json: { message: 'Mock permission denied' } }),
  )
  await btn('保存更新').click()
  await p.locator('.cv-clear-host[open] button[type=submit]').click()
  await p.waitForTimeout(1200)
  assert.equal(git.received.length, 0)
  assert.match(await body.innerText(), /未成功提交/)
  assert.match(JSON.stringify(await localDrafts(p)), /未成功提交/)
})
await check('post-commit-readback', { file: 'post-commit', content: example() }, async ({ p, git, btn, body }) => {
  await body.click()
  await p.keyboard.insertText('提交成功但旧回读不可用')
  await p.waitForTimeout(1000)
  git.failReadback = true
  await btn('保存更新').click()
  await p.locator('.cv-clear-host[open] button[type=submit]').click()
  await p.locator('.wa-top output').filter({ hasText: 'GitHub 提交成功' }).waitFor()
  assert.equal(git.received.length, 1)
  const article = [...git.head.tree.values()].find((item) => item.path === 'content/posts/post-commit.md')
  assert.ok(article?.sha)
  const drafts = await localDrafts(p)
  assert.ok(drafts.some((draft) => draft.submittedAt && draft.body.includes('提交成功但旧回读不可用')))
})
await check('lost-commit-ack', { file: 'lost-ack', content: example() }, async ({ p, git, btn, body }) => {
  await body.click()
  await p.keyboard.insertText('服务端提交成功但确认响应丢失')
  await p.waitForTimeout(1000)
  git.failRefAck = true
  await btn('保存更新').click()
  await p.locator('.cv-clear-host[open] button[type=submit]').click()
  await p.locator('.wa-top output').filter({ hasText: 'GitHub 提交成功' }).waitFor()
  assert.equal(git.received.length, 1)
  assert.match(git.readFile('content/posts/lost-ack.md'), /服务端提交成功但确认响应丢失/)
})
await check('isolated', { file: 'isolated', content: example() }, async ({ p, body, git }) => {
  await body.click()
  await p.keyboard.insertText('本机草稿')
  await p.waitForTimeout(1120)
  await p.route('**/js/supabase.js', (r) =>
    r.fulfill({
      contentType: 'text/javascript',
      body: 'window.Admin={isAdmin:async()=>true};window.Auth={user:async()=>({id:"another"})}',
    }),
  )
  await p.reload()
  await body.waitFor()
  await p.waitForTimeout(360)
  assert.equal(await p.getByRole('button', { name: '恢复', exact: true }).count(), 0)
  assert.doesNotMatch(await body.innerText(), /本机草稿/)
  assert.equal(git.received.length, 0)
})
await check(
  'motion',
  { width: 390, height: 844, file: 'mobile', content: example() },
  async ({ p, btn }) => {
    await p.emulateMedia({ reducedMotion: 'reduce' })
    await btn('文章设置').click()
    await btn('封面与标题').click()
    await p.locator('.fp-select').waitFor()
    assert.equal(
      await p.locator('.wa-panel').evaluate((el) => getComputedStyle(el).transitionDuration),
      '0s',
    )
    await p.keyboard.press('Escape')
    assert.equal(await p.locator('.wa.settings').count(), 0)
  },
)
await check(
  'indent',
  { file: 'indent', content: example('    const a = 42\n\n正文') },
  async (bag) => {
    const { p, btn } = bag
    await btn('文章设置').click()
    await p.locator('.wa-panel textarea').fill('更新摘要')
    const [, body] = await send(bag)
    assert.match(body, /\n    const a = 42/)
  },
)
await check(
  'paragraph-indent',
  {
    file: 'indent',
    content: example('&#x20;       缩进段落\n\n&#x20;       第二缩进段\n\n正文'),
  },
  async (bag) => {
    const { p, btn, body } = bag
    const paragraph = body.locator('p').first()
    const nested = body.locator('p').nth(1)
    await paragraph.click()
    await paragraph.press('End')
    await p.keyboard.type('已修改')
    await nested.click()
    await nested.press('End')
    await p.keyboard.type('亦可修改')
    await btn('文章设置').click()
    await p.locator('.wa-panel textarea').fill('更新摘要')
    const [, savedBody] = await send(bag)
    assert.match(savedBody, /&#x20;\s+缩进段落已修改/)
    assert.match(savedBody, /&#x20;\s+第二缩进段亦可修改/)
  },
)
