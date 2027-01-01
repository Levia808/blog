// Run after a production Hugo build. No credentials or external requests.
'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { sessions } = require('../music-api/journal/pages.cjs');
const { fixture } = require('../music-api/journal/test/film-fixture.cjs');

const site = process.env.FILM_SITE || path.resolve(__dirname, '../public');
const html = fs.readFileSync(path.join(site, 'admin/index.html'), 'utf8');
const panel = html.match(/<section[^>]*data-admin-panel="perception-films"[\s\S]*?<\/template>\s*<\/section>/)[0];
assert.match(panel, /data-film-remote/);
const styles = html.match(/<link rel="stylesheet" href="\/css\/(?:admin-modern|bundle)[^>]+>/g).join('');
const origin = 'https://blog.invalid';
const server = 'https://blog-music-api.onrender.com/api/journal/';
const config = fixture();
config.licenses['image.tmdb.org'].previewOnly = true;
const perform = sessions(config);

async function check(browser, mobile) {
  const page = await browser.newPage({
    serviceWorkers: 'block', reducedMotion: mobile ? 'reduce' : 'no-preference',
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  });
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  page.setDefaultTimeout(12000);
  await page.route('**/*', async route => {
    const req = route.request(), url = req.url();
    if (url === origin + '/admin/') return route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><meta charset="utf-8">' + styles +
        '<body class="admin-only admin-modern-dark"><div class="admin-wrap"><div class="an-content">' + panel,
    });
    if (url.startsWith(server)) {
      const headers = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Authorization, Content-Type' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      assert.equal(req.headers().authorization, 'Bearer fixture-admin');
      assert(!req.headers().cookie);
      try {
        const json = await perform(url.slice(server.length), req.postDataJSON(), 'test-admin');
        return route.fulfill({ headers, json });
      } catch (e) {
        errors.push(e.message);
        return route.fulfill({ headers, status: e.status || 500, json: { error: e.message } });
      }
    }
    const asset = new URL(url).pathname;
    if (url.startsWith(origin + '/') && /^\/(js|css|fonts|vendor)\//.test(asset)) {
      const file = path.join(site, asset);
      if (fs.existsSync(file)) return route.fulfill({ path: file });
    }
    if (req.resourceType() === 'fetch') errors.push('Unexpected fetch: ' + new URL(url).hostname);
    return route.abort();
  });
  await page.goto(origin + '/admin/');
  await page.addStyleTag({url:'/css/blog-dialog.css'});
  await page.addScriptTag({url:'/js/blog-dialog.js'});
  await page.addScriptTag({ url: '/js/perception-films-data.js' });
  await page.evaluate(async () => {
    const panel = document.querySelector('.film-admin');
    panel.hidden = false;
    const { mount } = await import(panel.dataset.editor);
    window.Auth = { session: async () => ({ access_token: 'fixture-admin' }) };
    window.saves = [];
    window.GitHubMedia = {
      authorize: async () => { window.authorized = true; },
      from: () => ({ getPublicUrl: path => ({ data: { publicUrl: 'https://blog-go3.pages.dev/media/media/' + path } }) }),
      async saveFilms(json, batch, sha) {
        if (window.conflict) throw Object.assign(Error('conflict'), { status: 409 });
        const files = batch.map(item => [item.path, item.file.type, item.file.size]);
        window.saves.push({ ...JSON.parse(json), sha, files });
        return { content: { sha: 'version' + window.saves.length }, commit: { sha: 'mock-commit' } };
      },
    };
    await mount(panel, {
      getGhToken: () => window.authorized,
      showToast() {}, updateGhAuthStatus() {}, base64Decode: text => text,
      ghFetch: async () => ({ content: '{"films":[]}', sha: 'version0' }),
    });
  });
  const saved = n => page.waitForFunction(count => window.saves.length === count, n);
  const query = page.locator('[data-query]');
  const checkFit = async name => {
    assert(await page.locator('.fm-pane').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (process.env.REPORT) await page.screenshot({path: path.join(process.env.REPORT, name + '.png')});
  };
  try {
    await page.click('[data-film-new]');
    assert(await query.evaluate(el => el === document.activeElement));
    assert(await page.isHidden('.film-admin-collection'));
    assert(await page.isHidden('[data-film-new]'));
    const panelBox = await page.locator('.film-admin').boundingBox();
    const formBox = await page.locator('[data-import]').boundingBox();
    assert(Math.abs(panelBox.width - formBox.width) <= 1);
    assert(Math.abs(panelBox.x - formBox.x) <= 1);
    await query.fill('沙丘');
    await page.click('[data-search-film]');
    await page.waitForSelector('[role=option]');
    assert(await query.evaluate(el => el === document.activeElement));
    await query.press('ArrowDown');
    assert.equal(await query.getAttribute('aria-activedescendant'), 'film-choice-0');
    await query.press('Escape');
    assert(await page.isHidden('#fi-options'));
    assert(await query.isVisible());
    await query.fill('降临');
    await page.waitForSelector('[data-confirm]:visible');
    assert.match(await page.innerText('.fi-copy'), /Denis Villeneuve/);
    const approval = page.getByRole('checkbox', { name: /已确认所选海报/ });
    assert(!(await approval.isChecked()));
    await checkFit(mobile ? 'mobile-pages' : 'desktop-pages');
    if (mobile) {
      await page.click('[data-manual]');
      await page.waitForSelector('[data-film-field=title]:visible');
      assert(await page.isHidden('.film-admin-collection'));
      await page.keyboard.press('Escape');
      assert.equal(await page.innerText('#filmAdminCount'), '0 部');
      assert(await page.isHidden('#filmAdminSave'));
      await page.click('[data-film-new]');
      await page.click('[data-film-new-kind=series]');
      assert.equal(await page.inputValue('[data-film-field=kind]'), 'series');
      await page.fill('[data-film-field=title]', '本地测试剧集');
      await page.click('[data-film-back]');
      assert.equal(await page.innerText('#filmAdminCount'), '1 部');
      assert(await page.isVisible('#filmAdminSave:enabled'));
      assert.equal(await page.evaluate(() => window.saves.length), 0);
      assert.deepEqual(errors, []);
      return;
    }
    await page.click('[data-confirm]');
    await page.waitForSelector('#filmAdminSave:enabled');
    assert.equal(await page.evaluate(() => window.saves.length), 0);
    await page.click('#filmAdminAuth');
    await page.click('#filmAdminSave');
    await saved(1);
    const first = await page.evaluate(() => window.saves[0]);
    assert.equal(first.films[0].cover, '');
    assert.equal(first.files.length, 0);
    assert.equal(first.films[0].runtime, 116);
    assert.equal(first.sha, 'version0');
    await query.fill('降临');
    await page.getByText('补全与检查更新').click();
    await approval.check();
    await page.click('.fi-media > summary');
    await page.getByRole('button', { name: '交换正反面' }).click();
    await page.waitForFunction(() => !document.querySelector('.fi-job .film-admin-check input').checked);
    await approval.check();
    await page.click('[data-confirm]');
    await page.click('.blog-dialog [data-cf-yes]');
    await saved(2);
    const second = await page.evaluate(() => window.saves[1]);
    assert.equal(second.films.length, 1);
    assert.equal(second.sha, 'version1');
    assert.equal(second.files.length, 2);
    assert(second.files.every(([file, mime, size]) => mime === 'image/webp' && size && JSON.stringify(second.films).includes(file)));
    assert(!JSON.stringify(second.films).includes('previewOnly'));
    await page.click('[data-batch-mode]');
    await page.fill('[data-lines]', '盗梦空间\n星际穿越\n盗梦空间');
    await page.click('[data-search-film]');
    await page.locator('[data-confirm]:enabled').filter({ hasText: '（2）并发布' }).waitFor();
    await checkFit('batch-pages');
    await page.evaluate(() => { window.conflict = true; });
    await page.click('[data-confirm]');
    await page.click('.blog-dialog [data-cf-yes]');
    await page.getByText(/仓库已更新，请重新加载/).waitFor();
    assert.equal(await page.evaluate(() => window.saves.length), 2);
    await page.evaluate(() => { window.conflict = false; });
    await page.click('#filmAdminSave');
    await page.click('.blog-dialog [data-cf-yes]');
    await saved(3);
    const batch = await page.evaluate(() => window.saves[2]);
    assert.deepEqual(batch.films.map(f => f.title), ['降临', '盗梦空间', '星际穿越']);
    assert.equal(batch.startIndex, 0);
    assert.equal(batch.files.length, 0);
    await page.click('[data-film-back]');
    assert(await page.locator('[data-film-new]').evaluate(el => el === document.activeElement));
    await page.locator('#filmAdminList button').filter({ hasText: '星际穿越' }).click();
    await page.click('[data-tab=art]');
    await page.click('[data-research]');
    await page.waitForSelector('[data-faces] img[src^="blob:"]');
    await page.click('[data-face=back]');
    await page.click('[data-research]');
    await page.locator('[data-faces] img[src^="blob:"]').nth(1).waitFor();
    await page.click('#filmAdminSave');
    await page.click('.blog-dialog [data-cf-yes]');
    await saved(4);
    const last = await page.evaluate(() => window.saves[3]);
    assert.equal(last.files.length, 2);
    assert(!JSON.stringify(last.films).includes('previewOnly'));
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error(errors, (await page.innerText('.film-admin')).slice(-1200));
    throw error;
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    await check(browser, false);
    await check(browser, true);
    console.log('Static editor: search, catalog updates, per-film consent, batch, conflicts, poster search, mobile and keyboard passed.');
  } finally {
    await browser.close();
  }
})();
