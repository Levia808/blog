// Run against a local Hugo server with Playwright available to Node.
// External requests are blocked. GitHub, media storage and audio use test fixtures.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const catalog = require('../music-api/journal/test/film-catalog.json');
const music = require('../data/perception.json');
const initialAlbum = music.albums.slice(0, music.startIndex).filter(a=>!a.hidden).length;
const url = 'http://127.0.0.1:1313/perception/';
const cd = '.collection-switch [data-section=cd]';
const vhs = '.collection-switch [data-section=vhs]';
const active = (page, name) => page.waitForSelector('.perception-page[data-active=' + name + ']:not([data-transitioning]):not([data-loading-target])');
const film = page => page.locator('.film-object[aria-current]').getAttribute('data-film');
const errors = [];
async function open(browser, extra = {}) {
  const page = await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:'block',colorScheme:'dark',...extra});
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => route.request().url().startsWith('http://127.0.0.1:1313/') ? route.continue() : route.abort());
  return page;
}

async function navigation(browser) {
  const page = await open(browser);
  const requests = [];
  page.on('request', request => {
    if (/perception-films|perception\/films/.test(request.url())) requests.push(request.url());
  });
  let resolvePoster;
  const gate = new Promise(resolve => { resolvePoster = resolve; });
  await page.route('**/preview/blade-runner-2049*.webp', async route => {
    await gate;
    await route.continue();
  });
  await page.goto(url);
  await page.waitForSelector('.disc-archive:not([data-loading])');
  assert.ok(await page.locator('.film-loading').isHidden());
  assert.equal(await page.locator('.film-object').count(), 0);
  assert.equal(requests.length, 0);
  await page.click(vhs);
  await page.click(vhs);
  await page.waitForSelector('.film-object', {state:'attached'});
  assert.equal(await page.locator('.perception-page').getAttribute('data-active'), 'cd');
  assert.ok(await page.isVisible('.film-loading'));
  await page.click(cd);
  resolvePoster();
  await page.waitForFunction(() => [...document.querySelectorAll('.vhs-art img')].every(img => img.naturalWidth));
  await page.waitForTimeout(350);
  await active(page,'cd');
  await page.click(vhs);
  await page.waitForTimeout(230);
  const y = () => page.locator('.collection-track').evaluate(el => el.getBoundingClientRect().y);
  const mid = await y();
  assert.ok(mid < 68 && mid > -764);
  await page.click(cd);
  assert.ok(Math.abs(mid - await y()) < 360);
  await page.click(vhs);
  await active(page,'vhs');
  assert.ok(await page.locator('.film-loading').isHidden());
  assert.equal(requests.filter(x=>x.endsWith('.js')).length,1);
  assert.equal(requests.filter(x=>x.endsWith('.css')).length,1);
  assert.equal(await film(page), '2');
  const tick = page.locator('.film-archive .disc-ruler').getByText('2014', {exact:true});
  await tick.click();
  assert.equal(await film(page), '1');
  await tick.click();
  assert.equal(await film(page), '4');
  for (let i=0; i<4; ++i) await page.keyboard.press('ArrowLeft');
  assert.equal(await film(page),'0');
  assert.equal(await page.locator('.film-archive .disc-ruler [aria-current]').textContent(),'1993');
  await page.locator('.film-object[aria-current]').focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.filmAction),'close');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.film),'0');
  await page.waitForTimeout(700);
  assert.equal(await page.locator('[data-extracted]').count(),0);
  await page.mouse.move(720,390);
  await page.mouse.down();
  await page.mouse.move(573,390,{steps:9});
  await page.waitForTimeout(120);
  await page.mouse.up();
  assert.equal(await film(page),'1');
  assert.ok(!await page.isVisible('.film-detail'));
  await page.waitForTimeout(700);
  await page.mouse.move(720,390);
  await page.mouse.wheel(0,100);
  await page.waitForFunction(() => document.querySelector('.film-object[aria-current]').dataset.film === '2');
  await page.waitForTimeout(700);
  await page.mouse.click(720,390);
  await page.waitForSelector('.film-detail:not([inert])');
  await page.click('[data-film-action=flip]');
  await page.waitForTimeout(660);
  await page.click(cd);
  await active(page,'cd');
  assert.equal(await page.locator('.jewel[aria-current]').getAttribute('data-album'),String(initialAlbum));
  await page.click('.disc-info [data-action=inspect]');
  await page.click('[data-action=lid]');
  await page.click(vhs);
  await active(page,'vhs');
  assert.equal(await page.locator('[data-film-action=flip]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#film-detail-title').textContent(),catalog.films[2].title);
  await page.keyboard.press('Escape');
  await page.click(cd);
  await active(page,'cd');
  assert.equal(await page.locator('[data-action=lid]').getAttribute('aria-pressed'),'true');
  await page.click('[data-action=back]');
  await page.mouse.move(1030,120);
  await page.mouse.wheel(0,110);
  await active(page,'vhs');
  await page.setViewportSize({width:1024,height:768});
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(()=>document.body.scrollWidth),1024);
  assert.equal(await film(page),'2');
  await page.close();
  console.log('Desktop: deferred requests, cancellation, reversal, repeated years, drag, wheel, detail and CD state passed');
}

async function touch(browser) {
  const page = await open(browser,{viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  const session = await page.context().newCDPSession(page);
  async function swipe(x,y,dx,dy) {
    const point = n => [{x:x+dx*n,y:y+dy*n}];
    await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:point(0)});
    for (let i=1; i<=8; i++) await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:point(i/8)});
    await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }
  await page.goto(url);
  await page.waitForSelector('.disc-archive:not([data-loading])');
  await swipe(190,390,67,-170);
  await active(page,'vhs');
  await swipe(200,320,-105,0);
  assert.equal(await film(page),'3');
  assert.equal(await page.locator('.perception-page').evaluate(e => e.getAnimations({subtree:true}).length),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  await page.tap('[data-film-title]');
  await page.tap('[data-film-action=flip]');
  assert.equal(await page.locator('[data-film-action=flip]').getAttribute('aria-pressed'),'true');
  await page.tap('[data-film-action=close]');
  assert.ok(await page.locator('.film-detail').isHidden());
  await swipe(185,255,0,175);
  await active(page,'cd');
  assert.equal(await page.locator('.jewel[aria-current]').getAttribute('data-album'),String(initialAlbum));
  await page.close();
  console.log('Touch: emulated vertical and horizontal gestures, tap, reduced motion passed');
}

async function recovery(browser) {
  const page=await open(browser,{reducedMotion:'reduce'});
  await page.route('**/js/perception-films.*.js', route=>route.abort(), {times:1});
  await page.route('**/preview/paper/*.webp', route=>route.fulfill({status:404,body:''}));
  await page.route('**/preview/blade-runner-2049*.webp', route=>route.fulfill({status:404,body:''}));
  await page.goto(url+'#film-collection');
  await page.waitForSelector('.collection-error');
  await page.click(vhs);
  await active(page,'vhs');
  assert.equal(await film(page),'2');
  assert.ok(await page.locator('.film-object[aria-current] img').isHidden());
  assert.equal(await page.locator('[data-film-title]').textContent(),catalog.films[2].title);
  const neighbor = await page.evaluate(()=>JSON.parse(document.querySelector('#film-data').textContent)[1]);
  if (neighbor.originalPoster) {
    const image = page.locator('.film-object[data-film="1"] .vhs-art img');
    assert.equal(await image.getAttribute('src'),neighbor.originalPoster);
    assert.ok(await image.isVisible());
  }
  await page.close();
  console.log('Failed module retry, deep link and missing poster passed');
}

async function audio(browser) {
  const page=await open(browser);
  // 15 s of silence. Exercise an actual audio element without contacting a service.
  const samples = 15*8000, wav = Buffer.alloc(44+samples,128);
  wav.write('RIFF'); wav.writeUInt32LE(samples+36,4); wav.write('WAVEfmt ',8);
  wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(8000,24); wav.writeUInt32LE(8000,28);
  wav.writeUInt16LE(1,32); wav.writeUInt16LE(8,34); wav.write('data',36); wav.writeUInt32LE(samples,40);
  let count = 0;
  await page.route('**/api/netease/playlist?**',route=>route.fulfill({
    headers:{'Access-Control-Allow-Origin':'*'},json:{tracks:[{id:music.albums[music.startIndex].tracks[0].id,url:'https://fixture.invalid/test.wav'}]}
  }));
  await page.route('https://fixture.invalid/test.wav',route=>{
    count++;
    return route.fulfill({contentType:'audio/wav',body:wav});
  });
  await page.goto(url);
  await page.waitForSelector('.disc-archive:not([data-loading])');
  await page.click('.disc-caption [data-action=tracks]');
  await page.click('.liner-list li button');
  const currentTime = () => page.locator('.liner-player audio').evaluate(a=>a.paused ? -1 : a.currentTime);
  await page.waitForFunction(()=>document.querySelector('.liner-player audio').currentTime>.2);
  const start=await currentTime();
  await page.click('.sheet-switch');
  await active(page,'vhs');
  const during=await currentTime();
  await page.click(cd);
  await active(page,'cd');
  await page.waitForSelector('.disc-sheet[open]');
  const end=await currentTime();
  assert.ok(start>0 && during>start && end>during);
  assert.equal(count,1);
  await page.click('[data-action=close]');
  await page.waitForFunction(()=>!document.querySelector('.liner-player audio').hasAttribute('src'));
  await page.close();
  console.log('Audio: uninterrupted local fixture, single load, seconds', start,during,end);
}

async function admin(browser) {
  const page = await open(browser);
  // Exercise the built panel and its actual editor against in-memory adapters.
  // No login, repository request, file upload or real commit.
  const adminUrl = new URL('../admin/', url).href;
  const html = await (await page.request.get(adminUrl)).text();
  const panel = html.match(/<section[^>]+data-admin-panel="perception-films"[\s\S]*?<\/section>/)[0];
  await page.route(adminUrl, r => r.fulfill({contentType:'text/html', body:panel}));
  await page.goto(adminUrl);
  await page.addStyleTag({url:'/css/blog-dialog.css'});
  await page.addScriptTag({url:'/js/blog-dialog.js'});
  await page.addScriptTag({url:'/js/perception-films-data.js'});
  await page.evaluate(async data => {
    const panel = document.querySelector('.film-admin');
    panel.hidden = false;
    const {mount} = await import(panel.dataset.editor);
    window.uploads = [];
    window.GitHubMedia = {from:()=>({
      uploadBatch:async entries => {
        window.uploads = entries.map(entry=>[entry.path,entry.file.type]);
        return {};
      },
      getPublicUrl:path=>({data:{publicUrl:'/media/' + path}})
    })};
    mount(panel,{
      getGhToken:()=>true, showToast:()=>{},
      base64Decode:value=>value, base64Encode:value=>value,
      ghFetch:async (_, options) => {
        if (options.method !== 'PUT') return {sha:'first',content:JSON.stringify(data)};
        const body = JSON.parse(options.body);
        window.saved = {sha:body.sha, ...JSON.parse(body.content)};
        return {content:{sha:'second'},commit:{sha:'fixture'}};
      }
    });
  },catalog);
  await page.waitForSelector('#filmAdminList button');
  assert.equal(await page.inputValue('[data-film-field=title]'),catalog.films[2].title);
  await page.fill('#filmAdminQuery','Nolan');
  assert.equal(await page.locator('#filmAdminList button').count(),1);
  await page.click('#filmAdminList button');
  await page.fill('#filmAdminQuery','');
  await page.uncheck('[data-film-field=visible]');
  await page.click('[data-film-new]');
  await page.click('[data-import] [data-manual]');
  await page.fill('[data-film-field=title]','待删除的测试草稿');
  await page.click('[data-film-action=delete]');
  await page.click('.blog-dialog [data-cf-yes]');
  await page.click('[data-film-new]');
  await page.click('[data-film-new-kind=series]');
  await page.fill('[data-film-field=title]','本地测试');
  await page.fill('[data-film-field=detail]','第一行\n第二行');
  await page.click('[data-film-action=move-up]');
  await page.click('[data-film-action=start]');
  const png = await page.locator('#filmAdminStart').screenshot();
  await page.setInputFiles('#filmAdminCoverInput',{name:'fixture.png',mimeType:'image/png',buffer:png});
  await page.click('#filmAdminSave');
  await page.click('.blog-dialog [data-cf-yes]');
  await page.waitForFunction(()=>window.saved);
  const {saved,uploads} = await page.evaluate(()=>({saved:window.saved,uploads:window.uploads}));
  assert.equal(saved.sha,'first');
  assert.equal(saved.films.length,6);
  assert.equal(saved.startIndex,4);
  assert.ok(saved.films[1].hidden);
  assert.equal(saved.films[4].kind,'series');
  assert.equal(saved.films[4].detail,'第一行\n第二行');
  assert.equal(uploads.length,1);
  assert.equal(uploads[0][1],'image/webp');
  assert.equal(saved.films[4].cover,'/media/'+uploads[0][0]);
  await page.close();
  console.log('Admin: built editor search, hide, create, delete, reorder, default, WebP and mock save passed');
}

// A static Pages deployment supports both manual faces with the journal API off.
async function manualPosters(browser) {
  const page = await open(browser);
  const adminUrl = new URL('../admin/', url).href;
  const html = await (await page.request.get(adminUrl)).text();
  const panel = html.match(/<section[^>]+data-admin-panel="perception-films"[\s\S]*?<\/section>/)[0];
  const requests = [];
  page.on('request', request => {
    if (/\/api\/journal\/|tmdb\.org/.test(request.url())) requests.push(request.url());
  });
  await page.route(adminUrl, r => r.fulfill({contentType:'text/html; charset=utf-8',body:panel}));
  await page.goto(adminUrl);
  await page.addStyleTag({url:'/css/blog-dialog.css'});
  await page.addScriptTag({url:'/js/blog-dialog.js'});
  await page.addScriptTag({url:'/js/perception-films-data.js'});
  await page.evaluate(async data => {
    const panel = document.querySelector('.film-admin');
    panel.hidden = false;
    panel.setAttribute('data-journal-offline','');
    window.GitHubMedia = {
      from:()=>({getPublicUrl:path=>({data:{publicUrl:'/media/media/'+path}})}),
      saveFilms:async(json, batch, sha)=>{
        window.saved={catalog:JSON.parse(json),files:batch.map(item=>[item.path,item.file.type]),sha};
        return {content:{sha:'new'},commit:{sha:'fixture'}};
      }
    };
    const {mount}=await import(panel.dataset.editor);
    mount(panel,{getGhToken:()=>true,showToast:()=>{},base64Decode:v=>v,
      ghFetch:async()=>({sha:'initial',content:JSON.stringify(data)})});
  },catalog);
  await page.waitForSelector('#filmAdminList button');
  await page.locator('#filmAdminList button').nth(catalog.startIndex).click();
  await page.click('[data-tab=art]');
  await page.click('[data-posters] > details > summary');
  const images = await page.evaluate(()=>{
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    canvas.width=480;canvas.height=720;
    return [0,1,2].map(i=>{
      ctx.setTransform(i===1?-1:1,0,0,1,i===1?480:0,0);
      ctx.fillStyle='#132231';ctx.fillRect(0,0,480,720);
      ctx.fillStyle='#f0dfbe';
      if(i===2){ctx.beginPath();ctx.arc(220,500,190,0,2*Math.PI);ctx.fill()}
      else ctx.fillRect(28,24,145,544);
      ctx.font='24px sans-serif';ctx.fillText('TEST',225,70);
      return canvas.toDataURL().split(',')[1];
    });
  });
  const faces=page.locator('.poster-face');
  const put=(side,i)=>faces.nth(side).locator('input[type=file]').setInputFiles({
    name:'test.png',mimeType:'image/png',buffer:Buffer.from(images[i],'base64')
  });
  await put(0,0);
  await page.waitForFunction(()=>document.querySelector('[data-progress]').textContent.includes('许可'));
  await page.fill('[data-credit]','TEST');
  await page.check('[data-allowed]');
  await put(0,0);
  await faces.first().locator('img').waitFor({state:'visible'});
  assert(await page.isDisabled('[data-swap]'));
  await put(1,0);
  await page.waitForFunction(()=>document.querySelector('[data-progress]').textContent.includes('不同构图'));
  await put(1,1);
  await page.waitForFunction(()=>document.querySelector('[data-progress]').textContent.includes('过于相似'));
  const retry=page.getByRole('button',{name:'重选背面文件'});
  assert(await retry.isVisible());
  assert.equal(await page.getByRole('button',{name:'重选正面文件'}).count(),0);
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),retry.click()]);
  await picker.setFiles({name:'other.png',mimeType:'image/png',buffer:Buffer.from(images[2],'base64')});
  await faces.last().locator('img').waitFor({state:'visible'});
  await retry.waitFor({state:'hidden'});
  const original=await faces.first().locator('img').getAttribute('src');
  for(const box of [faces.first(),faces.last()])await box.locator('[type=checkbox]').uncheck();
  await page.click('[data-swap]');
  assert.equal(await faces.last().locator('img').getAttribute('src'),original);
  await faces.last().locator('summary').click();
  await faces.last().locator('select').selectOption('cover');
  await page.click('#filmAdminSave');
  await page.click('.blog-dialog [data-cf-yes]');
  await page.waitForFunction(()=>window.saved);
  const {catalog:saved,files,sha}=await page.evaluate(()=>window.saved);
  const f=saved.films[saved.startIndex],pair=f.visual.posters;
  assert.equal(sha,'initial');assert.equal(files.length,2);
  assert.notEqual(pair.front.assetId,pair.back.assetId);
  assert.equal(f.cover,pair.front.url);assert.equal(pair.back.fit,'cover');
  for(const [i,m] of [pair.front,pair.back].entries()){
    assert.equal(m.mode,'manual');assert.equal(m.credit,'TEST');assert(m.reviewed);
    assert.equal(m.url,'/media/media/'+files[i][0]);assert.equal(files[i][1],'image/webp');
  }
  assert.deepEqual(requests,[]);
  await page.close();
  console.log('Static manual upload: consent, exact and mirrored duplicates, preview, locks, swap, fit, both WebPs and catalog in one mock save, no journal API');
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
  try {
    for (const check of [admin,manualPosters,touch,navigation,recovery,audio]) {
      try { await check(browser); }
      catch (e) { errors.push(check.name + ' ' + e.stack); }
    }
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
