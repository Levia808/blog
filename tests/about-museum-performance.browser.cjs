// Sample completed 3D renders, not display refresh or the independent precipitation canvas.
'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const origin = process.env.ABOUT_ORIGIN || 'http://127.0.0.1:1313';
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 850 } });
    await page.goto(origin + '/about/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('#apple')?.modelIsVisible);
    const previous = page.getByRole('button', { name: '上一个场景' });
    await previous.click();
    await page.locator('#blossom-scene[data-state="ready"]:not([inert])').waitFor();
    await previous.click();
    await page.locator('.scene-controls[data-museum]:not([aria-busy])').waitFor({ timeout: 120000 });
    const frame = page.frames().find(f => f.url().includes('aureum-museum.'));
    const button = name => frame.getByRole('button', { name, exact: true });
    const sample = async label => {
      const result = await frame.locator('canvas.scene').evaluate(async canvas => {
        const read = () => JSON.parse(canvas.dataset.stats);
        const start = performance.now(), first = read().frame;
        await new Promise(resolve => setTimeout(resolve, 4000));
        const stats = read();
        return { fps: (stats.frame - first) * 1000 / (performance.now() - start),
          resolution: [canvas.width, canvas.height], rain: stats.rain, snow: stats.snow };
      });
      // GPU and refresh rates vary. Fail on a stalled render, report actual throughput.
      assert.ok(result.fps > 0);
      console.log(label, result);
      return result;
    };
    await button('自动环绕').click();
    await sample('orbit');
    await button('天气').click();
    await button('大雨').click();
    assert.ok((await sample('rain')).rain > .1);
    await button('雪天').click();
    assert.ok((await sample('snow')).snow > .01);
    await button('关闭').click();
    await button('设置').click();
    await button('画质').click();
    await button('高').click();
    await frame.waitForFunction(() => {
      const canvas = document.querySelector('canvas.scene');
      return canvas.width === innerWidth && JSON.parse(canvas.dataset.stats).quality === 3;
    });
    await button('画质').click();
    await button('自动').click();
    await button('关闭').click();
    await page.getByRole('button', { name: '下一个场景' }).click();
    await page.locator('.scene-controls:not([aria-busy])').waitFor();
    assert.equal(await page.locator('#museum-scene iframe').count(), 0);
  } finally {
    await browser.close();
  }
})();
