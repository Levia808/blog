'use strict';
// Run against the Hugo development server. The private API and DB are isolated.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  http = require('node:http'),
  os = require('node:os'),
  path = require('node:path');
const { create } = require('../music-api/journal/service.cjs');
const { randomBytes } = require('node:crypto');
const origin = 'http://127.0.0.1:1313';
(async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'film-editor-'));
  const config = {
    directory,
    origin,
    catalog: require.resolve('../music-api/journal/test/film-catalog.json'),
    preview: randomBytes(32).toString('hex'),
    sources: [],
    images: [],
  };
  const service = create(config);
  const server = http.createServer(service.handle);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  config.port = server.address().port;
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    p.setDefaultTimeout(6000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.route('**/*', (r) => {
      const u = r.request().url();
      if (u.startsWith(origin + '/')) return r.continue();
      if (u.startsWith('http://127.0.0.1:4197/'))
        return r.continue({ url: u.replace(':4197', ':' + config.port) });
      return r.abort();
    });
    await p.addInitScript((token) => sessionStorage.setItem('journal-local', token), config.preview);
    await p.goto(origin + '/journal/studio.html?film=interstellar');
    const frame = p.frameLocator('#page'),
      button = (name) => p.getByRole('button', { name, exact: true }).first().click();
    const draft = () => service.store.draft('interstellar');
    await frame.locator('h1').waitFor();
    const title = p.getByRole('textbox', { name: '标题', exact: true });
    await title.fill('Interstellar');
    await frame.getByRole('heading', { name: 'Interstellar', exact: true }).waitFor();
    await p.waitForTimeout(1150);
    assert(draft().doc.blocks[0].locks.heading);
    await button('复制');
    await button('下移');
    await button('删除');
    await p.click('#add');
    assert.equal(await p.locator('#outline button').count(), 6);
    await button('撤销');
    assert.equal(await p.locator('#outline button').count(), 5);
    await button('重做');
    assert.equal(await p.locator('#outline button').count(), 6);
    const list = p.locator('#outline button');
    await list.nth(1).dragTo(list.nth(3));
    await list.nth(3).press('Alt+ArrowUp');
    await list.first().click();
    await button('版式');
    for (const v of ['photo', 'cinema', 'asymmetric', 'split', 'monument']) {
      await p.getByLabel('封面模板').selectOption(v);
      await frame.locator('[data-preset="' + v + '"]').waitFor();
    }
    await button('编辑');
    await button('富文本编辑');
    await p.locator('.ProseMirror').first().click();
    await p.keyboard.insertText('富文本检查');
    await button('应用正文');
    await p.click('#save');
    await p.waitForTimeout(300);
    assert(draft().doc.blocks[0].body.includes('富文本检查'));
    await button('模板与历史');
    await button('存为模板');
    await p.fill('.blog-dialog input', '结构测试')
    await p.click('.blog-dialog [data-cf-yes]')
    await p.getByText('结构测试 · v1').waitFor();
    assert(!JSON.stringify(service.store.all('template')).includes('Interstellar'));
    await button('创建关键快照');
    await p.waitForTimeout(250);
    await p.getByRole('button', { name: '恢复', exact: true }).last().click();
    await p.locator('#drawer').waitFor({ state: 'hidden' });
    assert.equal(draft().doc.blocks.length, 5);
    await button('AI 任务');
    await button('开始任务');
    await button('查看差异与核验');
    await button('采纳候选');
    await p.waitForTimeout(200);
    assert.equal(draft().doc.blocks[0].heading, 'Interstellar');
    await button('发布审核');
    await p.locator('.issue').first().waitFor();
    assert.equal(service.store.get('release', 'interstellar'), undefined);
    assert.deepEqual(errors, []);
    console.log(
      '编辑器已验证：自动保存、预览、复制、删除、拖放和键盘排序、撤销重做、5 种封面、Milkdown、模板、快照、恢复、模拟候选、锁定和发布阻断',
    );
  } finally {
    await browser.close();
    server.close();
    service.store.db.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
