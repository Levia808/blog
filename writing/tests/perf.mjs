import fs from 'node:fs'
import { host } from './host.mjs'
const results = []
const classic = fs.readFileSync('../static/admin-cms/index.html','utf8').includes('editor=classic')
if (!classic) console.warn('旧 Sveltia 入口已移除，只测现有工作台。')
for (const size of [1000, 10000, 50000, 'media']) {
  const paragraph =
    '冬天的风穿过海岸，吹动码头上停靠的船。天色暗下来的时候，岸边的灯从远到近逐盏亮起。'.repeat(3)
  const media =
    '![海面](/images/pwa-180.png)\n\n{{< audio src="/sample.mp3" >}}\n\n{{< video src="/sample.mp4" poster="/images/pwa-180.png" >}}'
  const body =
    size === 'media'
      ? Array(10).fill(media).join('\n\n')
      : Array.from(
          { length: Math.ceil(size / paragraph.length) },
          (_, i) => (i % 6 ? '' : '## 第 ' + (i + 1) + ' 节\n\n') + paragraph,
        )
          .join('\n\n')
          .slice(0, size)
  const content =
    '---\ntitle: 冬日海岸\ndate: 2026-11-30T07:00:00+08:00\ndraft: false\n---\n\n' + body + '\n'
  for (const legacy of classic ? [true, false] : [false]) {
    const { p, b, requests } = await host({ legacy, file: 'bench', content })
    try {
      p.setDefaultTimeout(10000)
      const selector = legacy ? '[data-key-path=body] [contenteditable=true]' : '.wa .ProseMirror'
      if (legacy) {
        await p.locator('[data-key-path=title]').waitFor()
        await p.mouse.move(620, 660)
        for (let i = 0; i < 7 && !(await p.locator(selector).count()); i++) {
          await p.mouse.wheel(0, 1600)
          await p.waitForTimeout(75)
        }
      }
      const target = p.locator(selector).first()
      await target.waitFor()
      await p.waitForFunction(
        (s) =>
          document.querySelector(s).textContent.length > 1 ||
          document.querySelector(s + ' img, ' + s + ' video'),
        selector,
        { timeout: 3000 },
      )
      const init = Math.round(await p.evaluate(() => performance.now()))
      await p.waitForTimeout(300)
      const loaded = Math.round(requests.reduce((a, f) => a + (f[2] || 0), 0) / 1024)
      const mem = await p.context().newCDPSession(p)
      await mem.send('HeapProfiler.collectGarbage')
      const mb = Math.round(((await mem.send('Runtime.getHeapUsage')).usedSize / 1048576) * 10) / 10
      await target.focus()
      await p.keyboard.press('Control+End')
      const timings = []
      for (let i = 0; i < 12; i++) {
        const t = await p.evaluate(() => performance.now())
        await p.keyboard.insertText('测')
        timings.push(
          await p.evaluate(
            (start) =>
              new Promise((r) => requestAnimationFrame(() => r(performance.now() - start))),
            t,
          ),
        )
      }
      timings.sort((a, b) => a - b)
      const scroll = await target.evaluate(async (el) => {
        let parent = el
        while (parent.parentElement && !/(auto|scroll)/.test(getComputedStyle(parent).overflowY))
          parent = parent.parentElement
        const times = []
        for (let i = 0; i < 32; i++) {
          parent.scrollTop = (1 - i / 31) * (parent.scrollHeight - parent.clientHeight)
          times.push(await new Promise((r) => requestAnimationFrame(r)))
        }
        return Math.round(31000 / (times.at(-1) - times[0]))
      })
      let switchMs, pointerToEnd
      if (!legacy) {
        const t = await p.evaluate(() => {
          document.addEventListener(
            'pointerdown',
            () => {
              window.started = performance.now()
            },
            { once: true, capture: true },
          )
          return performance.now()
        })
        await p.locator('.wa-top [aria-label=文章设置]').click()
        await p.locator('.wa-panel').waitFor()
        switchMs = Math.round(
          await p.evaluate(async (t) => {
            await Promise.all(
              document
                .querySelector('.wa-panel')
                .getAnimations()
                .map((a) => a.finished),
            )
            return performance.now() - t
          }, t),
        )
        pointerToEnd = Math.round(await p.evaluate(() => performance.now() - window.started))
      }
      const row = {
        size,
        legacy,
        init,
        loaded,
        mb,
        frame: Math.round(timings[6] * 10) / 10,
        worst: Math.round(timings.at(-1)),
        scroll,
        switchMs,
        pointerToEnd,
      }
      console.log(JSON.stringify(row))
      results.push(row)
    } finally {
      await b.close()
    }
  }
}
fs.writeFileSync(process.env.PERF_REPORT || 'report/performance.json', JSON.stringify(results, null, 2) + '\n')
