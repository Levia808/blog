// Read-only checks against a local Hugo build. External services are not required.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const origin = process.env.ORIGIN || 'http://127.0.0.1:1313';

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROME_BIN});
  try {
    const page = await browser.newPage({viewport: {width: 1280, height: 800},
      colorScheme: 'dark', serviceWorkers: 'block'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(8000);
    await page.route('**/*', route => {
      const req = route.request();
      return new URL(req.url()).origin === origin && req.method() === 'GET' ? route.continue() : route.abort();
    });
    const header = page.locator('#siteHeader');
    const hero = page.locator('.levia-hero');
    const tray = () => header.evaluate(el => getComputedStyle(el, '::before').content !== 'none');
    const checkMark = async selector => {
      const corner = await page.locator(selector + ' .nav-mark use').first().boundingBox();
      assert(Math.abs(corner.x - corner.y) < 0.5, 'The visible mark should have equal top and left insets');
    };
    const spacing = () => header.locator('.nf-link').evaluateAll(links =>
      links[1].getBoundingClientRect().left - links[0].getBoundingClientRect().left);
    await page.goto(origin + '/', {waitUntil: 'domcontentloaded'});
    await hero.locator('.intro').waitFor({state:'visible'});
    await hero.locator('.intro').waitFor({state:'hidden'});
    assert(await page.locator('.blog-home article').count());
    assert.equal(await page.locator('#material').getAttribute('aria-pressed'), 'false');
    const anchor = page.locator('#fpWheelAnchor');
    await anchor.waitFor();
    const dock = await anchor.boundingBox();
    assert.equal(dock.width, 35);
    assert.equal(dock.height, 118);
    assert(Math.abs(dock.y + dock.height / 2 - page.viewportSize().height * .516) < 1);
    const expanded = await spacing();
    await checkMark('#siteHeader');
    assert(expanded > 100);
    assert(!await tray());
    await header.locator('.nav-mark').hover();
    assert(await header.locator('.nav-mark').evaluate(el => el.getAnimations({subtree: true}).length > 0));
    assert(!await tray());
    const mid = page.viewportSize().height * .32;
    await page.evaluate(y => scrollTo({top: y, behavior: 'instant'}), mid);
    await header.locator('.nf-link').first().hover();
    assert(!await tray());
    await page.evaluate(() => scrollTo({top: 0, behavior: 'instant'}));
    await page.click('#material');
    assert.equal(await page.locator('#material').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.nav-tone').count(), 0);
    assert.equal(await page.locator('#motion, #replay').count(), 0);
    await page.reload({waitUntil: 'domcontentloaded'});
    await hero.locator('.intro').waitFor({state: 'visible'});
    await page.keyboard.press('Escape');
    assert(!await hero.locator('.intro').isVisible());
    await page.click('.levia-hero .down');
    await page.waitForFunction(() => document.querySelector('#latest-posts').getBoundingClientRect().top <= 110);
    assert(await header.evaluate(el => el.classList.contains('is-collapsed')));
    assert(await spacing() < expanded);
    await header.hover();
    assert(!await tray());
    assert.equal(await header.evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
    assert(await page.locator('#navLoginBtn').isVisible());
    await header.locator('a[href="/archives/"]').click();
    await page.waitForURL('**/archives/');
    assert.equal(await page.locator('.levia-hero, script[src*="home-hero"]').count(), 0);
    assert.equal(await page.locator('script[src*="image-reveal"], [data-image-palette], canvas.image-reveal').count(), 0);
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    await page.emulateMedia({reducedMotion: 'reduce'});
    await page.setViewportSize({width:390, height:844});
    await page.goto(origin + '/');
    assert(await page.locator('#siteHeaderMobile .nav-mark').isVisible());
    await checkMark('#siteHeaderMobile');
    assert(!await page.isVisible('.intro'));
    assert.equal(await page.locator('#motion, #replay').count(), 0);
    assert(!await page.isVisible('.mobile-dock'));
    assert(await page.isVisible('#mobileMenuToggle'));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await page.click('#mobileMenuToggle');
    await page.click('#drawerFanSettings');
    await page.click('#mobileThemeToggle');
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
    await page.goto(origin + '/#latest-posts');
    await page.waitForFunction(() => scrollY > 600);
    // Exercise the account disclosure with local fixture data only.
    await page.setViewportSize({width:1280, height:800});
    await page.goto(origin + '/#welcome');
    const avatar = page.locator('#userMenuTrigger');
    const panel = page.locator('#userDropdown');
    assert(await avatar.isHidden());
    await page.evaluate(() => {
      window.Auth.user = async () => ({id: 'fixture', email: 'reader@example.com'});
      window.Admin = undefined;
      window.Profile.get = async () => ({role: 'reader'});
      window.BlogAuth.updateUI();
    });
    await avatar.hover();
    await panel.waitFor();
    assert.equal(await page.locator('#rim').count(), 1);
    assert.equal(await panel.locator('.dm-rim rect').getAttribute('stroke'), 'url(#rim)');
    if (!await page.locator('.liquid-chrome.unavailable').count()) {
      await page.waitForSelector('#userDropdown.mercury-glass');
    }
    assert(await page.isHidden('#adminLink'));
    assert(await page.isHidden('#cmsLink'));
    await page.click('#themeToggleMenu');
    assert.equal(await page.evaluate(() => localStorage.theme), 'dark');
    await page.mouse.move(500, 490);
    await panel.waitFor({state:'hidden'});
    await avatar.press('ArrowDown');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '/profile/');
    await page.keyboard.press('Escape');
    await panel.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(() => document.activeElement.id), 'userMenuTrigger');
    assert.deepEqual(errors, []);
    console.log('PASS', origin, 'opening, navigation, material, account panel, theme, posts, mobile, reduced motion and anchors');
  } finally { await browser.close(); }
})();
