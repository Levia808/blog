'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN,
    args: process.env.USE_VULKAN ? ['--use-angle=vulkan','--enable-features=Vulkan','--enable-gpu'] : [] });
  try {
    const page = await browser.newPage({ viewport: { width: 1050, height: 710 } });
    const origin = process.env.ABOUT_ORIGIN || 'http://127.0.0.1:1313';
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    const workers = [], requests = [];
    page.on('worker', worker => workers.push(worker.url()));
    page.on('request', req => {
      if (new URL(req.url()).pathname.startsWith('/scenes/')) requests.push(req.url());
    });
    // Hold the second document so a return during loading is deterministic.
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    await page.route('**/scenes/quiet-hillside.html?*', async route => {
      await hold;
      await route.abort();
    });
    await page.goto(origin + '/about/', { waitUntil: 'domcontentloaded' });
    const fruit = page.locator('#apple-scene');
    const hill = page.locator('#hill-scene');
    const autumn = page.locator('#autumn-scene');
    const atrium = page.locator('#atrium-scene');
    const bloom = page.locator('#bloom-scene');
    const museum = page.locator('#museum-scene');
    const next = page.getByRole('button', { name: '下一个场景' });
    const previous = page.getByRole('button', { name: '上一个场景' });
    await page.waitForFunction(() => document.querySelector('#apple').modelIsVisible);
    assert.equal(await hill.locator('iframe').count(), 0);
    const idle = page.locator('.scene-controls:not([aria-busy])');
    const tools = page.locator('.scene-tools');
    const arrows = page.getByRole('group', { name: '切换场景', exact: true });
    const settings = page.getByRole('button', { name: '场景设置', exact: true });
    const reset = page.getByRole('button', { name: '恢复视角' });
    const playback = tools.locator('[data-tool="pause"]');
    const playButton = name => tools.getByRole('button', { name, exact: true });
    const panel = page.locator('#scene-panel');
    const checkGlass = async element => {
      const style = await element.evaluate(el => {
        const css = getComputedStyle(el);
        return [css.visibility, css.opacity, css.backgroundColor, parseFloat(css.borderTopLeftRadius)];
      });
      assert.deepEqual(style.slice(0, 2), ['visible', '1']);
      assert.match(style[2], /, 0\.3\)$/);
      assert.ok(style[3] >= 16);
    };
    const checkDock = async () => {
      const left = await tools.boundingBox(), right = await arrows.boundingBox();
      assert.ok(left.x > 0 && left.x + left.width < right.x);
      assert.equal(left.x, page.viewportSize().width - right.x - right.width);
      assert.equal(left.y, right.y);
      assert.equal(left.height, right.height);
      const gap = (left.x + left.width + right.x) / 2;
      assert.ok(await page.evaluate(({ x, y }) =>
        !!document.elementFromPoint(x, y)?.closest('.about-scene'), { x: gap, y: left.y + left.height / 2 }));
      return left;
    };
    const checkPanel = async sheet => {
      await sheet.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
      await checkGlass(sheet);
      const left = await checkDock();
      const bounds = await sheet.boundingBox();
      assert.ok(Math.abs(bounds.x - left.x) < 1);
      assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= left.y);
      assert.ok(await sheet.evaluate(el => {
        const rects = selector => [...el.querySelectorAll(selector)].map(node => node.getBoundingClientRect());
        const aligned = (boxes, key) => boxes.every(rect => Math.abs(rect[key] - boxes[0][key]) < 1);
        const tracks = rects('input[type="range"]');
        return el.scrollWidth === el.clientWidth && aligned(tracks, 'left') && aligned(tracks, 'right') &&
          aligned(rects('select,output,input[type="checkbox"]'), 'right');
      }));
    };
    const openPanel = async scope => {
      await settings.click();
      const sheet = scope.locator('#scene-panel:not([inert])');
      await sheet.waitFor();
      const bounds = await sheet.boundingBox();
      assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= (await tools.boundingBox()).y);
      return sheet;
    };
    const openPicker = async (scope, name) => {
      await scope.getByRole('button', { name, exact: true }).click();
      const list = scope.getByRole('listbox', { name, exact: true });
      await list.waitFor();
      const firstLevel = scope.locator('.panel-main');
      assert.ok(await firstLevel.evaluate(el => el.inert));
      await firstLevel.evaluate(el => Promise.all(el.getAnimations().map(anim => anim.finished)));
      assert.match(await firstLevel.evaluate(el => getComputedStyle(el).filter), /^blur\(/);
      assert.equal(await list.evaluate(el => getComputedStyle(el).filter), 'none');
      return list;
    };
    const nav = page.locator('#siteHeader');
    const navShown = () => page.waitForFunction(() => document.querySelector('#siteHeader').getBoundingClientRect().top === 0);
    const navHidden = () => page.waitForFunction(() => document.querySelector('#siteHeader').getBoundingClientRect().bottom <= 0);
    await navShown();
    await openPanel(page);
    // Reverse both transitions in flight, without leaving a stale invisible hit target.
    await page.waitForFunction(() => {
      const alpha = +getComputedStyle(document.querySelector('#scene-panel')).opacity;
      return alpha > 0 && alpha < 1;
    });
    await settings.evaluate(button => button.click());
    await settings.evaluate(button => button.click());
    await panel.locator('#apple-spin').check();
    await checkPanel(panel);
    const speed = panel.locator('#apple-speed');
    const track = await speed.boundingBox();
    const mid = track.y + track.height / 2;
    await page.mouse.move(track.x + track.width / 4, mid);
    await page.mouse.down();
    await page.mouse.move(track.x + track.width * .8, mid, { steps: 5 });
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#scene-panel .panel-top')).filter === 'blur(6px)');
    assert.equal(await speed.evaluate(el => getComputedStyle(el).filter), 'none');
    assert.equal(await speed.evaluate(el => getComputedStyle(el).backgroundImage), 'none');
    assert.ok(Number(await speed.inputValue()) > 20);
    await page.mouse.move(track.x + track.width + 200, mid);
    await page.mouse.up();
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#scene-panel .panel-top')).filter === 'none');
    await speed.press('ArrowLeft');
    assert.equal(await speed.inputValue(), '29');
    assert.equal(await panel.locator('[data-sliding]').count(), 0);
    await page.waitForFunction(() => document.querySelector('#apple').turntableRotation > .01);
    await reset.click();
    await panel.waitFor({ state: 'hidden' });
    const toolsBox = await checkDock();
    const arrowsBox = await arrows.boundingBox();
    assert.ok(await playback.isHidden());
    assert.equal(await page.locator('#apple').evaluate(el => el.turntableRotation), 0);
    const flight = page.locator('.scene-flight');
    const veil = flight.locator('.scene-veil');
    const bird = flight.locator('canvas');
    await next.click();
    await page.waitForFunction(() => {
      const opacity = +getComputedStyle(document.querySelector('.scene-veil')).opacity;
      return opacity > .05 && opacity < 1;
    });
    await previous.evaluate(button => button.click());
    await idle.waitFor();
    assert.ok(await fruit.isVisible());
    assert.ok(await flight.isHidden());
    assert.equal(await hill.locator('iframe').count(), 0);

    await next.evaluate(button => { button.click(); button.click(); });
    assert.ok(await fruit.isVisible());
    assert.ok(await hill.isHidden());
    await bird.waitFor({ state: 'visible' });
    await hill.locator('iframe').waitFor({ state: 'attached' });
    assert.ok(await fruit.isHidden());
    assert.equal(await veil.evaluate(el => getComputedStyle(el).opacity), '1');
    assert.ok(await hill.evaluate(el => el.inert));
    assert.ok(await tools.evaluate(el => el.inert));
    await checkGlass(tools);
    await checkGlass(arrows);
    assert.deepEqual(await tools.boundingBox(), toolsBox);
    assert.deepEqual(await arrows.boundingBox(), arrowsBox);
    assert.deepEqual(await flight.boundingBox(), { x: 0, y: 0, width: 1050, height: 710 });
    // The held request outlasts the entrance and a lap. The same bird must keep flying.
    const positions = await bird.evaluate(async el => {
      const buffer = document.createElement('canvas');
      buffer.width = 105;
      buffer.height = 71;
      const ctx = buffer.getContext('2d', { willReadFrequently: true });
      const samples = [];
      const start = performance.now();
      while (performance.now() - start < 3400) {
        ctx.clearRect(0, 0, 105, 71);
        ctx.drawImage(el, 0, 0, 105, 71);
        const pixels = ctx.getImageData(0, 0, 105, 71).data;
        let x = 0, y = 0, mass = 0;
        for (let i = 0; i < pixels.length / 4; i++) {
          const alpha = pixels[i * 4 + 3];
          x += (i % 105) * alpha;
          y += Math.floor(i / 105) * alpha;
          mass += alpha;
        }
        if (mass) samples.push([x / mass, y / mass, mass]);
        await new Promise(resolve => setTimeout(resolve, 70));
      }
      return samples;
    });
    assert.ok(positions.length > 10);
    assert.ok(positions[0][0] > 65);
    const xs = positions.map(p => p[0]), ys = positions.map(p => p[1]);
    assert.ok(Math.min(...xs) < 40 && Math.max(...xs) > 65);
    assert.ok(Math.max(...ys) - Math.min(...ys) > 10);
    const weights = positions.map(p => p[2]);
    assert.ok(Math.max(...weights) > Math.min(...weights) * 2);
    assert.equal(await veil.evaluate(el => getComputedStyle(el).opacity), '1');
    await navHidden();
    const bounds = await hill.boundingBox();
    assert.equal(bounds.y, 0);
    await page.mouse.move(230, 5);
    await page.waitForFunction(() => {
      const rect = document.querySelector('#siteHeader').getBoundingClientRect();
      return rect.top < -2 && rect.bottom > 10;
    });
    await page.mouse.move(230, 190);
    await navHidden();
    await page.mouse.move(230, 5);
    await navShown();
    await page.mouse.move(230, 190);
    await page.waitForFunction(() => document.querySelector('#siteHeader').getBoundingClientRect().top < -5);
    await page.mouse.move(230, 4);
    await navShown();
    assert.deepEqual(await hill.boundingBox(), bounds);
    await page.mouse.move(230, 200);
    await navHidden();
    await nav.locator('.nf-logo').focus();
    await navShown();
    await previous.click();
    await page.waitForFunction(() => {
      const el = document.querySelector('.scene-veil');
      return el.style.opacity === '0' && +getComputedStyle(el).opacity > 0;
    });
    await idle.waitFor();
    assert.ok(await flight.isHidden());
    assert.equal(await bird.count(), 0);
    await navShown();
    release();
    assert.equal(await hill.locator('iframe').count(), 0);
    await page.waitForFunction(() => document.querySelector('#apple').modelIsVisible);
    await page.locator('.apple-preview').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.scene-controls [role=status]').textContent(), '红苹果');
    assert.equal(await page.evaluate(() => document.scrollingElement.scrollWidth), 1050);

    // Extension scripts can raise SecurityError while the sandboxed scene renders normally.
    await page.unroute('**/scenes/quiet-hillside.html?*');
    // A failed request automatically retries once, without starting a second flight.
    await page.route('**/scenes/quiet-hillside.html?*', route => route.fulfill({ status: 503 }), { times: 1 });
    const storageError = page.waitForEvent('pageerror', {
      predicate: error => error.message.includes('sessionStorage')
    });
    await page.addInitScript(() => {
      if (window !== top) {
        document.addEventListener('DOMContentLoaded', () => { void window.sessionStorage; });
      }
    });
    await next.click();
    await storageError;
    await idle.waitFor();
    await page.waitForFunction(() => document.querySelector('#hill-scene').dataset.state !== 'loading');
    assert.equal(await hill.getAttribute('data-state'), 'ready');
    const scene = page.frameLocator('#hill-scene iframe');
    assert.ok(await scene.locator('#clockButton').isHidden());
    await playButton('暂停昼夜循环').waitFor();
    await settings.focus();
    await page.keyboard.press('Enter');
    await scene.locator('.panel-close:focus').waitFor();
    await scene.getByRole('button', { name: '清晨' }).click();
    assert.equal(await scene.locator('.panel-options [data-chosen]').textContent(), '清晨');
    await checkPanel(scene.locator('#scene-panel'));
    await playButton('播放昼夜循环').waitFor();
    assert.equal((await tools.boundingBox()).width, toolsBox.width + 44);
    assert.deepEqual(await arrows.boundingBox(), arrowsBox);
    const clock = scene.getByRole('checkbox', { name: '本地时间' });
    await clock.check();
    assert.equal(await scene.locator('.panel-options [data-chosen]').count(), 0);
    assert.ok(await scene.locator('#local').isChecked());
    assert.ok(await scene.getByRole('button', { name: '循环速度' }).isDisabled());
    await playButton('暂停昼夜循环').click();
    await playButton('播放昼夜循环').click();
    await playButton('暂停昼夜循环').waitFor();
    assert.ok(await scene.locator('#local').isChecked());
    await clock.uncheck();
    const cycle = await openPicker(scene, '循环速度');
    await cycle.getByRole('option', { name: '5 ×', exact: true }).click();
    assert.equal(await scene.locator('#speed').inputValue(), '5');
    const quality = await openPicker(scene, '画质');
    const savedQuality = await scene.locator('#quality').inputValue();
    await page.keyboard.press('End');
    assert.ok(await quality.getByRole('option').last().evaluate(el => el === document.activeElement));
    await page.keyboard.press('Escape');
    await scene.locator('.panel-choice button:focus').waitFor();
    assert.equal(await scene.locator('#quality').inputValue(), savedQuality);
    await scene.locator('#auto').check();
    await page.keyboard.press('Escape');
    await scene.locator('#scene-panel').waitFor({ state: 'hidden' });
    assert.ok(await settings.evaluate(el => document.activeElement === el));
    await reset.click();
    await page.frames().find(frame => frame.url().includes('quiet-hillside')).waitForFunction(() => !document.getElementById('auto').checked);
    await page.frames().find(frame => frame.url().includes('quiet-hillside')).waitForFunction(() => !holdingScene);
    assert.ok(await scene.locator('body > h1').isHidden());
    await scene.locator('canvas').evaluate(canvas => canvas.dispatchEvent(new Event('webglcontextlost')));
    await hill.locator('.hill-error').waitFor({ state: 'visible' });
    assert.ok(await hill.locator('.scene-still').evaluate(img => img.naturalWidth > 0));
    await hill.getByRole('button', { name: /重试 3D/ }).click();
    await idle.waitFor();
    assert.equal(await hill.getAttribute('data-state'), 'ready');
    await scene.locator('canvas').evaluate(canvas => canvas.dispatchEvent(new Event('webglcontextlost')));
    await hill.locator('.hill-error').waitFor({ state: 'visible' });
    assert.equal(await hill.locator('iframe').count(), 0);

    await next.click();
    await idle.waitFor();
    await navHidden();
    await page.waitForFunction(() => document.querySelector('#autumn-scene').dataset.state !== 'loading');
    assert.equal(await autumn.getAttribute('data-state'), 'ready');
    assert.equal((await autumn.boundingBox()).y, 0);
    assert.equal(await page.locator('.about-scene iframe').count(), 1);
    await page.mouse.move(230, 5);
    await navShown();
    await page.mouse.move(230, 190);
    await navHidden();
    const lake = page.frameLocator('#autumn-scene iframe');
    await page.frames().find(frame => frame.url().includes('autumn-haven')).waitForFunction(() => !holdingScene);
    assert.ok(await lake.locator('main > header').isHidden());
    // A selection in the parent can tint the entire iframe, including WebGL pixels.
    // Sample an empty corner, out of the path of moving leaves and the navigation.
    await next.focus();
    const corner = () => page.screenshot({ clip: { x: 14, y: 120, width: 12, height: 12 } });
    const original = await corner();
    await page.keyboard.press('Control+a');
    assert.ok(original.equals(await corner()), 'selecting the parent page must not tint the scene');
    await page.evaluate(() => getSelection().removeAllRanges());
    const lakePanel = await openPanel(lake);
    const camera = await openPicker(lakePanel, '镜头');
    assert.equal(await camera.locator('[aria-selected=true]').textContent(), '初始视角');
    await camera.getByRole('option', { name: '全景' }).click();
    assert.equal(await lake.locator('#shots button').first().getAttribute('aria-pressed'), 'true');
    await openPicker(lakePanel, '镜头');
    await camera.getByRole('option', { name: '小屋' }).click();
    await checkPanel(lakePanel);
    assert.equal(await lake.locator('#shots button').nth(2).getAttribute('aria-pressed'), 'true');
    await lakePanel.getByRole('button', { name: '夜晚' }).click();
    assert.equal(await lakePanel.getByRole('button', { name: '夜晚' }).getAttribute('aria-pressed'), 'true');
    const aligned = await lakePanel.locator('.panel-options').evaluate(async group => {
      await Promise.all(group.getAnimations({ subtree: true }).map(animation => animation.finished));
      const marker = getComputedStyle(group, '::before');
      const selected = group.querySelector('[data-chosen]').getBoundingClientRect();
      const left = group.getBoundingClientRect().left + parseFloat(marker.left) + new DOMMatrix(marker.transform).m41;
      return Math.abs(left - selected.left) < 1 && Math.abs(parseFloat(marker.width) - selected.width) < 1;
    });
    assert.ok(aligned, 'the sliding highlight must settle on the selected time');
    await playButton('暂停场景动态').click();
    await playButton('播放场景动态').waitFor();
    assert.equal(await lake.locator('#pause').getAttribute('aria-label'), 'Resume motion');
    // Interrupt a nested picker. The next scene starts playing with both panels closed.
    await openPicker(lakePanel, '画质');

    await next.click();
    await idle.waitFor();
    await navHidden();
    await page.waitForFunction(() => document.querySelector('#atrium-scene').dataset.state !== 'loading');
    assert.equal(await atrium.getAttribute('data-state'), 'ready');
    assert.equal(await page.locator('.about-scene iframe').count(), 1);
    const garden = page.frameLocator('#atrium-scene iframe');
    assert.equal(await garden.locator('body').getAttribute('data-ready'), 'true');
    await page.frames().find(frame => frame.url().includes('luminous-atrium')).waitForFunction(() => !holdingScene);
    assert.ok(await garden.locator('#scene-panel').isHidden());
    await playButton('暂停场景动态').waitFor();
    const gardenPanel = await openPanel(garden);
    const views = await openPicker(gardenPanel, '镜头');
    await views.getByRole('option').nth(1).click();
    assert.equal(await gardenPanel.locator('#view').inputValue(), '1');
    await gardenPanel.getByRole('checkbox', { name: '透视投影' }).check();
    assert.equal(await garden.locator('#projection').inputValue(), '透视');
    await checkPanel(gardenPanel);
    await gardenPanel.locator('.panel-hide').click();
    await page.locator('.scene-controls').waitFor({ state: 'hidden' });
    await garden.locator('canvas').first().click();
    await settings.waitFor();
    await page.keyboard.press('f');
    await page.waitForFunction(() => document.fullscreenElement?.id === 'main');
    await page.getByRole('button', { name: '退出全屏' }).click();
    await page.waitForFunction(() => !document.fullscreenElement);
    await next.click();
    await idle.waitFor();
    await navHidden();
    assert.equal(await bloom.getAttribute('data-state'), 'ready');
    const flowers = page.frameLocator('#bloom-scene iframe');
    assert.equal(await flowers.locator('canvas').getAttribute('data-ready'), 'true');
    assert.ok(await flowers.locator('#tools').isHidden());
    await playback.waitFor({ state: 'hidden' });
    const bloomPanel = await openPanel(flowers);
    await checkPanel(bloomPanel);
    assert.equal(await bloomPanel.locator('[data-chosen]').textContent(), '白天');
    await bloomPanel.getByRole('button', { name: '夕阳' }).click();
    assert.equal(await bloomPanel.locator('button[aria-pressed="true"]').textContent(), '夕阳');
    const wind = bloomPanel.getByRole('slider', { name: '风力' });
    await wind.press('End');
    assert.equal(await wind.inputValue(), '100');
    assert.equal(await bloomPanel.locator('output').textContent(), '100%');
    assert.equal(await wind.evaluate(el => el.style.getPropertyValue('--wind')), '100%');
    await next.click();
    await idle.waitFor();
    await navHidden();
    assert.equal(await museum.getAttribute('data-state'), 'ready');
    assert.equal(await page.locator('.about-scene iframe').count(), 1);
    const gallery = page.frameLocator('#museum-scene iframe');
    const engine = page.frames().find(frame => frame.url().includes('aureum-museum'));
    assert.equal(await gallery.locator('canvas.scene').getAttribute('data-backend'), 'WebGL2');
    const dock = gallery.locator('.scene-tools');
    const strip = gallery.locator('.scene-strip');
    const checkWeatherDock = async () => {
      await page.locator('.scene-controls[data-museum]:not([inert])').waitFor();
      assert.ok(await tools.isHidden());
      assert.equal(await gallery.locator('#scene-panel').count(), 0);
      const glass = gallery.locator('.museum-switch');
      await arrows.evaluate(el => Promise.all(el.getAnimations().map(anim => anim.finished)));
      for (const surface of [dock, strip, glass]) await checkGlass(surface);
      const left = await dock.boundingBox(), center = await strip.boundingBox();
      const box = await arrows.boundingBox(), paint = await glass.boundingBox();
      for (const key of ['x','y','width','height']) assert.ok(Math.abs(box[key] - paint[key]) < 1);
      assert.ok(left.x + left.width < center.x && center.x + center.width < box.x);
      assert.equal(left.y, center.y);
      assert.equal(center.x * 2 + center.width, page.viewportSize().width);
      assert.equal(await strip.locator('.clock button').count(), 4);
      assert.deepEqual(await dock.locator('button').evaluateAll(nodes => nodes.map(el => el.title)),
        ['设置', '镜头预设', '镜头复位', '全屏', '自动环绕']);
    };
    const button = name => gallery.getByRole('button', {name, exact: true});
    await checkWeatherDock();
    await button('自动环绕').click();
    await button('暂停环绕').waitFor();
    await gallery.locator('canvas.scene').click();
    await button('自动环绕').waitFor();
    await button('清晨').click();
    assert.equal(await button('清晨').getAttribute('aria-pressed'), 'true');
    await button('天气').click();
    const weather = gallery.locator('.weather');
    await weather.locator('.head button:focus').waitFor();
    await button('大雨').click();
    await engine.waitForFunction(() => {
      const stats = JSON.parse(document.querySelector('canvas.scene').dataset.stats);
      return stats.rain > .15 && stats.wet > .05;
    });
    await button('雷雨').click();
    await weather.locator('.picker').click();
    assert.ok(await weather.locator('.panel-main').evaluate(el => el.inert));
    const lightning = weather.getByRole('switch', {name: '闪电'});
    await lightning.click();
    assert.equal(await lightning.getAttribute('aria-checked'), 'false');
    const air = weather.getByRole('slider', {name: '风速'});
    await air.press('Home');
    assert.equal(await air.inputValue(), '0');
    await page.keyboard.press('Escape');
    await weather.locator('.picker:focus').waitFor();
    await button('雪天').click();
    assert.equal(await lightning.count(), 0);
    await engine.waitForFunction(() => JSON.parse(document.querySelector('canvas.scene').dataset.stats).snow > .02);
    await button('晴朗').click();
    await button('清除积水与积雪').click();
    await engine.waitForFunction(() => JSON.parse(document.querySelector('canvas.scene').dataset.stats).snow < .01);
    await button('镜头预设').click();
    await button('二层展厅').click();
    assert.equal(await strip.locator('.roofBtn').getAttribute('aria-pressed'), 'true');
    await engine.waitForFunction(() => JSON.parse(document.querySelector('canvas.scene').dataset.stats).reveal > .9);
    await button('设置').click();
    await button('摄影模式').click();
    await button('导出 PNG').waitFor();
    await arrows.waitFor({state: 'hidden'});
    await page.keyboard.press('Escape');
    await checkWeatherDock();
    await page.keyboard.press('r');
    await engine.waitForFunction(() => JSON.parse(document.querySelector('canvas.scene').dataset.stats).reveal < .01);
    await next.click();
    await idle.waitFor();
    const blossom = page.frameLocator('#blossom-scene iframe');
    await playButton('暂停场景动态').click();
    await blossom.locator('canvas[data-paused]').waitFor();
    const species = await openPanel(blossom);
    await checkPanel(species);
    assert.equal(await species.locator('[data-chosen]').textContent(), '玫瑰');
    for (const name of ['牡丹', '大丽花', '玫瑰']) {
      await species.getByRole('button', { name, exact: true }).click();
      await blossom.locator('canvas[aria-label*="' + name + '"]').waitFor();
      assert.equal(await species.locator('[data-chosen]').textContent(), name);
    }
    await playButton('播放场景动态').click();
    await blossom.locator('canvas:not([data-paused])').waitFor();
    await next.click();
    await idle.waitFor();
    await navShown();
    await checkGlass(tools);
    assert.ok(await fruit.isVisible());
    await playback.waitFor({ state: 'hidden' });
    assert.deepEqual(await tools.boundingBox(), toolsBox);
    assert.equal(await page.locator('.about-scene iframe').count(), 0);
    await previous.click();
    await idle.waitFor();
    assert.equal(await page.locator('#blossom-scene').getAttribute('data-state'), 'ready');
    await previous.click();
    await idle.waitFor();
    assert.equal(await museum.getAttribute('data-state'), 'ready');
    await checkWeatherDock();
    await previous.click();
    await idle.waitFor();
    assert.ok(await bloom.isVisible());
    assert.equal(await bloom.getAttribute('data-state'), 'ready');
    await previous.click();
    await idle.waitFor();
    assert.ok(await atrium.isVisible());
    await navHidden();
    for (const name of ['aureum-museum', 'luminous-atrium', 'bloom-signal', 'infinite-blossom']) {
      assert.equal(requests.filter(url => url.includes(name)).length, 1, name + ' should reuse its document');
    }
    assert.equal(workers.filter(url => url.startsWith('blob:')).length, 1);
  } finally {
    await browser.close();
  }
})();
