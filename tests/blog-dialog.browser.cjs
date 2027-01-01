// Run against the local Hugo site. The UI checks never contact a remote backend.
const { chromium, webkit } = require(require.resolve('playwright', { paths: [__dirname + '/../writing'] }));
const assert = require('node:assert/strict');
const origin = 'http://127.0.0.1:' + Number(process.env.ADMIN_PORT || 1450);

async function check(engine, width, path, dark) {
  const browser = await engine.launch(
    engine === chromium ? { executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' } : {},
  );
  try {
    const page = await browser.newPage({
      viewport: { width, height: width === 320 ? 568 : 840 },
      serviceWorkers: 'block',
      colorScheme: dark ? 'dark' : 'light',
    });
    page.setDefaultTimeout(5000);
    const native = [];
    page.on('dialog', (d) => {
      native.push(d.type());
      d.dismiss();
    });
    await page.route('**/*', (r) =>
      r
        .request()
        .url()
        .startsWith(origin + '/') && r.request().method() === 'GET'
        ? r.continue()
        : r.abort(),
    );
    await page.goto(origin + path);
    const modal = page.locator('dialog.blog-dialog');
    const sample = await page.evaluate(
      ({ dark, admin }) => {
        document.documentElement.dataset.theme = dark ? 'dark' : 'light';
        const button = document.createElement('button');
        button.style.cssText = 'position:fixed;bottom:18px;left:20px;width:88px;height:42px;z-index:99999';
        button.textContent = '删除';
        document.body.append(button);
        const measure = () =>
          ['.blog-dialog .cv-glass', '.blog-dialog h2'].map((sel) => {
            const { width, height, y } = document.querySelector(sel).getBoundingClientRect();
            return { width, height, y };
          });
        button.onclick = () => {
          window.answer = BlogDialog.confirm({
            title: '删除评论？',
            message: '这条评论将被永久删除。',
            confirmText: '删除',
            danger: true,
            admin,
          });
        };
        button.focus();
        button.click();
        return measure();
      },
      { dark, admin: path === '/admin/' },
    );
    await page.waitForFunction(
      () => document.querySelector('.blog-dialog').style.getPropertyValue('--shade') === '1',
    );
    const [glass, title] = await Promise.all([
      modal.locator('.cv-glass').boundingBox(),
      modal.locator('h2').boundingBox(),
    ]);
    assert(Math.abs(sample[0].width - 88) < 1 && glass.width > sample[0].width && glass.y < sample[0].y);
    assert(title.height > sample[1].height && title.y < sample[1].y);
    assert(glass.x >= 14 && glass.x + glass.width <= width - 14);
    assert.equal(await modal.evaluate((d) => d.hasAttribute('data-dark')), dark);
    assert.equal(await page.evaluate(() => document.activeElement.value), 'cancel');
    if (process.env.REPORT)
      await page.screenshot({ path: process.env.REPORT + '/dialog-' + width + '.png' });
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => window.answer), false);
    assert.equal(await page.evaluate(() => document.activeElement.textContent), '删除');
    await page.evaluate(() => {
      const parent = document.createElement('dialog');
      parent.id = 'outer';
      document.body.append(parent);
      parent.showModal();
      window.answer = BlogDialog.confirm('取消测试');
    });
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => window.answer), false);
    assert.equal(await page.locator('#outer').evaluate((d) => d.open), true);
    await page.evaluate(() => {
      document.querySelector('#outer').close();
      window.first = BlogDialog.confirm('替换');
      window.answer = BlogDialog.input({
        title: '举报评论',
        message: '<b>测试</b>',
        label: '举报原因',
        value: '默认',
        maxLength: 8,
      });
    });
    assert.equal(await page.evaluate(() => window.first), false);
    const field = modal.locator('input');
    assert.equal(await field.inputValue(), '默认');
    assert.equal(await field.getAttribute('maxlength'), '8');
    assert.equal(await modal.locator('p').innerText(), '<b>测试</b>');
    await field.fill(' ');
    await field.press('Enter');
    await modal.locator('[aria-invalid=true]').waitFor();
    await field.fill('重复内容');
    if (process.env.REPORT) {
      await page.waitForTimeout(450);
      await page.screenshot({ path: process.env.REPORT + '/field-' + width + '.png' });
    }
    await field.press('Enter');
    assert.equal(await page.evaluate(() => window.answer), '重复内容');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => matchMedia('(prefers-reduced-motion:reduce)').matches);
    assert.equal(
      await page.evaluate(() => {
        window.answer = BlogDialog.confirm('确认测试');
        return document.querySelector('.blog-dialog').style.getPropertyValue('--shade');
      }),
      '1',
    );
    await modal.locator('[data-cf-yes]').click();
    assert.equal(await page.evaluate(() => window.answer), true);
    await page.evaluate(() => {
      window.answer = BlogDialog.input({ title: '遮罩关闭' });
    });
    await page.mouse.click(4, 5);
    assert.equal(await page.evaluate(() => window.answer), null);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.evaluate(() => {
      BlogDialog.toast('第一条');
      BlogDialog.toast('已保存', 'success');
    });
    assert.equal(await page.locator('.blog-toast').innerText(), '已保存');
    if (width !== 320) await page.locator('.blog-toast button').click();
    await page.locator('.blog-toast').waitFor({ state: 'detached' });
    assert.deepEqual(native, []);
    console.log('PASS', engine.name(), width, path);
  } finally {
    await browser.close();
  }
}
(async () => {
  await check(chromium, 1360, '/archives/', false);
  await check(webkit, 390, '/moments/', true);
  await check(chromium, 320, '/admin/', false);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
