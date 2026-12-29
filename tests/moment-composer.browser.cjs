// Run with Hugo on port 4320. Supabase and uploads are isolated from production.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const origin = 'http://127.0.0.1:4320';
const user = {id:'00000000-0000-0000-0000-000000000001',app_metadata:{provider:'github'},user_metadata:{}};

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
  const errors=[],writes=[],searches=[];
  try {
    const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1360,height:840},colorScheme:'dark'});
    page.setDefaultTimeout(5500);
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
    const source=await (await page.request.get(origin+'/js/supabase.js')).text();
    const project=source.match(/https:\/\/([\w-]+)\.supabase\.co/)[1];
    await page.addInitScript(({project,user})=>{
      localStorage.theme='dark';
      localStorage.setItem('sb-'+project+'-auth-token',JSON.stringify({user,access_token:'local-test',
        refresh_token:'test',expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer'}));
    },{project,user});
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin===origin) return route.continue();
      const mapResult=json=>route.fulfill({headers:{'Access-Control-Allow-Origin':origin},json});
      if(url.hostname==='overpass-api.de'){
        assert.match(url.searchParams.get('data'),/around:1200,32\.0000,118\.0000/);
        return mapResult({elements:[
          {nodes:[1,2,3,4,1],tags:{name:'测试校区','addr:street':'学府路','addr:housenumber':'12'},
            bounds:{minlat:31.99,maxlat:32.01,minlon:117.99,maxlon:118.01},
            geometry:[{lat:31.99,lon:117.99},{lat:32.01,lon:117.99},{lat:32.01,lon:118.01},{lat:31.99,lon:118.01},{lat:31.99,lon:117.99}]},
          ...Array.from({length:15},(_,i)=>({center:{lat:32+i/5000,lon:118},tags:{name:(i+1)+'号楼'}})),
          {lat:32.00003,lon:118,tags:{name:'1号楼'}}
        ]});
      }
      if(url.hostname==='nominatim.openstreetmap.org'){
        searches.push(url.searchParams.get('q'));
        assert(!url.searchParams.has('lat'));
        return mapResult([{name:'湖畔图书馆',display_name:'湖畔图书馆, 城西路, 杭州',lat:'30.2',lon:'120.1'}]);
      }
      if(!url.hostname.endsWith('.supabase.co'))return route.abort();
      const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST, GET, DELETE, OPTIONS'};
      if(req.method()==='OPTIONS')return route.fulfill({headers,status:204});
      const send=json=>route.fulfill({headers,status:200,json});
      if(url.pathname.endsWith('/user'))return send(user);
      if(url.pathname.endsWith('/get_my_profile'))return send([{id:user.id,display_name:'Levia',role:'superadmin',account_status:'active',avatar_url:'/media/avatars/b0d81dfa-e932-4b34-b3c3-cbab0cf32f90/avatar.webp'}]);
      assert(!url.pathname.includes('habit_'));
      if(url.pathname.endsWith('/moments')){
        if(req.method()==='POST'){writes.push(req.postDataJSON());return send(req.postDataJSON())}
        return send(Array.from({length:12},(_,i)=>({id:require('node:crypto').randomUUID(),user_id:user.id,
          created_at:new Date(Date.now()-i*3600000).toISOString(),content:'周末，沿着湖边散步。',profiles:{display_name:'Levia'},moment_likes:[],moment_comments:[]})));
      }
      return send([]);
    });
    await page.goto(origin+'/moments/');
    await page.waitForSelector('#momentsFab.is-visible');
    await page.waitForSelector('[data-moment-id]');
    await page.evaluate(()=>window.scrollTo({top:420,behavior:'instant'}));
    await page.waitForTimeout(450);
    const offset=await page.evaluate(()=>scrollY);
    await page.click('#momentsFab');
    await page.waitForSelector('#mcDialog.expanded');
    await page.waitForTimeout(510);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'mcInput');
    assert.match(await page.locator('#mcDialog').evaluate(el=>getComputedStyle(el,'::backdrop').backdropFilter),/blur/);
    const time=()=>page.evaluate(()=>new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date()));
    assert.equal(await page.innerText('#mcClock'),await time());
    assert(await page.locator('.mc-actions .mc-audience').isVisible());
    if(process.env.OUTPUT)await page.screenshot({path:process.env.OUTPUT+'/moments.png'});
    await page.fill('#mcInput','local test');
    await page.click('#mcCancelBtn');
    await page.mouse.click(20,50);
    await page.waitForSelector('#mcDialog.expanded');
    assert.equal(await page.inputValue('#mcInput'),'local test');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#mcDialog',{state:'hidden'});
    assert.equal(await page.evaluate(()=>scrollY),offset);
    await page.click('#momentsFab');
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.click('#mcChooseFiles')]);
    await picker.setFiles('static/images/pwa-180.png');
    await page.waitForSelector('#mcMediaList img');
    await page.dispatchEvent('#mcFileInput','cancel',{bubbles:true,cancelable:false});
    assert(await page.isVisible('#mcDialog.expanded'));
    assert.equal(await page.inputValue('#mcInput'),'local test');
    assert.equal(await page.locator('#mcMediaList img').count(),1);
    await page.click('#mcMediaList .mm-remove');
    await page.click('#mcLocAdd');
    await page.waitForSelector('#mcLocPanel');
    await page.fill('#mcLocSearch','杭州');
    await page.click('#mcLocList .mlp-custom');
    assert.equal(await page.innerText('#mcLocName'),'杭州');
    await page.click('#mcLocRemove');
    await page.setViewportSize({width:390,height:844});
    await page.waitForSelector('#mcDialog.expanded #mcInput');
    assert.equal(await page.inputValue('#mcInput'),'local test');
    assert.equal(await page.innerText('#mcClock'),await time());
    assert(await page.locator('#momentsComposer').evaluate(el=>el.scrollWidth===el.clientWidth));
    await page.click('#mcCancelBtn');
    await page.waitForSelector('#mcDialog',{state:'hidden'});
    await page.evaluate(()=>window.scrollTo({top:700,behavior:'instant'}));
    await page.waitForSelector('[data-scroll-indicator].is-visible');
    assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).scrollbarWidth),'none');
    assert.deepEqual(await page.locator('#momentsFab').boundingBox(),{x:326,y:781,width:48,height:48});
    const mobileOffset=await page.evaluate(()=>scrollY);
    await page.click('#momentsFab');
    await page.waitForSelector('#mcDialog.expanded');
    assert.equal(await page.inputValue('#mcInput'),'local test');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'mcInput');
    await page.fill('#mcInput','长文测试\n'.repeat(40));
    await page.locator('#mcInput').evaluate(el=>el.scrollTop=100);
    await page.waitForSelector('#mcDialog .site-scroll-indicator.is-visible');
    assert.equal(await page.locator('#mcInput').evaluate(el=>getComputedStyle(el).scrollbarWidth),'none');
    assert.equal(await page.evaluate(()=>scrollY),mobileOffset);
    await page.fill('#mcInput','local test');
    await page.context().setGeolocation({latitude:32,longitude:118});
    await page.context().grantPermissions(['geolocation']);
    await page.click('#mcLocAdd');
    await page.waitForSelector('#mcLocList .mlp-item:not(.mlp-custom)');
    await page.waitForFunction(()=>document.querySelector('#mcLocPanel').offsetHeight>120);
    const bounds=await page.evaluate(()=>{
      const panel=document.querySelector('#mcLocPanel'),toggle=document.querySelector('#mcLocAdd');
      const before=panel.offsetHeight;
      toggle.click();
      const closing=panel.offsetHeight;
      toggle.click();
      return [before,closing,panel.offsetHeight];
    });
    assert.deepEqual(bounds,[bounds[0],bounds[0],bounds[0]]);
    await page.waitForFunction(()=>!document.querySelector('#mcLocPanel').getAnimations().length);
    assert.equal(await page.innerText('#mcLocStatus'),'');
    assert.equal(await page.innerText('#mcLocateBtn'),'');
    assert.equal(await page.locator('#mcLocList .mlp-item').count(),16);
    assert.match(await page.locator('#mcLocList .mlp-item').filter({hasText:' · 1号楼'}).innerText(),/测试校区 · 1号楼\n学府路12号/);
    await page.locator('#mcLocList').evaluate(el=>el.scrollTop=100);
    await page.waitForSelector('.mc-place-results .site-scroll-indicator.is-visible');
    assert(!await page.locator('.note-morph > .site-scroll-indicator').evaluate(el=>el.classList.contains('is-visible')));
    await page.fill('#mcLocSearch','图书馆');
    assert.equal(searches.length,0);
    await page.press('#mcLocSearch','Enter');
    await page.click('.mc-place-match .mlp-item');
    assert.deepEqual(searches,['图书馆']);
    assert.equal(await page.innerText('#mcLocName'),'湖畔图书馆');
    assert.equal(await page.innerText('#mcLocAddress'),'城西路, 杭州');
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.dispatchEvent('#mcFileInput','cancel',{bubbles:true,cancelable:false});
    assert(await page.isVisible('#mcDialog.expanded'));
    assert.equal(await page.innerText('#mcLocName'),'湖畔图书馆');
    await page.click('#mcLocAdd');
    await page.keyboard.press('Escape');
    assert.equal(await page.getAttribute('#mcLocAdd','aria-expanded'),'false');
    assert(await page.isVisible('#mcDialog'));
    await page.setViewportSize({width:1360,height:840});
    await page.waitForSelector('#mcDialog.expanded');
    const sent = page.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).pathname==='/rest/v1/moments');
    await page.click('#mcPublishBtn');
    await sent;
    await page.waitForSelector('#mcDialog',{state:'hidden'});
    await page.click('#momentsFab');
    assert.equal(await page.inputValue('#mcInput'),'');
    assert.equal(writes.length,1);
    assert.equal(writes[0].content,'local test');
    assert.deepEqual(writes[0].location,{name:'湖畔图书馆',lat:30.2,lng:120.1});
    assert.deepEqual(errors,[]);
    console.log('PASS desktop composer, reversal, scroll, attachments, location, mobile layout, isolated public publish');
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
