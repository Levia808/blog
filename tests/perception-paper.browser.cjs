// Use real Hugo markup, the real service and a synthetic poster. All publish calls stay in memory.
'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { create } = require('../music-api/journal/service.cjs');
const catalog = require('../music-api/journal/test/film-catalog.json');
const origin = 'http://127.0.0.1:1313';
const config = {
  origin,
  directory: fs.mkdtempSync(path.join(os.tmpdir(), 'paper-service-')),
  preview: 't'.repeat(64),
  catalog: require.resolve('../music-api/journal/test/film-catalog.json'),
  sources: [],
  images: [],
};
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  const service = create(config);
  const server = http.createServer(service.handle);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  config.port = server.address().port;
  try {
    const endpoint = 'http://127.0.0.1:' + config.port + '/api/journal/paper';
    const headers = { 'Content-Type': 'application/json', Origin: origin };
    const options = { method: 'POST', headers, body: JSON.stringify({ id: 'film' }) };
    assert.equal((await fetch(endpoint, options)).status, 401);
    headers.Authorization = 'Bearer ' + config.preview;
    assert.equal((await fetch(endpoint, options)).status, 403);
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, serviceWorkers: 'block' });
    page.setDefaultTimeout(6000);
    const url = origin + '/admin/';
    const html = await (await page.request.get(url)).text();
    const panel = html.match(/<section[^>]+data-admin-panel="perception-films"[\s\S]*?<\/section>/)[0];
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    let previews = 0,
      full = 0,
      fail = true;
    await page.route('**/*', async (route) => {
      const req = route.request();
      if (req.url() === url)
        return route.fulfill({
          contentType: 'text/html',
          body: '<link rel="stylesheet" href="/css/admin-modern.css">' + panel,
        });
      if (req.url() === origin + '/api/journal/paper') {
        assert.equal(req.headers().authorization, headers.Authorization);
        if (req.postDataJSON().preview) previews++;
        else {
          full++;
          if (fail) return route.fulfill({ status: 503, json: { error: '模拟缓存失败' } });
        }
        const res = await fetch(endpoint, { method: 'POST', headers, body: req.postData() });
        return route.fulfill({
          status: res.status,
          contentType: res.headers.get('content-type'),
          body: Buffer.from(await res.arrayBuffer()),
        });
      }
      if (req.url().startsWith(origin + '/media/'))
        return route.fulfill({
          contentType: 'image/webp',
          body: Buffer.from(await page.evaluate((url) => window.files[url], new URL(req.url()).pathname)),
        });
      return req.url().startsWith(origin + '/') ? route.continue() : route.abort();
    });
    await page.goto(url);
    await page.addStyleTag({url:'/css/blog-dialog.css'});
    await page.addScriptTag({url:'/js/blog-dialog.js'});
    await page.addScriptTag({ url: '/js/perception-films-data.js' });
    await page.evaluate(
      async ({ data, token }) => {
        const panel = document.querySelector('.film-admin');
        panel.hidden = false;
        window.files = {};
        window.Auth = { session: async () => ({ access_token: token }) };
        window.GitHubMedia = {
          from: () => ({
            uploadBatch: async (batch) => {
              for (const { path, file } of batch)
                window.files['/media/' + path] = [...new Uint8Array(await file.arrayBuffer())];
              return {};
            },
            getPublicUrl: (path) => ({ data: { publicUrl: '/media/' + path } }),
          }),
        };
        const { mount } = await import(panel.dataset.editor);
        mount(panel, {
          getGhToken: () => true,
          showToast: () => {},
          base64Decode: (x) => x,
          base64Encode: (x) => x,
          ghFetch: async (_, options) => {
            if (options.method !== 'PUT') return { sha: 'first', content: JSON.stringify(data) };
            window.saved = JSON.parse(JSON.parse(options.body).content);
            return { content: { sha: 'next' }, commit: { sha: 'fixture' } };
          },
        });
      },
      { data: catalog, token: config.preview },
    );
    await page.waitForSelector('#filmAdminList button');
    await page.locator('#filmAdminList button').nth(2).click();
    await page.click('[data-tab=look]');
    await page.click('[data-page=look] > details > summary');
    const png = await page.locator('#filmAdminWorkspace').screenshot();
    await page.setInputFiles('#filmAdminCoverInput', {
      name: 'fixture.png',
      mimeType: 'image/png',
      buffer: png,
    });
    await page.waitForTimeout(420);
    assert.equal(previews, 0);
    await page.check('[data-paper-rights]');
    const ready = () =>
      page.waitForFunction(() =>
        document.querySelector('[data-paper-status]').textContent.includes('低分辨率'),
      );
    await ready();
    const seed = () => page.inputValue('[data-paper-field=seed]');
    const old = await seed();
    await page.click('[data-paper-random]');
    assert.notEqual(await seed(), old);
    await page.click('[data-paper-reset]');
    await page.selectOption('[data-paper-field=preset]', 'natural');
    await page.focus('#paper-intensity');
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
    await ready();
    assert.equal(await seed(), old);
    assert.equal(previews, 2);
    assert.equal(full, 0);
    await page.click('#filmAdminSave');
    await page.click('.blog-dialog [data-cf-yes]');
    await page.waitForSelector('#filmAdminError:not([hidden])');
    assert.match(await page.textContent('#filmAdminError'), /模拟缓存失败/);
    assert.deepEqual(await page.evaluate(() => Object.keys(files)), []);
    fail = false;
    await page.click('#filmAdminSave');
    await page.click('.blog-dialog [data-cf-yes]');
    await page.waitForFunction(() => !!window.saved);
    const film = await page.evaluate(() => saved.films[2]);
    assert.equal(film.cover, film.collectionPoster.source);
    assert.equal(film.visual.paperWear.intensity, 0.35);
    assert.equal(film.visual.paperWear.seed, old);
    assert.equal((await page.evaluate(() => Object.keys(files))).length, 3);
    assert.match(film.collectionPoster.full, /[a-f0-9]{64}-full\.webp$/);
    assert.match(film.collectionPoster.thumb, /[a-f0-9]{64}-thumb\.webp$/);
    await page.uncheck('[data-paper-field=enabled]');
    await page.click('#filmAdminSaveBottom');
    await page.waitForFunction(() => !saved.films[2].collectionPoster);
    assert.equal(await page.evaluate(() => saved.films[2].cover), film.cover);
    assert.equal(full, 2);
    assert.deepEqual(errors, []);
    console.log(
      'Paper editor: rights, debounce, seed, retry, Sharp service, staged cover + two derivatives, disable passed',
    );
  } finally {
    server.close();
    await browser.close();
  }
})();
