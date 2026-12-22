'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage({ viewport: { width: 1050, height: 710 } });
    const origin = 'http://127.0.0.1:1313';
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    // Hold the second document so a return during loading is deterministic.
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    await page.route('**/scenes/quiet-hillside.*.html', async route => {
      await hold;
      await route.abort();
    });
    await page.goto(origin + '/about/', { waitUntil: 'domcontentloaded' });
    const fruit = page.locator('#apple-scene');
    const hill = page.locator('#hill-scene');
    const next = page.getByRole('button', { name: '下一个场景' });
    const previous = page.getByRole('button', { name: '上一个场景' });
    await page.waitForFunction(() => document.querySelector('#apple').modelIsVisible);
    assert.equal(await hill.locator('iframe').count(), 0);
    const idle = page.locator('.scene-controls:not([aria-busy])');
    const nav = page.locator('#siteHeader');
    const navShown = () => page.waitForFunction(() => document.querySelector('#siteHeader').getBoundingClientRect().top === 0);
    const navHidden = () => page.waitForFunction(() => document.querySelector('#siteHeader').getBoundingClientRect().bottom <= 0);
    await navShown();
    for (const scene of [fruit, hill]) {
      await next.click();
      await scene.evaluate(async el => {
        while (!el.getAnimations().some(a => a.currentTime > 65)) {
          await new Promise(requestAnimationFrame);
        }
      });
      await previous.evaluate(button => button.click());
      await idle.waitFor();
      assert.ok(await fruit.isVisible());
      assert.equal(await hill.locator('iframe').count(), 0);
    }
    await next.evaluate(button => { button.click(); button.click(); });
    assert.ok(await fruit.isVisible());
    assert.ok(await hill.isHidden());
    await hill.locator('.hill-loader').waitFor({ state: 'visible' });
    assert.ok(await fruit.isHidden());
    await hill.locator('iframe').waitFor({ state: 'attached' });
    await navHidden();
    const bounds = await hill.boundingBox();
    assert.equal(bounds.y, 0);
    await page.mouse.move(230, 5);
    await page.waitForFunction(() => {
      const rect = document.querySelector('#siteHeader').getBoundingClientRect();
      return rect.top < -2 && rect.bottom > 10;
    });
    await page.mouse.move(230, 190);
    await navHidden();
    await page.mouse.move(230, 5);
    await navShown();
    await page.mouse.move(230, 190);
    await page.waitForFunction(() => document.querySelector('#siteHeader').getBoundingClientRect().top < -5);
    await page.mouse.move(230, 4);
    await navShown();
    assert.deepEqual(await hill.boundingBox(), bounds);
    await page.mouse.move(230, 200);
    await navHidden();
    await nav.locator('.nf-logo').focus();
    await navShown();
    await previous.click();
    await idle.waitFor();
    await navShown();
    release();
    assert.equal(await hill.locator('iframe').count(), 0);
    await page.waitForFunction(() => document.querySelector('#apple').modelIsVisible);
    await page.locator('.apple-preview').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.scene-controls [role=status]').textContent(), '红苹果');
    assert.equal(await page.evaluate(() => document.scrollingElement.scrollWidth), 1050);
  } finally {
    await browser.close();
  }
})();
