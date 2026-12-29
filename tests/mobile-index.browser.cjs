// Read-only smoke test against a Hugo build or a deployed site.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const origin = process.env.ORIGIN || 'http://127.0.0.1:4320';

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN});
  try {
    const page = await browser.newPage({viewport:{width:390,height:610},hasTouch:true,
      isMobile:true,colorScheme:'dark',serviceWorkers:'block'});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await page.route('**/*', route => {
      const req = route.request();
      if (new URL(req.url()).origin !== origin || req.method() !== 'GET') return route.abort();
      return route.continue();
    });
    const shot = name => process.env.OUTPUT && page.screenshot({path:process.env.OUTPUT+'/'+name+'.png'});
    const toggle = page.locator('#mobileMenuToggle');
    const menu = page.locator('#mobileDrawerMenu');
    const drawer = page.locator('#mobileDrawer');
    const closed = async () => {
      await drawer.waitFor({state:'hidden'});
      assert(await page.evaluate(()=>!document.querySelector('#main').inert && document.body.style.overflow!=='hidden'));
    };
    await page.goto(origin+'/moments/?index-check='+Date.now());
    await toggle.tap();
    await page.waitForTimeout(90);
    await toggle.tap();
    await toggle.tap();
    await page.waitForTimeout(750);
    assert(await page.evaluate(()=>document.querySelector('#main').inert));
    assert.deepEqual(await menu.locator('>*').allTextContents(),['动态','感知','追踪','归档','搜索','标签','关于','更多']);
    const style = await menu.evaluate(el => {
      const row = getComputedStyle(el.children[1]);
      return [row.fontSize,row.fontWeight,row.height,row.opacity,getComputedStyle(el.children[0]).fontWeight,
        getComputedStyle(document.querySelector('#drawerMask')).backdropFilter];
    });
    assert.deepEqual(style,['18px','450','54.5px','1','850','blur(16px)']);
    const box = await menu.boundingBox();
    assert.equal(box.width,125.5);
    assert.equal(box.x,84);
    assert(Math.abs(box.y-102.4)<.1);
    const glass = () => toggle.evaluate(el=>getComputedStyle(el,'::before').backgroundColor);
    assert.equal(await glass(),'rgba(128, 128, 128, 0.4)');
    await shot('index-dark');
    await page.tap('#drawerFanSettings');
    assert(await page.isVisible('#mobileThemeToggle'));
    assert(!await menu.isVisible());
    await page.keyboard.press('Escape');
    await closed();
    assert.equal(await glass(),'rgba(128, 128, 128, 0.4)');
    await toggle.press('Enter');
    await page.keyboard.press('ArrowUp');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'drawerFanSettings');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'mobileMenuToggle');
    const noRing = () => toggle.evaluate(el=>getComputedStyle(el).outlineStyle==='none' && getComputedStyle(el).boxShadow==='none');
    assert(await noRing());
    await page.keyboard.press('Escape');
    await closed();
    assert(await noRing());

    const cdp = await page.context().newCDPSession(page);
    const touch = (type,x,y) => cdp.send('Input.dispatchTouchEvent',{type,touchPoints:x ? [{x,y}] : []});
    const grip = await toggle.boundingBox();
    assert.equal(grip.height,83);
    assert.equal(grip.width,55);
    const mid = grip.y+grip.height/2;
    for (const cancel of ['touchCancel','touchEnd',null]) {
      await touch('touchStart',9,mid);
      await touch('touchMove',14,box.y+54.5*2.5);
      await menu.locator('a.is-preview[href*="/habits/"]').waitFor();
      if (cancel==='touchEnd') await touch('touchMove',9,mid);
      await touch(cancel || 'touchEnd');
      if (cancel) {
        await closed();
        assert.equal(new URL(page.url()).pathname,'/moments/');
      }
    }
    await page.waitForURL('**/habits/');
    await page.waitForSelector('#journal[inert]');
    assert.equal(await page.textContent('#habit-lock'),'This page is private.');
    await page.emulateMedia({reducedMotion:'reduce',colorScheme:'light'});
    await page.evaluate(()=>document.documentElement.dataset.theme='light');
    for (const [width,height] of [[320,568],[390,844],[430,932],[768,320]]) {
      await page.setViewportSize({width,height});
      await toggle.tap();
      await page.waitForSelector('#mobileDrawer.is-open');
      const rect = await menu.boundingBox();
      assert(rect.y>=9 && rect.y+rect.height<=height-9);
      assert(await menu.evaluate(el=>!el.getAnimations({subtree:true}).length && document.documentElement.scrollWidth<=innerWidth));
      assert.equal(await glass(),'rgba(128, 128, 128, 0.4)');
      assert(await noRing());
      await shot('index-light-'+width);
      await page.touchscreen.tap(width-12,60);
      await closed();
    }
    await toggle.tap();
    await menu.locator('a[href*="/archives/"]').tap();
    await page.waitForURL('**/archives/');
    await page.setViewportSize({width:769,height:800});
    assert(await toggle.isHidden());
    await page.setViewportSize({width:1280,height:800});
    assert(await toggle.isHidden());
    assert(await page.isVisible('#siteHeader'));
    assert.deepEqual(errors,[]);
    console.log('PASS',origin,'index parameters, touch selection and cancellation, keyboard, settings, reversal, guest, viewport sizes, reduced motion');
  } finally { await browser.close(); }
})();
