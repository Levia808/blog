'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block', reducedMotion: 'reduce' });
    const origin = process.env.ABOUT_ORIGIN || 'http://127.0.0.1:1313';
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    let resume;
    const hold = new Promise(resolve => { resume = resolve; });
    await page.route('**/apple.glb', async route => {
      await hold;
      await route.continue();
    }, { times: 1 });
    await page.goto(origin + '/about/', { waitUntil: 'domcontentloaded' });
    const preview = page.locator('.apple-preview');
    const tools = page.locator('.scene-tools');
    await preview.locator('svg').waitFor({ state: 'visible' });
    assert.ok(await tools.evaluate(el => el.inert));
    assert.equal(await preview.evaluate(el => el.getAnimations({ subtree: true }).length), 0);
    resume();
    await page.waitForFunction(() => document.querySelector('#apple')?.modelIsVisible);
    await preview.waitFor({ state: 'hidden' });
    assert.ok(await tools.evaluate(el => !el.inert));
    assert.equal(await page.locator('.article-page, .site-footer').count(), 0);
    const apple = page.locator('#apple');
    const start = await apple.evaluate(el => el.getCameraOrbit().theta);
    await apple.click();
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(t => document.querySelector('#apple').getCameraOrbit().theta !== t, start);
    await page.keyboard.press('Home');
    await page.waitForFunction(t => document.querySelector('#apple').getCameraOrbit().theta === t, start);
    const homeTarget = await apple.evaluate(el => el.getCameraTarget().toString());
    const drag = async button => {
      await page.mouse.move(620, 350);
      await page.mouse.down({ button });
      await page.mouse.move(700, 390, { steps: 6 });
      await page.mouse.up({ button });
    };
    await drag('right');
    await page.waitForFunction(target => document.querySelector('#apple').getCameraTarget().toString() !== target, homeTarget);
    assert.equal(await apple.evaluate(el => el.getCameraOrbit().theta), start);
    const moved = await apple.evaluate(el => el.getCameraTarget().toString());
    await drag('left');
    await page.waitForFunction(t => document.querySelector('#apple').getCameraOrbit().theta !== t, start);
    assert.equal(await apple.evaluate(el => el.getCameraTarget().toString()), moved);
    await tools.locator('[data-tool="reset"]').click();
    await page.waitForFunction(target => document.querySelector('#apple').getCameraTarget().toString() === target, homeTarget);
    assert.equal(await apple.evaluate(el => el.getCameraOrbit().theta), start);
    for (const width of [1440, 980, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.mouse.move(width / 2, 450);
      await page.mouse.wheel(0, -2400);
      await page.waitForFunction(w => {
        const el = document.querySelector('#apple');
        const radius = parseFloat(el.minCameraOrbit.split(' ')[2]);
        return el.clientWidth === w && Math.abs(el.getCameraOrbit().radius - radius) < 0.0001;
      }, width);
      const visibleRadius = await apple.evaluate(el => {
        const halfAngle = Math.atan(Math.tan(el.getFieldOfView() * Math.PI / 360) * el.clientWidth / el.clientHeight);
        return el.getCameraOrbit().radius * Math.sin(halfAngle);
      });
      assert.ok(visibleRadius > 0.0504, 'the full apple must fit horizontally at maximum zoom');
    }
    assert.equal(await page.evaluate(() => document.scrollingElement.scrollHeight), page.viewportSize().height);
    await page.route('**/apple.glb', route => route.abort());
    await page.reload({ waitUntil: 'domcontentloaded' });
    await apple.waitFor({ state: 'hidden' });
    await preview.locator('img').waitFor({ state: 'visible' });
    assert.equal(await preview.locator('svg').isVisible(), false);
    assert.ok(await tools.evaluate(el => el.inert));
    await page.route('**/vendor/model-viewer-*.js', route => route.abort());
    await page.reload({ waitUntil: 'domcontentloaded' });
    await apple.waitFor({ state: 'hidden' });
    assert.ok(await tools.evaluate(el => el.inert));
    await page.getByRole('button', { name: '下一个场景' }).waitFor();
  } finally {
    await browser.close();
  }
})();
