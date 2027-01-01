import { host } from './host.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const dir = process.env.COVER_EVIDENCE,
  content = fs.readFileSync(dir + '/content/posts/fixture.md', 'utf8')
for (const browser of ['chrome', 'webkit']) {
  const { p, b, errors } = await host({ root: dir + '/site', file: 'fixture', content, browser })
  try {
    p.setDefaultTimeout(5000)
    const btn = (name) => p.getByRole('button', { name, exact: true })
    await btn('文章设置').click()
    await btn('封面与标题').click()
    await btn('继续编辑').click()
    const d = p.locator('dialog.cv-studio')
    const angle = d.getByLabel('旋转', { exact: true })
    await angle.waitFor()
    await p.waitForTimeout(300)
    await d.getByText('参考线与避让').click()
    const marks = d.locator('.cv-aids > i:not(.cv-snap)')
    const options = d.locator('.cv-presets button')
    assert.equal(await options.count(), 12)
    for (const [i, count] of [2, 4, 4, 6, 10, 14, 3, 5, 11, 2, 3, 5].entries()) {
      await options.nth(i).click()
      assert.equal(await marks.count(), count)
      await options.nth(i).click()
      assert.equal(await marks.count(), 0)
    }
    await btn('4 栏').click()
    await btn('12 栏').click()
    await btn('3 行').click()
    assert.equal(await marks.count(), 13)
    await btn('清除参考线').click()
    assert.equal(await marks.count(), 0)
    await btn('黄金分割').focus()
    await p.keyboard.press('Enter')
    assert.equal(await marks.count(), 4)
    await p.screenshot({ path: dir + '/' + browser + '-presets.png' })
    await d.getByLabel('预览状态').selectOption('compare')
    await d.locator('.cv-views iframe').nth(1).waitFor()
    assert.equal(await marks.count(), 0)
    await d.getByLabel('预览状态').selectOption('edit')
    await marks.first().waitFor()
    const ratio = (Math.sqrt(5) - 1) / 2
    for (const scale of [0.25, 0.5, 1, 2]) {
      await d.getByLabel('缩放', { exact: true }).selectOption(String(scale))
      await p.waitForTimeout(150)
      if (scale === 2) {
        await d.locator('.cv-stage').focus()
        await p.keyboard.down('Space')
        await p.mouse.move(400, 235)
        await p.mouse.down()
        await p.mouse.move(600, 235, { steps: 5 })
        await p.mouse.up()
        await p.keyboard.up('Space')
        await p.waitForTimeout(130)
      }
      const r = await d.locator('.moveable-rotation-control').first().boundingBox()
      const x = r.x + r.width / 2,
        y = r.y + r.height / 2
      await p.mouse.move(x, y)
      await p.mouse.down()
      await p.mouse.move(x + 25, y + 4, { steps: 5 })
      await p.mouse.up()
      const a = +(await angle.inputValue())
      console.log(browser, scale, 'rotation', a)
      assert.ok(a > 0)
      await btn('撤销').click()
      await btn('吸附').click()
      await p.waitForTimeout(150)
      const el = d.locator('[data-id=heading]'),
        rect = await el.boundingBox(),
        area = await d.locator('.cv-plane').boundingBox()
      const delta = area.x + area.width * ratio - rect.x - rect.width
      await p.mouse.move(rect.x + rect.width - 30, rect.y + 30)
      await p.mouse.down()
      await p.mouse.move(rect.x + rect.width - 30 + delta + 1, rect.y + 30, { steps: 6 })
      await p.mouse.up()
      const next = await el.boundingBox()
      console.log(
        browser,
        scale,
        'snap error',
        Math.abs(next.x + next.width - area.x - area.width * ratio) / scale,
      )
      assert.ok(Math.abs(next.x + next.width - area.x - area.width * ratio) / scale <= 1)
      await btn('撤销').click()
      await btn('吸附').click()
    }
    await p.setViewportSize({ width: 390, height: 844 })
    await btn('图层').click()
    await btn('黄金分割').scrollIntoViewIfNeeded()
    const panel = d.locator('.cv-presets')
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await p.screenshot({ path: dir + '/' + browser + '-mobile-presets.png' })
    await btn('黄金分割').click()
    assert.equal(await marks.count(), 0)
    assert.deepEqual(errors, [])
  } finally {
    await b.close()
  }
}
