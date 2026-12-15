'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const url = 'http://127.0.0.1:1313/perception/';
const root = '#film-collection';
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    for (const mobile of [false, true]) {
      const page = await browser.newPage({
        viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
        hasTouch: mobile,
        isMobile: mobile,
        serviceWorkers: 'block',
        reducedMotion: mobile ? 'reduce' : 'no-preference',
      });
      page.setDefaultTimeout(7000);
      const errors = [],
        journals = [];
      const client = await page.context().newCDPSession(page);
      await client.send('Performance.enable');
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('request', (r) => {
        if (/journal/.test(r.url())) journals.push(r.url().split('/').at(-1));
      });
      await page.route('**/*', (r) =>
        r.request().url().startsWith('http://127.0.0.1:1313/') ? r.continue() : r.abort(),
      );
      await page.addInitScript(() => {
        window.measure = { cls: 0, long: [] };
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) if (!entry.hadRecentInput) measure.cls += entry.value;
        }).observe({ type: 'layout-shift', buffered: true });
        new PerformanceObserver((list) =>
          measure.long.push(...list.getEntries().map((e) => Math.round(e.duration))),
        ).observe({ type: 'longtask', buffered: true });
      });
      await page.goto(url);
      await page.waitForSelector('.disc-archive:not([data-loading])');
      assert.deepEqual(journals, []);
      await page.click('.collection-switch [data-section=vhs]');
      await page.waitForSelector('[data-active=vhs]:not([data-transitioning])');
      const open = async () => {
        await page.click('[data-film-action=details]:not([data-film-title])');
      };
      await open();
      assert.equal(await page.locator('.journal').count(), 0);
      assert.deepEqual(journals, []);
      await page.click('[data-film-action=close]');
      await page.click('[data-film-action=previous]');
      await page.waitForTimeout(mobile ? 100 : 700);
      await open();
      await page.waitForSelector('.journal');
      const top = () => page.locator(root).evaluate((n) => n.scrollTop);
      if (!mobile) {
        await page.mouse.move(580, 500);
        await page.mouse.wheel(0, 350);
        await page.waitForTimeout(300);
        assert((await top()) > 100);
      } else {
        const touch = async (type, y) =>
          client.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: type === 'touchEnd' ? [] : [{ x: 190, y }],
          });
        await touch('touchStart', 430);
        for (const y of [400, 350, 290, 250, 210]) {
          await touch('touchMove', y);
          await page.waitForTimeout(30);
        }
        await touch('touchEnd');
        await page.waitForTimeout(360);
        assert((await top()) > 100);
      }
      await page.locator('.fj-guide').click();
      await page.waitForSelector('[data-reading]');
      await page.waitForTimeout(1000);
      assert.equal(await page.locator('.collection-switch').isVisible(), false);
      assert.equal(await page.locator('#fj-late details').evaluate((n) => n.open), false);
      assert.equal(
        await page
          .locator('.fj-nav')
          .textContent()
          .then((t) => t.includes('两次交接')),
        false,
      );
      if (mobile) await page.click('.fj-nav summary');
      await page.locator('.fj-nav [href="#fj-orbit"]').click();
      await page.waitForTimeout(1300);
      assert(page.url().includes('?film=interstellar#fj-orbit'));
      assert.equal(await page.locator('.fj-nav [aria-current]').getAttribute('href'), '#fj-orbit');
      await page.reload();
      await page.waitForSelector('.journal');
      await page.waitForTimeout(600);
      assert(
        Math.abs((await page.locator('#fj-orbit').boundingBox()).y - (await page.locator(root).boundingBox()).y) <
          50,
      );
      const gallery = page.locator('#fj-frames [data-still]').first();
      await gallery.scrollIntoViewIfNeeded();
      const before = await top();
      await gallery.click();
      await page.waitForSelector('.fj-viewer[open]');
      const img = page.locator('.fj-viewer img');
      const old = await img.getAttribute('src');
      await page.keyboard.press('ArrowRight');
      assert.notEqual(await img.getAttribute('src'), old);
      await page.click('[data-action=zoom]');
      assert((await img.getAttribute('style')).includes('scale(2)'));
      await page.keyboard.press('Escape');
      await page.waitForSelector('.fj-viewer', { state: 'detached' });
      assert(Math.abs((await top()) - before) < 3);
      await page.click('#fj-late summary');
      assert(await page.locator('#fj-late details').evaluate((n) => n.open));
      await page.locator('.fj-nav [data-back]').click();
      assert.equal(await page.locator('.journal').count(), 0);
      const usage = async () => {
        await client.send('HeapProfiler.collectGarbage');
        return Object.fromEntries(
          (await client.send('Performance.getMetrics')).metrics
            .filter((x) =>
              ['Nodes', 'JSHeapUsedSize', 'ScriptDuration', 'JSEventListeners', 'LayoutDuration'].includes(x.name),
            )
            .map((x) => [x.name, x.value]),
        );
      };
      const start = await usage(),
        times = [];
      for (let i = 0; i < 12; i++) {
        const t = Date.now();
        await open();
        await page.waitForSelector('.journal');
        await page.click('[data-film-action=close]');
        times.push(Date.now() - t);
      }
      const end = await usage();
      assert.equal(journals.filter((k) => k === 'reader.js').length, 2);
      assert.equal(journals.filter((k) => k === '').length, 2);
      assert.equal(await page.locator('.fj-nav').count(), 0);
      await page.click('[data-section=cd]');
      await page.waitForSelector('[data-active=cd]:not([data-transitioning])');
      assert.deepEqual(errors, []);
      console.log({ mobile, start, end, times, measure: await page.evaluate(() => measure), errors });
      await page.close();
    }
    const p = await browser.newPage({ javaScriptEnabled: false });
    await p.goto(url.replace('perception/', 'journal/interstellar/'));
    assert((await p.locator('.journal section').count()) >= 16);
    assert.equal(await p.locator('h1').textContent(), 'Interstellar');
    console.log('静态页面无 JS 正文通过');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
