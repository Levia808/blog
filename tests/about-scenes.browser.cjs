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
    const flight = page.locator('.scene-flight');
    const veil = flight.locator('.scene-veil');
    const bird = flight.locator('canvas');
    await next.click();
    await page.waitForFunction(() => {
      const opacity = +getComputedStyle(document.querySelector('.scene-veil')).opacity;
      return opacity > .05 && opacity < 1;
    });
    await previous.evaluate(button => button.click());
    await idle.waitFor();
    assert.ok(await fruit.isVisible());
    assert.ok(await flight.isHidden());
    assert.equal(await hill.locator('iframe').count(), 0);

    await next.evaluate(button => { button.click(); button.click(); });
    assert.ok(await fruit.isVisible());
    assert.ok(await hill.isHidden());
    await bird.waitFor({ state: 'visible' });
    await hill.locator('iframe').waitFor({ state: 'attached' });
    assert.ok(await fruit.isHidden());
    assert.equal(await veil.evaluate(el => getComputedStyle(el).opacity), '1');
    assert.ok(await hill.evaluate(el => el.inert));
    assert.deepEqual(await flight.boundingBox(), { x: 0, y: 0, width: 1050, height: 710 });
    // The held request outlasts the entrance and a lap. The same bird must keep flying.
    const positions = await bird.evaluate(async el => {
      const buffer = document.createElement('canvas');
      buffer.width = 105;
      buffer.height = 71;
      const ctx = buffer.getContext('2d', { willReadFrequently: true });
      const samples = [];
      const start = performance.now();
      while (performance.now() - start < 3400) {
        ctx.clearRect(0, 0, 105, 71);
        ctx.drawImage(el, 0, 0, 105, 71);
        const pixels = ctx.getImageData(0, 0, 105, 71).data;
        let x = 0, y = 0, mass = 0;
        for (let i = 0; i < pixels.length / 4; i++) {
          const alpha = pixels[i * 4 + 3];
          x += (i % 105) * alpha;
          y += Math.floor(i / 105) * alpha;
          mass += alpha;
        }
        if (mass) samples.push([x / mass, y / mass, mass]);
        await new Promise(resolve => setTimeout(resolve, 70));
      }
      return samples;
    });
    assert.ok(positions.length > 10);
    assert.ok(positions[0][0] > 65);
    const xs = positions.map(p => p[0]), ys = positions.map(p => p[1]);
    assert.ok(Math.min(...xs) < 40 && Math.max(...xs) > 65);
    assert.ok(Math.max(...ys) - Math.min(...ys) > 10);
    const weights = positions.map(p => p[2]);
    assert.ok(Math.max(...weights) > Math.min(...weights) * 2);
    assert.equal(await veil.evaluate(el => getComputedStyle(el).opacity), '1');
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
    await page.waitForFunction(() => {
      const el = document.querySelector('.scene-veil');
      return el.style.opacity === '0' && +getComputedStyle(el).opacity > 0;
    });
    await idle.waitFor();
    assert.ok(await flight.isHidden());
    assert.equal(await bird.count(), 0);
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
    await idle.waitFor();
    await page.waitForFunction(() => document.querySelector('#hill-scene').dataset.state !== 'loading');
    assert.equal(await hill.getAttribute('data-state'), 'ready');
    const scene = page.frameLocator('#hill-scene iframe');
    await scene.locator('#clockButton').waitFor({ state: 'visible' });
    await page.frames().find(frame => frame.url().includes('quiet-hillside')).waitForFunction(() => !holdingScene);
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
    await page.frames().find(frame => frame.url().includes('autumn-haven')).waitForFunction(() => !holdingScene);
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
    await page.frames().find(frame => frame.url().includes('luminous-atrium')).waitForFunction(() => !holdingScene);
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
