'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block', reducedMotion: 'reduce' });
    const origin = 'http://127.0.0.1:1313';
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    await page.goto(origin + '/about/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('#apple')?.modelIsVisible);
    assert.equal(await page.locator('.article-page, .site-footer').count(), 0);
    const apple = page.locator('#apple');
    const start = await apple.evaluate(el => el.getCameraOrbit().theta);
    await apple.click();
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(t => document.querySelector('#apple').getCameraOrbit().theta !== t, start);
    await page.keyboard.press('Home');
    await page.waitForFunction(t => document.querySelector('#apple').getCameraOrbit().theta === t, start);
    assert.equal(await page.evaluate(() => document.scrollingElement.scrollHeight), page.viewportSize().height);
  } finally {
    await browser.close();
  }
})();
