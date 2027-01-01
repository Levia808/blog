import { host } from './host.mjs'
import assert from 'node:assert/strict'

for (const [browser, width] of [
  ['chrome', 1440],
  ['webkit', 390],
]) {
  const { p, b, git, errors } = await host({
    browser,
    width,
    root: process.env.COVER_SITE || '../static',
    file: 'confirm',
    content: '---\ntitle: 封面测试\ndate: 2026-12-13\ncard_style: fullscreen\n---\n测试正文。',
  })
  p.setDefaultTimeout(6000)
  p.on('dialog', (d) => {
    if (d.type() !== 'beforeunload') errors.push(d.message())
    d.accept()
  })
  const click = (id) => p.locator('[data-cv-origin="' + id + '"]').click()
  const modal = p.locator('.cv-flight:not([inert]) .cv-confirm')
  const title = p.locator('.cv-stack>div')
  const launch = async () => {
    await p.locator('.wa-cover-shortcut').click()
    await p.locator('.cv-dock').waitFor()
  }
  const escape = () => p.keyboard.press('Escape')
  try {
    await launch()
    await p.waitForTimeout(400)
    const initial = await title.count()
    if (width < 1101) await p.getByRole('button', { name: '图层', exact: true }).click()
    await p.getByRole('button', { name: '文字', exact: true }).click()
    if (width < 1101) await p.getByRole('button', { name: '属性', exact: true }).click()
    assert.equal(await title.count(), initial + 1)
    await p.evaluate(() => {
      const boxes = () =>
        [...document.querySelectorAll('.cv-dock,.cv-dock button')].flatMap((el) => {
          const r = el.getBoundingClientRect()
          return [r.x, r.y, r.width, r.height]
        })
      const start = boxes()
      window.samples = { frames: 0, shift: 0, scales: [] }
      function tick() {
        if (!document.querySelector('.cv-studio')) return
        const now = boxes()
        samples.frames++
        samples.shift = Math.max(samples.shift, ...now.map((n, i) => Math.abs(n - start[i])))
        const card = document.querySelector('.cv-flight:not([inert]) .cv-confirm')
        if (card) samples.scales.push(card.getBoundingClientRect().width / card.offsetWidth)
        requestAnimationFrame(tick)
      }
      tick()
    })
    for (const id of ['clear', 'clear', 'template', 'apply', 'leave', 'clear']) {
      await click(id)
      await p.waitForTimeout(80)
    }
    await modal.getByText('清除设计', { exact: true }).click()
    await p.locator('.cv-notice').waitFor()
    assert.equal(await title.count(), initial)
    await p.getByRole('button', { name: '撤销', exact: true }).click()
    assert.equal(await title.count(), initial + 1)
    await click('save')
    await p.getByText('封面已存本机', { exact: true }).last().waitFor()
    await p.waitForTimeout(500)
    const { shift, frames, scales } = await p.evaluate(() => samples)
    assert.equal(shift, 0)
    assert.ok(scales.some((s) => s > 0.2 && s < 0.95))
    console.log(
      'PASS',
      browser,
      frames,
      'frames, zero dock shift, animated content, clear and undo',
    )
    await p.reload()
    await p.getByText('恢复草稿', { exact: true }).click()
    await launch()
    await modal.getByText('恢复未应用封面？').waitFor()
    await escape()
    await p.locator('.cv-studio').waitFor({ state: 'detached' })
    await p.emulateMedia({ reducedMotion: 'reduce' })
    await launch()
    await modal.getByText('继续编辑').click()
    await p.waitForFunction(
      (n) => document.querySelectorAll('.cv-stack>div').length === n,
      initial + 1,
    )
    await click('template')
    await modal.locator('input').press('Enter')
    await modal.getByRole('alert').waitFor()
    await escape()
    await click('leave')
    await modal.getByText('放弃修改').click()
    await p.locator('.cv-studio').waitFor({ state: 'detached' })
    assert.equal(git.received.length, 0)
    assert.deepEqual(errors, [])
    console.log(
      'PASS',
      browser,
      'dismiss and recover, reduced motion, input validation, no native prompt or remote commit',
    )
  } finally {
    await b.close()
  }
}
