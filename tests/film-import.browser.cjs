// Run on a fresh local film-demo.cjs only. No external network, accounts or paid calls.
'use strict';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  { createHash } = require('node:crypto'),
  fs = require('node:fs'),
  path = require('node:path');
const origin = 'http://127.0.0.1:' + Number(process.env.FILM_DEMO_PORT || 4217),
  out = process.env.REPORT;

async function checkSleeve(page) {
  const pair = page.locator('.fi-summary .fi-pair').first();
  const spine = await pair.locator('.fi-spine').boundingBox();
  const front = await pair.locator('figure:first-child img').boundingBox();
  const back = await pair.locator('figure:last-of-type img').boundingBox();
  assert(Math.abs(back.x + back.width - spine.x) <= 1);
  assert(Math.abs(spine.x + spine.width - front.x) <= 1);
  assert(Math.abs(spine.height - front.height) <= 1);
}

async function checkLimitedCatalog(browser) {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  page.setDefaultTimeout(5000);
  const bytes = fs.readFileSync(path.join(__dirname, '../music-api/journal/test/film-catalog.json'));
  const sha = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
  const html = await (await page.request.get(origin + '/admin/')).text();
  const panel = html.match(/<section[^>]*data-admin-panel="perception-films"[\s\S]*?<\/template>\s*<\/section>/)[0];
  let reads = 0;
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url === origin + '/admin/') return route.fulfill({ contentType: 'text/html', body: panel });
    if (url === 'https://raw.githubusercontent.com/test/blog/main/data/perception-films.json') {
      reads++;
      assert(!route.request().headers().authorization);
      return route.fulfill({ body: bytes, headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    return url.startsWith(origin + '/') ? route.continue() : route.abort();
  });
  await page.goto(origin + '/admin/');
  await page.addScriptTag({ url: '/js/perception-films-data.js' });
  await page.evaluate(async () => {
    const panel = document.querySelector('.film-admin');
    panel.hidden = false;
    panel.setAttribute('data-journal-offline', '');
    const { mount } = await import(panel.dataset.editor);
    window.GitHubMedia = {
      from: () => ({}),
      async saveFilms(json, batch, sha) {
        window.savedVersion = sha;
        return { content: { sha: 'new' }, commit: { sha: 'fixture' } };
      },
    };
    await mount(panel, {
      path: '/repos/test/blog/contents/data/perception-films.json',
      getGhToken: () => window.authorized,
      showToast() {},
      async ghFetch() {
        throw Object.assign(new Error('API rate limit exceeded'), { status: 403 });
      },
    });
  });
  assert.equal(await page.locator('#filmAdminList button').count(), 5);
  await page.locator('#filmAdminList button').first().click();
  await page.fill('[data-film-field=title]', '更改片名');
  await page.click('#filmAdminSave');
  assert.match(await page.innerText('#filmAdminError'), /请先授权/);
  assert.equal(await page.evaluate(() => window.savedVersion), undefined);
  await page.evaluate(() => { window.authorized = true; });
  await page.click('#filmAdminSave');
  await page.waitForFunction(() => window.savedVersion);
  assert.equal(await page.evaluate(() => window.savedVersion), sha);
  await page.click('#filmAdminReload');
  await page.getByText('API rate limit exceeded').waitFor();
  assert.equal(reads, 1);
  await page.close();
  console.log('Anonymous catalog fallback, authorization and exact Git blob version passed');
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    await checkLimitedCatalog(browser);
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    const errors = [];
    p.setDefaultTimeout(12000);
    p.on('pageerror', (err) => errors.push(err.message));
    const shot = async (name) => {
      if (out) {
        await p.waitForTimeout(100);
        await p.screenshot({ path: path.join(out, 'r3-' + name + '.png'), fullPage: true });
      }
    };
    await p.route('**/*', (r) =>
      r
        .request()
        .url()
        .startsWith(origin + '/')
        ? r.continue()
        : r.abort(),
    );
    await p.addInitScript(() => {
      window.longs = [];
      new PerformanceObserver((list) =>
        window.longs.push(...list.getEntries().map((e) => e.duration)),
      ).observe({ type: 'longtask', buffered: true });
    });
    // The PWA can still serve the previous editor's unversioned imports.
    const scripts = new Set();
    p.on('request', (request) => {
      if (request.resourceType() === 'script') scripts.add(request.url());
    });
    await p.goto(origin + '/admin/');
    const query = p.locator('[data-query]'),
      act = (selector) => p.locator('[data-import] ' + selector);
    await p.waitForSelector('text=本地测试片库', { state: 'visible' });
    for (const name of ['perception-import', 'perception-posters-admin', 'perception-paper-admin', 'admin-controls', 'perception-films-data']) {
      const file = 'js/' + name + '.js';
      const hash = createHash('sha256').update(fs.readFileSync(path.join(__dirname, '../static', file))).digest('hex');
      assert(scripts.has(origin + '/' + file + '?v=' + hash), 'Missing content version for ' + file);
    }
    const data = (await (await p.request.get(origin + '/demo-catalog')).json()).films;
    const filmRows = p.locator('#filmAdminList .fm-row');
    await filmRows.first().waitFor();
    assert.equal(await p.getAttribute('#filmAdminList', 'data-view'), 'list');
    const filter = p.locator('[data-filter]');
    if (await filter.evaluate(el => getComputedStyle(el).appearance === 'base-select')) {
      await filter.click();
      await p.keyboard.press('End');
      await p.keyboard.press('Enter');
      assert.equal(await filter.inputValue(), 'attention');
      assert(await filter.evaluate(el => el === document.activeElement));
      await filter.click();
      await p.keyboard.press('Home');
      await p.keyboard.press('Enter');
      assert.equal(await filter.inputValue(), '');
    }
    await p.selectOption('[data-sort]', '-1');
    const sorted = [...data].sort((a,b) => b.year - a.year);
    assert.deepEqual(await filmRows.locator('.fm-name').allTextContents(), sorted.map(f => f.title));
    await filmRows.first().locator('input').check();
    assert(await p.locator('[data-all]').evaluate(el => el.indeterminate));
    await p.fill('#filmAdminQuery', sorted.at(-1).year + ' ' + sorted.at(-1).id);
    assert.equal(await filmRows.count(), 1);
    assert.match(await p.innerText('[data-bulk] b'), /筛选外 1 部/);
    await p.check('[data-all]');
    const download = p.waitForEvent('download');
    await p.click('[data-export]');
    const filePath = await (await download).path();
    assert.equal(fs.readFileSync(filePath, 'utf8'),
      [sorted[0], sorted.at(-1)].map(f => f.title + ' ' + f.year + '\n').join(''));
    await p.click('[data-reset]');
    assert.equal(await filmRows.count(), data.length);
    assert.equal(await filmRows.locator('input:checked').count(), 2);
    await p.click('[data-op=clear]');
    await filmRows.first().locator('button').click();
    await p.click('[data-next]');
    assert.equal(await p.inputValue('[data-film-field=title]'), sorted[1].title);
    await p.click('[data-prev]');
    assert.equal(await p.inputValue('[data-film-field=title]'), sorted[0].title);
    await p.click('[data-close]');
    await p.selectOption('[data-sort]', '');
    await p.fill('#filmAdminQuery', '沙丘');
    await p.click('[data-empty-add]');
    await p.waitForSelector('[role=option]');
    assert.equal(await query.inputValue(), '沙丘');
    await p.goBack();
    await p.waitForSelector('#filmAdminQuery');
    assert.equal(await p.inputValue('#filmAdminQuery'), '沙丘');
    await p.click('[data-reset]');
    console.log('Filtered selection, export, ordered editing and add from empty search passed');
    const auto = p.locator('[data-auto][role=switch]');
    const before = await auto.isChecked();
    await p.route('**/api/journal/importManage', route =>
      route.fulfill({ status: 503, json: { error: '自动补全设置未保存' } }), { times: 1 });
    await auto.press('Space');
    await p.getByText('自动补全设置未保存').waitFor();
    assert.equal(await auto.isChecked(), before);
    assert(await auto.isEnabled());
    await p.click('[data-film-new]');
    assert.equal(await act('[data-generate]').isChecked(), false);
    assert(await act('[data-publish]').isHidden());
    const unauthorized = await p.request.post(origin + '/api/journal/importStatus', {
      data: { id: 'import' },
      headers: { Origin: origin },
    });
    assert.equal(unauthorized.status(), 401);
    const blocked = await p.request.post(origin + '/api/journal/importStatus', {
      data: { id: 'import' },
      headers: { Origin: 'https://example.invalid' },
    });
    assert.equal(blocked.status(), 403);
    assert.equal(await query.inputValue(), '沙丘');
    await query.press('Enter');
    await p.waitForSelector('[role=option]');
    await query.press('ArrowDown');
    await query.press('ArrowDown');
    assert.equal(await query.getAttribute('aria-activedescendant'), 'film-choice-1');
    await shot('versions');
    await query.press('Escape');
    assert(await p.locator('#fi-options').isHidden());
    await query.fill('无匹配资料的电影 1991');
    await p.waitForSelector('[data-no-match]');
    await p.click('[data-manual]');
    assert.equal(await p.inputValue('[data-film-field=title]'), '无匹配资料的电影');
    assert.equal(await p.inputValue('[data-film-field=year]'), '1991');
    await p.click('[data-film-back]');
    await p.click('[data-film-new]');
    await query.fill('星际穿越');
    await p.waitForSelector('text=查看现有电影');
    await shot('existing');
    await p.getByText('补全与检查更新').click();
    await p.waitForSelector('.fi-summary');
    await p.getByText('核对更新', { exact: false }).click();
    await shot('changes');
    await p.getByText('跳过', { exact: true }).click();
    await query.fill('沙丘');
    await query.press('Enter');
    await p.waitForSelector('[role=option]');
    await query.press('ArrowDown');
    await query.press('ArrowDown');
    await query.press('Enter');
    await p.waitForSelector('.fi-summary');
    assert.match(await p.locator('.fi-copy').innerText(), /2021/);
    await checkSleeve(p);
    const selected = await p.getAttribute('[data-job]', 'data-job');
    await p.click('[data-reselect]');
    assert.equal(await query.getAttribute('aria-activedescendant'), 'film-choice-1');
    assert(await act('[data-confirm]').isHidden());
    await query.press('Escape');
    assert.equal(await p.getAttribute('[data-job]', 'data-job'), selected);
    assert(await act('[data-confirm]').isVisible());
    await p.click('[data-reselect]');
    await query.press('ArrowUp');
    await query.press('Enter');
    await p.waitForSelector('.fi-copy:has-text("1984")');
    await p.click('[data-batch-mode]');
    await p.click('[data-single]');
    assert.match(await p.locator('.fi-copy').innerText(), /1984/);
    await p.getByText('跳过', { exact: true }).click();
    await query.fill('');
    await p.locator('[data-resumable] button').filter({ hasText: /沙丘.*2021/ }).click();
    await p.waitForSelector('.fi-copy:has-text("2021")');
    assert.equal(await p.getAttribute('[data-job]', 'data-job'), selected);
    await p.getByText('跳过', { exact: true }).click();
    const start = Date.now();
    await query.fill('降临');
    await p.waitForSelector('.fi-summary');
    console.log('preview including debounce and polling (ms)', Date.now() - start);
    assert(await p.locator('.fi-media').evaluate((d) => !d.open));
    const job = await p.locator('[data-job]').getAttribute('data-job');
    await query.press('Enter');
    assert.equal(await p.locator('[data-job]').getAttribute('data-job'), job);
    await shot('single');
    await p.locator('.fi-media summary').first().click();
    const fit = act('.fi-media select.form-select').first();
    if (await fit.evaluate(el => getComputedStyle(el).appearance === 'base-select')) {
      await fit.click();
      await p.keyboard.press('Escape');
      assert(await fit.evaluate(el => el === document.activeElement));
      assert(await fit.isVisible());
      await p.keyboard.press('Escape');
      assert(await fit.isHidden());
      const summary = act('.fi-media > summary');
      assert(await summary.evaluate(el => el === document.activeElement));
      await summary.press('Enter');
      assert(await fit.isVisible());
    }
    const front = () => p.locator('.fi-pair img').first().getAttribute('src');
    const a = await front();
    await act('.fi-media').getByText('交换正反面').click();
    await p.waitForFunction((x) => document.querySelector('.fi-pair img').src !== x, a);
    await shot('options');
    await act('.fi-media').getByText('交换正反面').click();
    await p.waitForFunction((x) => document.querySelector('.fi-pair img').src === x, a);
    const { print, rows } = require('../music-api/journal/test/film-fixture.cjs');
    const arrival = rows.find((row) => row[0] === '329865');
    const file = async (side) => ({ name: 'test.jpg', mimeType: 'image/jpeg', buffer: await print(arrival, side, false) });
    const upload = act('.fi-media details');
    await upload.locator('summary').click();
    await upload.locator('input[type=text]').first().fill('Test');
    await upload.locator('input[type=text]').last().fill('自制测试样张');
    await upload.locator('input[type=checkbox]').check();
    await upload.locator('[data-side=back]').setInputFiles(await file('a'));
    const retry = p.locator('.fi-warning button');
    await retry.waitFor();
    assert.equal(await front(), a);
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), retry.click()]);
    assert.equal(await chooser.element().getAttribute('data-side'), 'back');
    await chooser.setFiles(await file('c'));
    await retry.waitFor({state:'hidden'});
    assert.equal(await front(), a);
    assert(await act('[data-confirm]').isVisible());
    await p.locator('.fi-media summary').first().click();
    assert(await act('[data-generate][role=switch]').isVisible());
    await act('[data-generate]').check();
    await act('[data-confirm]').click();
    await p.waitForSelector('text=未配置模型');
    await shot('staged');
    assert.equal((await (await p.request.get(origin + '/demo-catalog')).json()).films.length, 5);
    console.log(
      'Single, keyboard, field changes, swap, staging and AI opt-in passed. Long tasks (ms)',
      await p.evaluate(() => window.longs),
    );
    await p.reload();
    await p.click('[data-tasks]');
    await p.locator('.fm-task').filter({hasText:'待发布'}).first().getByText('查看任务').click();
    await p.waitForSelector('text=撤回暂存');
    await p.route(
      '**/api/journal/importPublish',
      (r) => r.fulfill({ status: 503, json: { error: '测试连接中断，待发布影片已保留。' } }),
      { times: 1 },
    );
    await act('[data-publish]').click();
    await p.waitForSelector('text=测试连接中断');
    await shot('recover');
    await act('[data-publish]').click();
    await p.waitForSelector('text=查看本地片架');
    await p.click('[data-batch-mode]');
    assert(await act('[data-search-film]').isDisabled());
    await act('[data-lines]').fill(Array.from({ length: 26 }, (_, i) => String(i)).join('\n'));
    assert.equal(await act('[data-lines]').getAttribute('aria-invalid'), 'true');
    assert(await act('[data-search-film]').isDisabled());
    await act('[data-lines]').fill('片'.repeat(501));
    assert(await act('[data-search-film]').isDisabled());
    await act('[data-lines]').fill(
      '星际穿越\n盗梦空间\nInception\n沙丘\n无匹配资料的电影\n银翼杀手 1982\n盗梦空间',
    );
    assert.match(await act('[data-line-count]').textContent(), /重复 1 行.*6 \/ 25 部/);
    await act('[data-search-film]').click();
    await p.waitForFunction(
      () => document.querySelectorAll('.fi-job').length === 6 && !document.querySelector('.fi-job progress'),
    );
    await shot('batch');
    assert.equal(await p.locator('.fi-job .fi-choice').count(), 3);
    await p.locator('.fi-choice').filter({ hasText: '2021' }).click();
    await p.waitForFunction(
      () =>
        document.querySelector('[data-confirm]').textContent.includes('3') &&
        !document.querySelector('.fi-job progress'),
    );
    await act('[data-confirm]').click();
    await p.waitForFunction(
      () =>
        document.querySelectorAll('.fi-job').length === 6 &&
        document.querySelectorAll('[data-job] .fi-line:first-child button').length >= 3 &&
        document.body.innerText.includes('3 项待发布'),
    );
    await shot('batch-staged');
    await act('[data-publish]').click();
    await p.waitForSelector('text=查看本地片架');
    const catalog = await (await p.request.get(origin + '/demo-catalog')).json();
    assert.equal(catalog.films.length, 9);
    assert.equal(new Set(catalog.films.map((f) => f.tmdbId)).size, 9);
    assert.equal(catalog.startIndex, 2);
    assert.equal(await act('.fi-job').filter({ hasText: '未找到可靠匹配' }).count(), 1);
    console.log(
      'Collection order',
      catalog.films.map((f) => f.title).join(', '),
      'start',
      catalog.startIndex,
    );
    await p.click('[data-single]');
    await p.click('[data-manual]');
    assert.equal(await p.locator('[data-film-field=title]').inputValue(), '');
    await p.close({ runBeforeUnload: false });
    const phone = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    });
    phone.setDefaultTimeout(12000);
    await phone.goto(origin + '/admin/');
    await phone.locator('.fm-row button').first().click();
    assert(await phone.locator('[data-stage]').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight + 1));
    await phone.click('[data-close]');
    await phone.click('[data-film-new]');
    const pasteList = (text) => phone.locator('[data-query]').evaluate((input, value) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', value);
      input.dispatchEvent(new ClipboardEvent('paste', { clipboardData, cancelable: true }));
    }, text);
    await pasteList('降临\n沙丘 2021');
    assert.equal(await phone.inputValue('[data-lines]'), '降临\n沙丘 2021');
    assert(await phone.locator('[data-lines]').evaluate(el => el === document.activeElement));
    await phone.click('[data-single]');
    await pasteList('星际穿越\n降临');
    assert.equal(await phone.inputValue('[data-lines]'), '降临\n沙丘 2021');
    assert(await phone.isVisible('[data-query]'));
    await phone.fill('[data-query]', '沙丘 1984');
    await phone.waitForSelector('.fi-summary');
    await checkSleeve(phone);
    assert(await phone.locator('[data-confirm]').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight + 1));
    assert(await phone.evaluate(() => document.documentElement.scrollWidth === innerWidth));
    if (out) await phone.screenshot({ path: path.join(out, 'r3-mobile.png'), fullPage: true });
    await phone.click('[data-batch-mode]');
    await phone.fill('[data-lines]', '降临\n沙丘\n星际穿越');
    await phone.click('[data-search-film]');
    await phone.waitForSelector('.fi-job .fi-choice');
    if (out) await phone.screenshot({ path: path.join(out, 'r3-mobile-batch.png'), fullPage: true });
    assert(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    console.log('Mobile preview, reduced motion and batch without overflow passed');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
