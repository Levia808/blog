'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const site = process.env.ABOUT_ORIGIN || 'http://127.0.0.1:1313';
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN,
    args: process.env.USE_VULKAN ? ['--use-angle=vulkan', '--enable-features=Vulkan', '--enable-gpu'] : [] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 },
      hasTouch: true, isMobile: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await page.route('**/*', route => new URL(route.request().url()).origin === site ? route.continue() : route.abort());
    await page.goto(site + '/about/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('#apple').modelIsVisible);
    const session = await page.context().newCDPSession(page);
    const scenes = await page.locator('.about-scene').evaluateAll(nodes => nodes.map(n => n.id));
    for (const [index, id] of scenes.entries()) {
      if (index) {
        await page.locator('[data-direction="1"]').tap();
        await page.locator('#' + id + '[data-state="ready"]:not([inert])').waitFor({ timeout: 125000 });
      }
      const frame = index ? await page.locator('#' + id + ' iframe').elementHandle().then(el => el.contentFrame()) : page.mainFrame();
      await frame.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const camera = await frame.evaluate(() => {
        const surface = document.elementFromPoint(195, 390);
        if (!surface.matches('#apple,canvas')) throw Error('Missing interaction surface: ' + surface.tagName);
        window.inputs = { moves: 0, pinch: false, cancels: 0, nativeDown: 0 };
        surface.addEventListener('touchmove', e => { if (e.touches.length === 2) inputs.pinch = true; });
        surface.addEventListener('pointermove', e => { if (e.pointerType === 'touch') inputs.moves++; });
        surface.addEventListener('pointercancel', () => inputs.cancels++);
        surface.addEventListener('mousedown', () => inputs.nativeDown++);
        return {
          action: getComputedStyle(surface).touchAction,
          overscroll: getComputedStyle(document.documentElement).overscrollBehavior,
          native: ['gesturestart', 'gesturechange', 'gestureend', 'dragstart', 'selectstart'].filter(type =>
            surface.dispatchEvent(new Event(type, { bubbles: true, cancelable: true })))
        };
      });
      assert.deepEqual(camera, { action: 'none', overscroll: 'none', native: [] });
      const orbit = () => page.locator('#apple').evaluate(el => el.getCameraOrbit().theta);
      const before = index ? null : await orbit();
      // Route through Chromium's gesture recognizer so it hit-tests the active sandbox.
      await session.send('Input.synthesizeScrollGesture', {
        x: 155, y: 390, xDistance: 95, yDistance: 15, gestureSourceType: 'touch'
      });
      assert.ok(await frame.evaluate(() => inputs.moves > 0));
      if (!index) assert.notEqual(await orbit(), before);
      if (!index) {
        const target = () => page.locator('#apple').evaluate(el => {
          const { x, y, z } = el.getCameraTarget();
          return [x, y, z];
        });
        const pan = async (dx, dy) => {
          for (const [type, x, y] of [['touchStart', 0, 0], ['touchMove', dx, dy]]) {
            await session.send('Input.dispatchTouchEvent', {
              type,
              touchPoints: [150, 230].map((base, id) => ({ x: base + x, y: 390 + y, id })),
            });
          }
        };
        const endPan = () => session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        const start = await target();
        await pan(50, 0);
        await frame.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert.deepEqual(await target(), start, 'horizontal touch pan should leave the camera target in place');
        await endPan();
        // Model-viewer can re-anchor depth along the sight line after release.
        await frame.evaluate(() => document.querySelector('#apple').jumpCameraToGoal());
        await frame.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const verticalStart = await target();
        await pan(0, 50);
        await page.waitForFunction(start => {
          const { x, y, z } = document.querySelector('#apple').getCameraTarget();
          return Math.hypot(x - start[0], y - start[1], z - start[2]) > 0.001;
        }, verticalStart);
        await endPan();
      }
      await session.send('Input.synthesizePinchGesture', {
        x: 195, y: 390, scaleFactor: 1.4, gestureSourceType: 'touch'
      });
      await page.mouse.move(195, 390);
      await page.mouse.down({ button: 'right' });
      await page.mouse.move(240, 420, { steps: 4 });
      await page.mouse.up({ button: 'right' });
      const events = await frame.evaluate(() => inputs);
      assert.ok(events.pinch);
      assert.equal(events.cancels, 0);
      assert.equal(events.nativeDown, 0);
      assert.ok(await page.locator('blog-context #main').isHidden());
      assert.deepEqual(await page.evaluate(() => [scrollX, scrollY, visualViewport.scale]), [0, 0, 1]);
      console.log('PASS', id, events);
    }
  } finally {
    await browser.close();
  }
})();
