'use strict';
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  const site = process.env.BLOG_ORIGIN || 'http://127.0.0.1:1313';
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    for (const mobile of [false, true]) {
      const page = await browser.newPage({
        viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 768 },
        isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce', serviceWorkers: 'block'
      });
      await page.route('**/*', route => new URL(route.request().url()).origin === site ? route.continue() : route.abort());
      const response = await page.goto(site + '/missing/404-test/');
      assert.equal(response.status(), 404);
      await page.getByRole('heading', { name: '404' }).waitFor();
      assert.equal(await page.locator('a').count(), 1);
      assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth && document.body.scrollHeight <= innerHeight));

      if (mobile) {
        const session = await page.context().newCDPSession(page);
        for (const x of [20, 80, 140, 200]) {
          await session.send('Input.dispatchTouchEvent', {
            type: x === 20 ? 'touchStart' : 'touchMove', touchPoints: [{ x, y: 100 }]
          });
        }
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await page.mouse.move(20, 100);
        await page.mouse.move(200, 100, { steps: 4 });
      }
      assert.ok(await page.locator('canvas').evaluate(canvas =>
        canvas.getContext('2d').getImageData(110, 98, 1, 4).data.some(Boolean)));
      const home = page.getByRole('link', { name: /back to homepage/i });
      if (mobile) await home.tap();
      else {
        await page.keyboard.press('Tab');
        assert.ok(await home.evaluate(el => el.matches(':focus-visible')));
        await page.keyboard.press('Enter');
      }
      await page.waitForURL(site + '/', { waitUntil: 'commit' });
      await page.close();
    }
    console.log('404 desktop and mobile checks passed');
  } finally {
    await browser.close();
  }
})();
