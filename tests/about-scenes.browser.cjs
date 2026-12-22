'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage({ viewport: { width: 1050, height: 710 } });
    const origin = process.env.ABOUT_ORIGIN || 'http://127.0.0.1:1313';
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
    const autumn = page.locator('#autumn-scene');
    const atrium = page.locator('#atrium-scene');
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

    // Extension scripts can raise SecurityError while the sandboxed scene renders normally.
    await page.unroute('**/scenes/quiet-hillside.*.html');
    const storageError = page.waitForEvent('pageerror', {
      predicate: error => error.message.includes('sessionStorage')
    });
    await page.addInitScript(() => {
      if (window !== top) {
        document.addEventListener('DOMContentLoaded', () => { void window.sessionStorage; });
      }
    });
    await next.click();
    await storageError;
    await page.waitForFunction(() => document.querySelector('#hill-scene').dataset.state !== 'loading');
    assert.equal(await hill.getAttribute('data-state'), 'ready');
    const scene = page.frameLocator('#hill-scene iframe');
    await scene.locator('#clockButton').waitFor({ state: 'visible' });
    assert.ok(await scene.locator('body > h1').isHidden());
    await scene.locator('canvas').evaluate(canvas => canvas.dispatchEvent(new Event('webglcontextlost')));
    await hill.locator('.hill-error').waitFor({ state: 'visible' });
    assert.equal(await hill.locator('iframe').count(), 0);

    await next.click();
    await idle.waitFor();
    await navHidden();
    await page.waitForFunction(() => document.querySelector('#autumn-scene').dataset.state !== 'loading');
    assert.equal(await autumn.getAttribute('data-state'), 'ready');
    assert.equal((await autumn.boundingBox()).y, 0);
    assert.equal(await page.locator('.about-scene iframe').count(), 1);
    await page.mouse.move(230, 5);
    await navShown();
    await page.mouse.move(230, 190);
    await navHidden();
    const lake = page.frameLocator('#autumn-scene iframe');
    assert.ok(await lake.locator('main > header').isHidden());
    await lake.locator('#camera').click();
    await lake.locator('#shots').waitFor({ state: 'visible' });
    await next.click();
    await idle.waitFor();
    await navHidden();
    await page.waitForFunction(() => document.querySelector('#atrium-scene').dataset.state !== 'loading');
    assert.equal(await atrium.getAttribute('data-state'), 'ready');
    assert.equal(await page.locator('.about-scene iframe').count(), 1);
    const garden = page.frameLocator('#atrium-scene iframe');
    assert.equal(await garden.locator('body').getAttribute('data-ready'), 'true');
    await garden.locator('#settings').click();
    await garden.locator('#view').selectOption({ index: 1 });
    await garden.locator('#close').click();
    await next.click();
    await idle.waitFor();
    await navShown();
    assert.ok(await fruit.isVisible());
    assert.equal(await page.locator('.about-scene iframe').count(), 0);
    await previous.click();
    await idle.waitFor();
    assert.ok(await atrium.isVisible());
    await navHidden();
  } finally {
    await browser.close();
  }
})();
