import assert from 'node:assert/strict'
import { host } from './host.mjs'
for (const browser of ['chrome', 'webkit']) {
  const { p, b, errors } = await host({
    file: 'sample',
    content:
      '---\ntitle: 山与风的来信\ndescription: 风从草地的另一头吹来。\ndate: 2026-12-13\ncard_style: fullscreen\n---\n正文。\n',
    browser,
    root: process.env.COVER_SITE || '../static',
  })
  const btn = (n) => p.getByRole('button', { name: n, exact: true })
  const d = p.locator('.cv-studio')
  const el = (id) => d.locator('.cv-proxy[data-id="' + id + '"]')
  async function click(id, down = false) {
    const r = await el(id).boundingBox()
    await p.mouse.move(r.x + r.width * 0.4, r.y + r.height * 0.56)
    await p.mouse.down()
    if (!down) await p.mouse.up()
  }
  async function check(id) {
    const state = await d.evaluate((d, id) => {
      const rect = (selector) => d.querySelector(selector)?.getBoundingClientRect()
      const target = rect('.cv-proxy[data-id="' + id + '"]')
      const nw = rect('.moveable-control.moveable-nw')
      const se = rect('.moveable-control.moveable-se')
      return {
        selection: [...d.querySelectorAll('[data-selected=true]')].map((e) => e.dataset.layerRow),
        outline: d.querySelector('.cv-proxy[data-active=true]')?.dataset.id,
        handles: d.querySelectorAll('.moveable-control.moveable-direction').length,
        error:
          target && nw?.width && se?.width
            ? Math.max(
                Math.abs(target.left - nw.x - nw.width / 2),
                Math.abs(target.top - nw.y - nw.height / 2),
                Math.abs(target.right - se.x - se.width / 2),
                Math.abs(target.bottom - se.y - se.height / 2),
              )
            : null,
      }
    }, id)
    assert.deepEqual(state.selection, [id])
    assert.equal(state.outline, id)
    assert.equal(state.handles, 8)
    assert.ok(state.error !== null && state.error < 1, JSON.stringify(state))
  }
  try {
    p.setDefaultTimeout(5500)
    p.on('dialog', (d) => d.accept())
    await btn('封面编辑器').click()
    await btn('草地 · 左下标题').click()
    await el('heading').waitFor()
    await p.waitForTimeout(350)
    for (let i = 0; i < 60; i++) {
      const id = ['date', 'heading', 'quote'][i % 3]
      await click(id)
      await check(id)
    }
    console.log('PASS', browser, '60 consecutive clicks and handle bounds')
    await btn('主标题').click()
    await btn('日期').click({ modifiers: ['Shift'] })
    await click('quote')
    await check('quote')
    await btn('主标题').click()
    await btn('复制').click()
    await btn('撤销').click()
    await check('heading')
    await btn('重做').click()
    await check(await d.locator('[data-selected=true]').getAttribute('data-layer-row'))
    await btn('撤销').click()
    const date = await el('date').boundingBox()
    await click('date', true)
    await p.mouse.move(date.x + date.width * 0.4 + 15, date.y + date.height * 0.56)
    await p.mouse.up()
    await btn('撤销').click()
    await check('date')
    await click('heading')
    await click('date', true)
    await p.keyboard.down('v')
    await el('date').waitFor({ state: 'detached' })
    await p.mouse.up()
    await p.keyboard.up('v')
    await el('date').waitFor()
    await click('heading')
    await check('heading')
    await click('quote')
    await check('quote')
    await btn('背景与素材').click()
    await btn('结束构图').click()
    await d.locator('.cv-locked-outline[data-id=background]').waitFor()
    await click('date')
    await check('date')
    await btn('矩形').click()
    const shape = await d.locator('[data-selected=true]').getAttribute('data-layer-row')
    await el(shape).dblclick()
    await check(shape)
    assert.deepEqual(errors, [])
    console.log('PASS', browser, 'group hit testing, undo/redo, interrupted preview, crop, shape')
  } finally {
    await b.close()
  }
}
