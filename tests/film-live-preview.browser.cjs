'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const port = Number(process.env.FILM_DEMO_PORT || 4218);
const origin = `http://127.0.0.1:${port}`;
const report = process.env.REPORT;

(async () => {
  assert(
    !process.env.JOURNAL_TMDB_TOKEN && !process.env.JOURNAL_TMDB_API_KEY,
    '此浏览器检查只验证未配置状态，请不要传入 TMDB 凭证。',
  );
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.setDefaultTimeout(12000);
    await page.route('**/*', (route) =>
      route
        .request()
        .url()
        .startsWith(origin + '/')
        ? route.continue()
        : route.abort(),
    );
    await page.goto(origin + '/admin/?settings=tmdb#perception-films');
    const dialog = page.locator('[data-tmdb-settings]');
    await dialog.waitFor();
    const key = dialog.locator('[data-tmdb-key]');
    const token = dialog.locator('[data-tmdb-token]');
    assert.equal(await key.getAttribute('type'), 'password');
    assert.equal(await token.getAttribute('type'), 'password');
    assert.equal(await key.inputValue(), '');
    await key.fill('invalid');
    await dialog.locator('[data-tmdb-save]').click();
    await page.waitForFunction(() => document.querySelector('[data-tmdb-result]').textContent.includes('32'));
    assert.equal(await key.inputValue(), '');
    await dialog.locator('[data-tmdb-only]').check();
    assert(await token.isDisabled());
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await page.locator('[data-tmdb-open]').first().click();
    assert(await token.isEnabled());
    assert.equal(await token.inputValue(), '');
    await dialog.locator('[data-tmdb-close]').click();
    await page.click('[data-film-new]');
    const status = page.locator('[data-provider-status]');
    const testConnection = page.locator('[data-provider-test]');
    await status.waitFor({ state: 'visible' });
    await page.waitForFunction(() =>
      /TMDB 未配置/.test(document.querySelector('[data-provider-status]')?.textContent || ''),
    );
    assert.match(await status.innerText(), /TMDB 未配置/);
    assert.equal(await testConnection.isVisible(), true);
    const before = await (await page.request.get(origin + '/demo-catalog')).text();
    await testConnection.click();
    await page.waitForFunction(() =>
      /未配置.*JOURNAL_TMDB_TOKEN/.test(document.querySelector('[data-provider-status]')?.textContent || ''),
    );
    assert.match(await status.innerText(), /未配置.*JOURNAL_TMDB_TOKEN/);
    const query = page.locator('[data-query]');
    await query.fill('The Truman Show');
    await query.press('Enter');
    await page.waitForSelector('[data-error]:not([hidden])');
    assert.match(await page.locator('[data-error]').innerText(), /未配置 TMDB 服务/);
    assert.equal(await page.locator('#fi-options').isHidden(), true);
    assert.equal(await (await page.request.get(origin + '/demo-catalog')).text(), before);
    assert.deepEqual(errors, []);
    if (report) {
      fs.mkdirSync(report, { recursive: true });
      await page.screenshot({ path: path.join(report, 'live-not-configured-desktop.png'), fullPage: true });
      await page.setViewportSize({ width: 390, height: 844 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
      await page.screenshot({ path: path.join(report, 'live-not-configured-mobile.png'), fullPage: true });
    }
    console.log(
      'Key form validation, clear on close, key-only mode, Live-mode missing-credential state, no-fixture fallback, and isolated catalog passed.',
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
