// The fixture isolates network and storage in a new browser context per check.
const { fixture } = require('./admin-workspace.browser.cjs')
const { chromium } = require(require.resolve('playwright', { paths: [__dirname + '/../writing', __dirname] }))
const assert = require('node:assert/strict')
const settle = (page, selector) =>
  page
    .locator(selector)
    .evaluate((el) => Promise.allSettled(el.getAnimations().map((a) => a.finished)).then(() => null))
async function loading(browser) {
  const { page: p, shot, errors, writes } = await fixture(browser, 1440, 'dark')
  await p.waitForSelector('.heat-cells')
  await p.addInitScript(() => {
    window.testLoginGate = new Promise((resolve) => (window.completeLogin = resolve))
  })
  let release
  const blocked = new Promise((resolve) => (release = resolve))
  await p.route('https://api.github.com/**/commits?*', async (route) => {
    await blocked
    await route.fallback()
  })
  await p.clock.install()
  await p.reload()
  await p.waitForSelector('#adminLoading')
  assert.match(await p.textContent('#adminLoadingText'), /验证登录/)
  assert(await p.isHidden('#adminMain'))
  assert(await p.isHidden('#adminLoadRetry'))
  const ball = () => p.getAttribute('#loader-ball', 'd')
  const start = await ball()
  await p.clock.runFor(160)
  assert.notEqual(await ball(), start)
  await shot('login-loading')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await p.waitForFunction(() => document.getElementById('loader-ball').getAttribute('d') === 'M850 -32h0')
  await p.clock.fastForward(8200)
  assert.equal(await ball(), 'M850 -32h0')
  await p.waitForSelector('#adminLoadRetry')
  assert(await p.isHidden('#adminMain'))
  await shot('login-slow')
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.waitForFunction(() => document.getElementById('loader-ball').getAttribute('d') !== 'M850 -32h0')
  await p.evaluate(() => completeLogin())
  await p.waitForSelector('.desk-activity.desk-wait')
  await p.waitForSelector('#continuePost')
  // Measure the card while data is pending, after the route's slide has finished.
  await settle(p, '#deskPages')
  assert(await p.isDisabled('#adminRefreshBtn'))
  const area = () => p.locator('.desk-delivery').boundingBox()
  const before = await area()
  await shot('data-loading')
  release()
  await p.waitForSelector('.heat-cells')
  await p.waitForSelector('#adminRefreshBtn:enabled')
  assert(await p.isHidden('#adminLoading'))
  const stopped = await ball()
  await p.clock.runFor(160)
  assert.equal(await ball(), stopped)
  const after = await area()
  for (const key of ['x', 'y', 'width', 'height'])
    assert(
      Math.abs(before[key] - after[key]) < 1,
      'loading layout moved ' + key + ' ' + JSON.stringify([before, after]),
    )
  assert.deepEqual(errors, [])
  assert.deepEqual(writes, [])
  await p.close()
  console.log('OK delayed login, slow response, reduced motion and stable activity layout')
}
async function resizing(browser) {
  const { page: p, errors, writes, files } = await fixture(browser, 1440, 'light')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await p.waitForSelector('.heat-cells')
  await p.waitForSelector('#continuePost')
  await p.locator('#continueTitle').evaluate((node) => (node.textContent = '一段很长的文章标题'.repeat(24)))
  for (const [width, height] of [
    [2560, 1440],
    [1920, 1080],
    [1366, 650],
    [1101, 620],
    [1024, 768],
    [821, 442],
    [820, 390],
    [631, 445],
    [568, 320],
    [320, 568],
    [1280, 720],
  ]) {
    await p.setViewportSize({ width, height })
    if (width === 821 && (await p.getAttribute('#collapseNav', 'aria-expanded')) === 'false')
      await p.click('#collapseNav')
    const issues = await p.evaluate(async () => {
      await new Promise(requestAnimationFrame)
      const box = (sel) => document.querySelector(sel).getBoundingClientRect()
      const left = box('#deskPages').left
      const main = box('.desk-grid')
      const issues = []
      if (main.right > innerWidth || document.documentElement.scrollWidth > innerWidth)
        issues.push('overflow')
      if (Math.abs(main.left - left) > 1) issues.push('left alignment')
      if (box('#continuePost').right > box('.quick-menu').left) issues.push('title overlap')
      if (
        box('.desk-activity h2').bottom > box('.desk-activity .desk-filters').bottom ||
        box('.desk-activity h2').bottom < box('.desk-activity .desk-filters').top
      )
        issues.push('filter wrap')
      if (innerWidth > 820) {
        const first = box('#adminSidebar [href="#dashboard"]')
        if (Math.abs(first.top + first.height / 2 - box('.work-meta').height / 2) > 1)
          issues.push('navigation alignment')
        if (Math.abs(box('#adminMain').height - innerHeight) > 1) issues.push('frame height')
      }
      return issues
    })
    assert.deepEqual(issues, [], width + 'px ' + issues)
    await p.click('.quick-menu button')
    const menu = await p.locator('.quick-menu .desk-pop').boundingBox()
    assert(menu.x >= 0 && menu.x + menu.width <= width)
    assert(menu.y >= 0 && menu.y + menu.height <= height + 1, width + 'px menu ' + JSON.stringify(menu))
    await p.keyboard.press('Escape')
  }
  for (const path of files.keys())
    if (path.startsWith('content/posts/') && !path.endsWith('blog-4.md')) files.delete(path)
  await p.click('#adminRefreshBtn')
  await p.locator('#adminPostCount').filter({ hasText: /^1$/ }).waitFor()
  assert(await p.isHidden('.desk-draft'))
  assert(await p.isHidden('.desk-recent .desk-filters'))
  assert(await p.isVisible('#cmsNewPost'))
  files.delete('content/posts/blog-4.md')
  await p.click('#adminRefreshBtn')
  await p.locator('#adminPostCount').filter({ hasText: /^0$/ }).waitFor()
  await p.click('#adminSidebar [href="#posts"]')
  await p.waitForSelector('#ghPublishNote')
  assert(await p.isHidden('#postQuery'))
  assert(await p.isHidden('#adminPublishTable'))
  assert.deepEqual(errors, [])
  assert.deepEqual(writes, [])
  await p.close()
  console.log('OK continuous resizing, long title, narrow filters and sparse articles')
}
async function desktop(browser) {
  const { page: p, errors, writes } = await fixture(browser, 1440, 'default')
  const theme = () => p.locator('html').getAttribute('data-theme')
  const wait = () => p.waitForSelector('.heat-cells')
  await wait()
  assert.equal(await theme(), 'dark')
  assert.equal(await p.locator('#adminSidebar .desk-brand, #adminMobileBar .an-logo-sm').count(), 0)
  await p.click('.desk-account')
  await p.keyboard.press('ArrowDown')
  assert(await p.locator('.account-menu a:focus').filter({ hasText: '返回博客' }).isVisible())
  await p.keyboard.press('Escape')
  assert(await p.locator('.desk-account:focus').isVisible())
  await p.evaluate(() => localStorage.setItem('theme', 'dark'))
  await p.click('#themeToggle')
  await p.waitForSelector('html[data-theme=light]')
  assert.equal(await theme(), 'light')
  await p.reload()
  await wait()
  assert.equal(await theme(), 'light')
  assert.equal(await p.evaluate(() => localStorage.getItem('theme')), 'dark')
  await p.evaluate(() => {
    const trigger = document.getElementById('themeToggle')
    trigger.click()
    trigger.click()
    trigger.click()
  })
  await p.waitForSelector('html[data-theme=dark]:not(.desk-theme-switch)')
  await p.focus('.heat-cells')
  await p.keyboard.press('ArrowRight')
  assert.match(await p.textContent('.heat-legend'), /周一 02–04/)
  await p.keyboard.press('ArrowUp')
  assert.match(await p.textContent('#heatReadout'), /周一 02–04/)
  await p.keyboard.press('End')
  await p.keyboard.press('ArrowRight')
  assert.match(await p.textContent('#heatReadout'), /周一 22–24/)
  await p.keyboard.press('Escape')
  assert.equal(await p.locator('.heat-cells .lit').count(), 0)
  await p.evaluate(() => {
    const buttons = document.querySelectorAll('.desk-activity button')
    buttons[0].click()
    requestAnimationFrame(() => buttons[1].click())
  })
  await p.waitForFunction(() => document.querySelector('.desk-summary span').textContent === '60')
  await p.click('.quick-menu button')
  await p.keyboard.press('ArrowDown')
  assert(await p.evaluate(() => document.activeElement.closest('.quick-menu .desk-pop') !== null))
  await p.keyboard.press('Escape')
  assert(await p.evaluate(() => document.activeElement.matches('.quick-menu button')))
  await p.keyboard.press('Control+k')
  await settle(p, '#deskSearch')
  const field = p.locator('#deskSearch input')
  const start = await field.boundingBox()
  assert.equal(await p.locator('#deskResults a[href*="edit="]').count(), 0)
  assert.match(await p.textContent('#deskScope'), /文章标题/)
  assert.doesNotMatch(await p.textContent('#deskScope'), /动态/)
  await field.fill('记录')
  assert.equal(await p.getAttribute('#deskResults [aria-selected=true]', 'href'), '#releases')
  await p.keyboard.press('ArrowDown')
  const choice = await field.getAttribute('aria-activedescendant')
  assert.match(await p.getAttribute('#' + choice, 'href'), /#edit=/)
  assert(await field.evaluate((el) => el === document.activeElement))
  await p.keyboard.type('x')
  assert.equal(await field.inputValue(), '记录x')
  assert.equal(await field.getAttribute('aria-activedescendant'), null)
  assert.match(await p.textContent('#deskSearchStatus'), /没有找到/)
  assert.equal((await field.boundingBox()).y, start.y)
  await p.keyboard.press('Enter')
  assert(await p.isVisible('#deskSearch'))
  await p.fill('#deskSearch input', '文章')
  await p.keyboard.press('Enter')
  await p.waitForSelector('[data-admin-panel=posts]:visible')
  // Change the hash twice within the same in-flight page animation.
  const state = await p.evaluate(async () => {
    const frame = () => new Promise(requestAnimationFrame)
    const el = document.querySelector('#deskPages')
    const go = async (name) => {
      location.hash = name
      await new Promise((resolve) => window.addEventListener('hashchange', resolve, { once: true }))
      await frame()
    }
    await go('comments')
    const first = el.getAnimations()[0]
    await go('users')
    return [first?.playState, el.getAnimations().length]
  })
  assert.deepEqual(state, ['idle', 1])
  await settle(p, '#deskPages')
  assert.equal(await p.locator('.admin-panel:visible').count(), 1)
  assert.equal(await p.getAttribute('#adminSidebar [aria-current]', 'data-admin-section'), 'users')
  assert.equal(await p.textContent('#deskLocation'), '用户与权限')
  await p.evaluate(async () => {
    const btn = document.getElementById('collapseNav')
    for (let i = 0; i < 3; i++) {
      btn.click()
      await new Promise(requestAnimationFrame)
    }
  })
  await settle(p, '#adminPage')
  assert.equal(await p.getAttribute('#collapseNav', 'aria-expanded'), 'false')
  assert.equal((await p.locator('#adminSidebar').boundingBox()).width, 76)
  await p.reload()
  await p.waitForSelector('#adminSidebar [aria-current]')
  assert.equal(await p.getAttribute('#collapseNav', 'aria-expanded'), 'false')
  await p.click('#collapseNav')
  await settle(p, '#adminPage')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await p.click('#adminSidebar [href="#dashboard"]')
  await wait()
  await p.click('.desk-activity button:first-child')
  await p.waitForFunction(() => document.querySelector('.desk-summary span').textContent === '30')
  assert.equal(await p.evaluate(() => document.querySelector('#deskPages').getAnimations().length), 0)
  assert.deepEqual(writes, [])
  assert.deepEqual(errors, [])
  await p.close()
  console.log(
    'OK independent theme, keyboard navigation, interrupted route, sidebar and ticker, reduced motion',
  )
}
async function mobile(browser) {
  const { page: p, writes, errors } = await fixture(browser, 390, 'default')
  await p.waitForSelector('.heat-cells')
  assert.doesNotMatch(await p.getAttribute('meta[name=viewport]', 'content'), /maximum-scale|user-scalable/)
  assert(
    await p.evaluate(() =>
      [document.documentElement, document.body].every((el) =>
        /auto|pinch-zoom|manipulation/.test(getComputedStyle(el).touchAction),
      ),
    ),
  )
  await p.tap('.heat-cells span:nth-child(23)')
  assert.match(await p.textContent('#heatReadout'), /周二 20–22/)
  await p.tap('.heat-cells span:last-child')
  assert.match(await p.textContent('#heatReadout'), /周日 22–24/)
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.tap('#mobileThemeToggle')
  await p.waitForSelector('html[data-theme=light]:not(.desk-theme-switch)')
  assert.equal(await p.getAttribute('html', 'data-theme'), 'light')
  await p.evaluate(async () => {
    const btn = document.getElementById('adminDrawerToggle')
    const drawer = document.getElementById('adminDrawer')
    btn.click()
    await new Promise(requestAnimationFrame)
    drawer.close()
    btn.click()
  })
  await settle(p, '#adminDrawer')
  assert.equal(await p.getAttribute('#adminDrawerToggle', 'aria-expanded'), 'true')
  assert(await p.evaluate(() => document.activeElement.closest('#adminDrawer') !== null))
  await p.keyboard.press('Escape')
  await settle(p, '#adminDrawer')
  assert(await p.isHidden('#adminDrawer'))
  await p.waitForFunction(
    () => document.getElementById('adminDrawerToggle').getAttribute('aria-expanded') === 'false',
  )
  assert.deepEqual(errors, [])
  assert.deepEqual(writes, [])
  await p.evaluate(() => window.scrollTo(0, 280))
  await p.waitForSelector('.desk-scrollbar.shown')
  assert.equal(await p.evaluate(() => getComputedStyle(document.documentElement).scrollbarWidth), 'none')
  await p.close()
  console.log('OK touch theme and interrupted drawer open/close/open')
}
async function scrolling(browser) {
  const { page: p, errors, writes } = await fixture(browser, 1280, 'dark')
  await p.setViewportSize({ width: 1280, height: 620 })
  await p.waitForSelector('.heat-cells')
  const bar = p.locator('.desk-scrollbar')
  const main = p.locator('#adminMain')
  const scrollTop = () => main.evaluate((el) => el.scrollTop)
  assert.equal(await main.evaluate((el) => getComputedStyle(el).scrollbarWidth), 'none')
  await p.mouse.move(570, 410)
  await p.mouse.wheel(0, 84)
  await p.waitForSelector('.desk-scrollbar.shown')
  await p.waitForFunction(() => document.querySelector('#adminMain').scrollTop > 0)
  const before = await scrollTop()
  await settle(p, '.desk-scrollbar')
  const box = await bar.boundingBox()
  assert(box.height > 25 && box.height < 600)
  await p.mouse.move(box.x + 8, box.y + 9)
  await p.mouse.down()
  await p.mouse.move(box.x + 8, box.y + 79, { steps: 5 })
  await p.mouse.up()
  assert((await scrollTop()) > before + 20)
  await p.mouse.move(571, 420)
  await p.waitForFunction(() => getComputedStyle(document.querySelector('.desk-scrollbar')).opacity === '0')
  const nav = p.locator('#adminSidebar nav')
  assert(await nav.evaluate((el) => el.scrollHeight === el.clientHeight))
  await p.setViewportSize({ width: 1280, height: 520 })
  assert(await nav.evaluate((el) => el.scrollHeight > el.clientHeight))
  await p.mouse.move(96, 400)
  await p.mouse.wheel(0, 200)
  await p.waitForFunction(() => document.querySelector('#adminSidebar nav').scrollTop > 0)
  await p.waitForFunction(() => document.querySelector('.desk-scrollbar').getBoundingClientRect().right < 280)
  await p.keyboard.press('Control+k')
  await p.waitForSelector('#deskSearch[open]')
  await p.locator('#deskResults').evaluate((el) => (el.scrollTop = 160))
  await p.waitForSelector('#deskSearch .desk-scrollbar.shown')
  await p.keyboard.press('Escape')
  assert.deepEqual(errors, [])
  assert.deepEqual(writes, [])
  await p.close()
  console.log('OK hidden native scrollbar, wheel, drag, fade, independent sidebar and dialog scroll')
}
;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined })
  try {
    await loading(browser)
    await resizing(browser)
    await desktop(browser)
    await mobile(browser)
    await scrolling(browser)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
