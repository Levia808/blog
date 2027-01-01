// Run against the local Hugo server with Playwright and PGlite on NODE_PATH.
// Exercise the site's Supabase client with local identities and the real SQL RPC.
'use strict';
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {fixture, owner, other} = require('./habits-db.test.cjs');
const origin = 'http://127.0.0.1:4320';
const url = origin + '/habits/';

(async () => {
  const {db, rpc, call, query} = await fixture();
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN});
  const errors = [];
  let holdWrite, holdDelete, failDelete = false;
  const privateReads = new WeakMap();
  async function deleteEntry(p,row) {
    await row.locator('.entry-preview').click();
    assert.equal(await p.textContent('#entry-delete span'),'Delete');
    await p.click('#entry-delete');
    await p.click('.blog-dialog [data-cf-yes]');
    await p.waitForSelector('#entry-dialog',{state:'hidden'});
  }
  async function slide(p,fraction=1) {
    const {x,y,width,height} = await p.locator('#quick-track').boundingBox();
    await p.mouse.move(x+height/2,y+height/2);
    await p.mouse.down();
    await p.mouse.move(x+height/2+(width-height)*fraction,y+height/2,{steps:8});
    await p.mouse.up();
  }
  async function checkTimelineColumn(p) {
    const rows = await p.locator('#day-feed article').evaluateAll(items =>
      items.map(item => item.getBoundingClientRect().toJSON()));
    assert(rows.length > 1);
    rows.slice(1).forEach((row,i) => {
      assert.equal(row.x,rows[0].x);
      assert.equal(row.width,rows[0].width);
      assert(row.top >= rows[i].bottom);
    });
  }
  async function reveal(p) {
    await p.waitForSelector('#habit-reveal');
    assert(await p.isVisible('#journal[inert]'));
    assert(await p.isHidden('#note-open'));
    assert(await p.isHidden('#habit-quick'));
    assert.deepEqual(privateReads.get(p),[]);
    assert(!((await p.content()).includes('私密测试')));
    await p.focus('#habit-reveal');
    await p.keyboard.press('Enter');
    await p.waitForSelector('#journal:not([inert])');
    assert(await p.isHidden('#habit-reveal'));
    assert.equal(privateReads.get(p)[0],'habit_journal');
  }
  async function open(id, mobile=false, hash='') {
    const p = await browser.newPage({serviceWorkers:'block', reducedMotion:'reduce', colorScheme:mobile?'light':'dark',
      viewport:mobile ? {width:390,height:844} : {width:1440,height:930}});
    p.setDefaultTimeout(5000);
    privateReads.set(p,[]);
    p.on('pageerror', e => errors.push(e.message));
    const user = {id, email:'local@example.test',app_metadata:{provider:'github'},user_metadata:{}};
    await p.route('**/*',async route => {
      const req = route.request(), target = new URL(req.url());
      if (target.origin === origin) return route.continue();
      if (!target.hostname.endsWith('.supabase.co')) return route.abort();
      const headers = {'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'*',
        'Access-Control-Allow-Methods':'POST, GET, DELETE, OPTIONS'};
      if (req.method()==='OPTIONS') return route.fulfill({headers,status:204});
      const send = (json,status=200) => route.fulfill({headers,status,json});
      if (target.pathname.endsWith('/is_habit_owner')) {
        assert(id);
        return send(await call(id,'is_habit_owner'));
      }
      if (/\/rpc\/habit_|\/habit-photos\//.test(target.pathname)) {
        privateReads.get(p).push(target.pathname.split('/').at(-1));
      }
      if (target.pathname.endsWith('/user')) return send(user);
      if (target.pathname.endsWith('/logout')) return send({});
      if (target.pathname.includes('/storage/v1/object/')) {
        assert.equal(id,owner);
        assert.match(target.pathname,/\/object\/(authenticated\/)?habit-photos(\/|$)/);
        const path = target.pathname.split('habit-photos/')[1];
        if (req.method()==='POST') {
          await query(id,"insert into storage.objects values('habit-photos',$1)",[path]);
          return send({Key:'habit-photos/'+path});
        }
        if (req.method()==='DELETE') {
          for (const path of req.postDataJSON().prefixes) {
            await query(id,'delete from storage.objects where name=$1',[path]);
          }
          return send([]);
        }
        assert.equal((await query(id,'select * from storage.objects where name=$1',[path])).length,1);
        return route.fulfill({headers,path:'static/images/pwa-180.png',contentType:'image/png'});
      }
      if (/\/rpc\/habit_(day|add_note|remove_note)$/.test(target.pathname)) {
        assert.equal(id,owner);
        if (target.pathname.endsWith('/habit_remove_note')) {
          if (failDelete) return send({message:'Deletion failed'},500);
          if (holdDelete) await holdDelete;
        }
        return send(await call(id,target.pathname.split('/').at(-1),req.postDataJSON()));
      }
      assert(!target.pathname.endsWith('/moments'), 'No public writes from the tracker');
      if (target.pathname.endsWith('/habit_journal')) {
        assert(id);
        assert.equal(req.headers().authorization,'Bearer local-test');
        const {p_revision,p_habits} = req.postDataJSON() || {};
        if (p_habits && holdWrite) await holdWrite;
        try {return send(await rpc(id,p_revision,p_habits));}
        catch(e) {return send({code:e.code,message:e.message},e.code==='42501'?403:409);}
      }
      return send([]);
    });
    if (id) {
      const html = await (await p.request.get(origin+'/js/supabase.js')).text();
      const project = html.match(/https:\/\/([\w-]+)\.supabase\.co/)[1];
      await p.addInitScript(({user,project}) => {
        localStorage.setItem('sb-'+project+'-auth-token', JSON.stringify({user,access_token:'local-test',
          refresh_token:'test',expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer'}));
      },{user,project});
    }
    const response = id && p.waitForResponse(r=>r.url().endsWith('/is_habit_owner'));
    await p.goto(url+hash);
    if (id) assert.equal(await (await response).json(),id===owner);
    if (id===owner) await reveal(p);
    return p;
  }
  try {
    const page = await open(owner);
    await page.locator('#journal:not([inert]) #habit-empty').waitFor();
    await page.click('#add-habit');
    await page.fill('#habit-editor input[name=title]','私密测试 <b>一</b>');
    await page.click('#habit-editor .habit-primary');
    await page.waitForSelector('td .due');
    assert.equal(await page.textContent('[data-edit] span'),'私密测试 <b>一</b>');
    assert.equal(await page.locator('td button').count(),1);
    await page.focus('td button');
    await page.keyboard.press('Space');
    await page.waitForSelector('#journal:not([aria-busy]) td .done');
    assert.equal(await page.locator('#journal').evaluate(el=>el.getAnimations({subtree:true}).length),0);
    privateReads.set(page,[]);
    await page.reload();
    await reveal(page);
    await page.waitForSelector('#journal:not([inert]) td .done');
    assert.equal(await page.textContent('#trend-label'),'100% completed');
    await page.click('td button');
    await page.waitForSelector('#journal:not([aria-busy]) td .due');
    await page.emulateMedia({reducedMotion:'no-preference'});
    let release;
    holdWrite = new Promise(resolve => {release=resolve;});
    const original = await page.locator('td button').elementHandle();
    await original.click();
    await page.waitForFunction(() => {
      const y = parseFloat(document.querySelector('#trend b').style.top);
      return y > 0 && y < 100;
    });
    const [before,after] = await original.evaluate(button => {
      const dot = document.querySelector('#trend b');
      const before = dot.style.top;
      button.click();
      return [before,dot.style.top];
    });
    assert.equal(before,after);
    assert.equal(await original.getAttribute('aria-pressed'),'false');
    await original.evaluate(button => {button.click();button.click();});
    assert.equal(await page.getAttribute('#journal','aria-busy'),'true');
    release();
    holdWrite = null;
    await page.waitForSelector('#journal:not([aria-busy]) td .due');
    await page.waitForFunction(() => document.querySelector('#trend b').style.top==='100%');
    assert.deepEqual((await rpc(owner)).habits[0].checks,[]);
    const month = await page.textContent('#month');
    await page.evaluate(() => {
      for (const dir of [1,-1,-1,1,1]) document.querySelector('[data-move="'+dir+'"]').click();
      document.querySelector('#current').click();
    });
    assert.equal(await page.textContent('#month'),month);
    assert.equal(await page.locator('.habit-scroll').evaluate(el=>el.getAnimations().length),1);
    await page.click('#add-habit');
    await page.keyboard.press('Escape');
    await page.evaluate(()=>document.querySelector('[data-edit]').click());
    await page.waitForSelector('#habit-editor[open]');
    assert.equal(await page.textContent('#habit-title'),'Edit habit');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#habit-editor',{state:'hidden'});
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.click('[data-move="1"]');
    assert.equal(await page.locator('td button').count(),0);
    await page.click('#current');
    await page.click('[data-edit]');
    await page.fill('#habit-editor input[name=title]','Private habit');
    await page.click('#habit-editor .habit-primary');
    await page.getByText('Private habit',{exact:true}).waitFor();
    for (const id of [null,other]) {
      const guest = await open(id,!!id);
      assert.equal(await guest.locator('#journal').evaluate(e=>e.inert && getComputedStyle(e).filter.includes('blur(')),true);
      assert.equal(await guest.textContent('#habit-lock'),'This page is private.');
      assert(await guest.isHidden('#habit-reveal'));
      assert.deepEqual(privateReads.get(guest),[]);
      assert(!((await guest.content()).includes('Private habit')));
      assert(await guest.isHidden('#note-open'));
      await guest.focus('#add-habit');
      assert.equal(await guest.evaluate(()=>document.activeElement.id==='add-habit'),false);
      if (id) await guest.click('#mobileMenuToggle');
      const nav = id ? '#mobileDrawerMenu' : '#siteHeader';
      assert.equal(await guest.textContent(nav+' a[href="/habits/"]'),'追踪');
      await guest.click(nav+' a[href="/archives/"]');
      await guest.waitForURL(origin+'/archives/');
      await guest.close();
    }
    const phone = await open(owner,true);
    await phone.waitForSelector('#journal:not([inert]) td .due');
    assert(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await db.query("insert into moments(user_id,content,created_at,media) values ($1,'My moment',now(),$3),($2,'Unrelated',now(),'[]')",
      [owner,other,JSON.stringify(['/images/pwa-180.png'])]);
    const daily = await open(owner,true,'#day');
    await daily.getByText('My moment',{exact:true}).waitFor();
    assert.deepEqual(privateReads.get(daily),['habit_journal','habit_day']);
    await daily.close();
    // Walk the whole month without scrolling the matrix or changing the trend.
    await phone.click('button[data-move="-1"]');
    const visibleDays = phone.locator('th:not([hidden]) [data-open-day]');
    const allDays = await phone.locator('[data-open-day]').count();
    const seen = [];
    do {
      seen.push(...await visibleDays.evaluateAll(items=>items.map(el=>el.dataset.openDay)));
      assert(await phone.locator('.habit-scroll').evaluate(el=>el.scrollWidth===el.clientWidth && el.scrollHeight===el.clientHeight));
      if (await phone.isDisabled('[data-range="1"]')) break;
      await phone.click('[data-range="1"]');
    } while (seen.length<=allDays);
    assert.equal(new Set(seen).size,allDays);
    await phone.click('#current');
    assert(await phone.isVisible('th[aria-current] button'));
    await phone.click('button[data-view="week"]');
    assert.equal(await phone.locator('[data-open-day]').count(),7);
    await phone.click('th[aria-current] button');
    await phone.getByText('My moment',{exact:true}).waitFor();
    const momentRow = phone.locator('#day-feed article').filter({hasText:'My moment'});
    assert.equal(await momentRow.locator('.entry-media-icon use').getAttribute('href'),'#habit-Image');
    assert.equal(await momentRow.locator('img').count(),0);
    await phone.getByText('My moment',{exact:true}).click();
    assert(await phone.isHidden('#entry-delete'));
    await phone.waitForFunction(()=>document.querySelector('#entry-dialog .note-media img')?.naturalWidth>0);
    await phone.click('#entry-close');
    assert(!(await phone.content()).includes('Unrelated'));
    assert(await phone.isHidden('#note-dialog'));
    assert.deepEqual(await phone.locator('#note-open').boundingBox(),{x:326,y:781,width:48,height:48});
    await phone.click('#note-open');
    await phone.waitForSelector('#note-dialog.expanded');
    assert(await phone.isDisabled('#note-submit'));
    assert.equal(await phone.evaluate(()=>document.activeElement.id),'note-text');
    assert(await phone.locator('#note-form').evaluate(el=>el.scrollWidth===el.clientWidth));
    await phone.fill('#note-text','Just me');
    await phone.press('#note-text','Enter');
    assert.equal(await phone.inputValue('#note-text'),'Just me\n');
    await phone.click('#note-submit');
    await phone.waitForSelector('#note-dialog',{state:'hidden'});
    await phone.getByText('Just me',{exact:true}).waitFor();
    assert.equal(await phone.locator('#day-feed article:has-text("Just me") .entry-media-icon').count(),0);
    let photoDownloads = 0;
    phone.on('request',req=>{
      if (req.method()==='GET' && new URL(req.url()).pathname.includes('/habit-photos/')) photoDownloads++;
    });
    await phone.click('#note-open');
    await phone.setInputFiles('#note-input','static/images/pwa-180.png');
    await phone.waitForSelector('#note-previews img');
    await phone.click('#note-close');
    await phone.click('[data-move="-1"]');
    assert.equal(await phone.locator('#note-previews img').count(),0);
    await phone.click('#current');
    await phone.click('#note-open');
    await phone.waitForSelector('#note-previews img');
    await phone.click('#note-submit');
    const photoRow = phone.locator('#day-feed article').filter({has:phone.getByRole('button',{name:/私密记录详情，含图片/})});
    await photoRow.locator('.entry-media-icon').waitFor();
    assert.equal(await photoRow.locator('img').count(),0);
    assert.equal(photoDownloads,0);
    for (const selector of ['.habit-scroll','#day-feed']) {
      assert(await phone.locator(selector).evaluate(el=>el.scrollWidth===el.clientWidth && el.scrollHeight===el.clientHeight));
    }
    assert.equal(await phone.locator('#day-feed article').count(),3);
    assert.equal(await phone.locator('#day-feed header button').count(),0);
    await photoRow.locator('.entry-preview').click();
    await phone.waitForFunction(()=>document.querySelector('#entry-dialog .note-media img')?.naturalWidth>0);
    assert.match(await phone.getAttribute('#entry-dialog .note-media img','src'),/^blob:/);
    assert.equal(photoDownloads,1);
    assert(await phone.locator('#entry-dialog .photo-frame').evaluate(frame=>
      getComputedStyle(frame).maskImage==='none' && getComputedStyle(frame,'::after').backdropFilter==='none'));
    assert.equal(await phone.locator('#entry-dialog button:not(#entry-close,.note-media button)').count(),1);
    await phone.dblclick('#entry-delete');
    assert(await phone.isVisible('#entry-dialog'));
    if (await phone.isVisible('.blog-dialog')) await phone.click('.blog-dialog [data-cf-no]');
    await phone.waitForSelector('.blog-dialog',{state:'detached'});
    assert.equal(await phone.textContent('#entry-delete span'),'Delete');
    await phone.press('#entry-delete','Enter');
    await phone.waitForSelector('.blog-dialog');
    await phone.keyboard.press('Escape');
    await phone.waitForSelector('.blog-dialog',{state:'detached'});
    assert(await phone.isVisible('#entry-dialog'));
    assert.equal(await phone.textContent('#entry-delete span'),'Delete');
    assert.equal((await query(owner,'select * from storage.objects')).length,1);
    const deleteCount = () => privateReads.get(phone).filter(name=>name==='habit_remove_note').length;
    assert.equal(deleteCount(),0);
    failDelete = true;
    await phone.click('#entry-delete');
    await phone.click('.blog-dialog [data-cf-yes]');
    await phone.waitForSelector('#entry-error:not(:empty)');
    assert.equal(await phone.textContent('#entry-delete span'),'Delete');
    assert(await phone.isVisible('#entry-dialog .note-media img'));
    assert.equal((await query(owner,'select * from storage.objects')).length,1);
    failDelete = false;
    let releaseDelete;
    holdDelete = new Promise(resolve=>{releaseDelete=resolve;});
    await phone.press('#entry-delete','Space');
    assert.equal(await phone.evaluate(()=>document.activeElement.value),'cancel');
    await phone.keyboard.press('Tab');
    assert.equal(await phone.evaluate(()=>document.activeElement.value),'ok');
    const deleting = phone.waitForRequest(req=>req.method()==='POST' && req.url().endsWith('/habit_remove_note'));
    await phone.keyboard.press('Enter');
    await deleting;
    assert(await phone.isDisabled('#entry-delete'));
    assert.equal(await phone.textContent('#entry-delete span'),'Deleting…');
    await phone.keyboard.press('Enter');
    await phone.keyboard.press('Escape');
    assert(await phone.isVisible('#entry-dialog'));
    releaseDelete();
    holdDelete = null;
    await phone.waitForFunction(()=>document.querySelectorAll('#day-feed article').length===2);
    assert.equal(deleteCount(),2);
    assert.equal((await query(owner,'select * from storage.objects')).length,0);
    assert.equal((await db.query('select * from moments')).rows.length,2);
    await phone.click('button[data-view="month"]');
    await phone.click('td button');
    await phone.waitForSelector('#journal:not([aria-busy]) td .done');
    await page.click('td button');
    await page.getByText(/Another session/).waitFor();
    await page.waitForSelector('td .due');
    await page.emulateMedia({reducedMotion:'no-preference'});
    const controls = page.locator('.habit-bar button, #month');
    const positions = () => controls.evaluateAll(items=>items.map(item=>{
      const {x,y,width,height} = item.getBoundingClientRect();
      return [x,y,width,height];
    }));
    const originalPositions = await positions();
    const tray = page.locator('#trend-panel');
    const full = (await tray.boundingBox()).width;
    await page.click('button[data-view=week]');
    await page.waitForFunction(full=>document.querySelector('#trend-panel').offsetWidth<full-2,full);
    assert.deepEqual(await positions(), originalPositions);
    const widths = await tray.evaluate(panel=>{
      const width = panel.offsetWidth;
      document.querySelector('button[data-view=month]').click();
      return [width,panel.offsetWidth];
    });
    assert.equal(widths[0],widths[1]);
    await page.waitForFunction(full=>document.querySelector('#trend-panel').offsetWidth===full,full);
    await page.click('#note-open');
    await page.waitForFunction(()=>document.querySelector('.note-morph').getAnimations().some(a=>a.transitionProperty==='transform'));
    await page.keyboard.press('Escape');
    await page.waitForSelector('#note-dialog',{state:'hidden'});
    await page.click('#note-open');
    await page.waitForFunction(()=>document.activeElement.id==='note-text' && !document.querySelector('.note-morph').getAnimations().length);
    assert(await page.isDisabled('#note-submit'));
    assert.match(await page.locator('#note-dialog').evaluate(el=>getComputedStyle(el,'::backdrop').backdropFilter),/blur/);
    await page.fill('#note-text','Desktop draft');
    assert.equal(await page.locator('.habit-bar #habit-quick').count(),0);
    const quick = page.locator('#note-dialog #habit-quick');
    assert((await quick.boundingBox()).y >= (await page.locator('.note-tools').boundingBox()).y + 44);
    // This desktop session still has a stale revision. Report failures in the modal.
    const originalDialog = await page.locator('#note-dialog').boundingBox();
    await quick.locator('button').first().click();
    await page.waitForFunction(()=>!document.querySelector('#quick-confirm').getAnimations().length);
    const expandedDialog = await page.locator('#note-dialog').boundingBox();
    assert.equal(originalDialog.y,expandedDialog.y);
    assert(expandedDialog.height>=originalDialog.height+56);
    const swapped = await quick.evaluate(el=>{
      const [water,walk] = el.querySelectorAll('button');
      const summary = document.querySelector('.quick-summary');
      walk.click();
      const out = summary.getAnimations()[0];
      out.currentTime = 50;
      const during = [summary.querySelector('strong').textContent,getComputedStyle(summary).filter];
      water.click();
      const drop = water.querySelector('svg').getAnimations({subtree:true}).map(a=>a.animationName);
      walk.click();
      const feet = walk.querySelector('svg').getAnimations({subtree:true}).map(a=>a.animationName);
      return {during,drop,feet};
    });
    assert.equal(swapped.during[0],'Drink water');
    assert.match(swapped.during[1],/^blur\([1-5]/);
    assert.deepEqual(swapped.drop,['quick-drop','quick-ripple']);
    assert.deepEqual(swapped.feet,['quick-stride','quick-stride']);
    await page.waitForFunction(()=>document.querySelector('#quick-name').textContent==='Walk' &&
      getComputedStyle(document.querySelector('.quick-summary')).filter==='none');
    await page.dblclick('#quick-name');
    assert.equal(await page.evaluate(()=>getSelection().toString()),'');
    assert.equal(await page.locator('#habit-quick button span').first().evaluate(el=>getComputedStyle(el).userSelect),'none');
    assert.equal(await page.locator('#note-text').evaluate(el=>getComputedStyle(el).userSelect),'text');
    await slide(page,.75);
    await page.waitForFunction(()=>!document.querySelector('#quick-grip').getAnimations().length);
    assert.equal(await page.textContent('#quick-status'),'');
    await page.keyboard.press('Escape');
    assert(await page.isVisible('#note-dialog.expanded'));
    await quick.locator('button').last().click();
    await page.waitForFunction(()=>!document.querySelector('#quick-confirm').getAnimations().length);
    assert.equal(await page.textContent('#quick-name'),'Coffee');
    await slide(page);
    await page.locator('#quick-status').getByText(/Another session/).waitFor();
    assert.equal(await page.locator('#quick-track').getAttribute('data-state'),null);
    assert.equal(await quick.locator('output').first().textContent(),'');
    assert.equal(await page.inputValue('#note-text'),'Desktop draft');
    await page.click('#quick-cancel');
    assert(await page.locator('#quick-confirm').evaluate(el=>el.inert));
    await page.click('#note-close');
    await page.mouse.click(12,12);
    await page.waitForSelector('#note-dialog.expanded');
    assert.equal(await page.inputValue('#note-text'),'Desktop draft');
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.keyboard.press('Escape');
    assert(await page.isHidden('#note-dialog'));
    assert.equal(await page.evaluate(()=>document.activeElement.id),'note-open');
    await page.click('button[data-view=day]');
    assert.deepEqual(await positions(), originalPositions);
    await page.click('#note-open');
    assert.equal(await page.inputValue('#note-text'),'Desktop draft');
    await page.press('#note-text','End');
    await page.press('#note-text','Enter');
    await page.keyboard.insertText('Second line');
    await page.setInputFiles('#note-input','static/images/pwa-180.png');
    await page.press('#note-text','Control+Enter');
    await page.waitForSelector('#note-dialog',{state:'hidden'});
    await page.waitForSelector('#day-feed article:has-text("Desktop draft") .entry-media-icon');
    await checkTimelineColumn(page);
    await page.click('#day-feed .entry-preview:has-text("Desktop draft")');
    assert.equal(await page.textContent('#entry-title'),'');
    assert.equal(await page.innerText('#entry-dialog .note-content'),'Desktop draft\nSecond line');
    await page.click('#entry-dialog .note-media img');
    await page.waitForSelector('#note-photo[open]');
    await page.keyboard.press('Escape');
    await page.click('#entry-close');
    assert.equal((await db.query('select * from moments')).rows.length,2);
    await page.click('#userMenuTrigger');
    await page.click('#logoutBtn');
    await page.waitForSelector('#journal[inert]');
    assert(!(await page.content()).includes('Private habit'));
    await phone.click('[data-edit]');
    await phone.click('#remove-habit');
    await phone.click('.blog-dialog [data-cf-yes]')
    await phone.waitForSelector('#habit-empty');
    assert.deepEqual((await rpc(owner)).habits,[]);
    await phone.click('button[data-view=day]');
    const water = phone.locator('#habit-quick button').filter({hasText:'Drink water'});
    const waterLogs = phone.locator('[data-checkin]').filter({hasText:'Drink water'});
    assert(await water.isHidden());
    await phone.click('#note-open');
    await phone.fill('#note-text','Keep my draft');
    await phone.setInputFiles('#note-input','static/images/pwa-180.png');
    await phone.waitForSelector('#note-previews img');
    const notesBefore = (await db.query('select count(*) from habit_notes')).rows;
    const walk = phone.locator('#habit-quick button').filter({hasText:'Walk'});
    await water.click();
    await phone.click('#quick-grip');
    await phone.click('#quick-track',{position:{x:300,y:25}});
    await slide(phone,.96);
    await walk.click();
    await phone.click('#quick-cancel');
    assert.deepEqual((await rpc(owner)).habits,[]);
    assert.equal(await phone.inputValue('#note-text'),'Keep my draft');
    assert(await phone.isVisible('#note-dialog.expanded #note-previews img'));
    await water.click();
    assert.match(await phone.textContent('#quick-includes'),/text.*1 photo/);
    let finishSave;
    holdWrite = new Promise(resolve=>{finishSave=resolve;});
    await slide(phone);
    await phone.waitForSelector('#quick-track[data-state=saving]');
    assert(await phone.isDisabled('#note-submit'));
    await slide(phone);
    finishSave();
    holdWrite = null;
    await phone.waitForSelector('#quick-track[data-state=done]');
    assert(await phone.isVisible('.quick-done .quick-glass'));
    assert(await phone.isHidden('.quick-done .quick-steps'));
    assert.equal(await phone.locator('.quick-done').evaluate(el=>el.getAnimations({subtree:true}).length),0);
    assert.equal(await water.locator('output').textContent(),'1');
    assert.equal(await phone.inputValue('#note-text'),'');
    assert.equal(await phone.locator('#note-previews img').count(),0);
    assert.equal((await phone.locator('#quick-grip').boundingBox()).width,(await phone.locator('#quick-track').boundingBox()).width-8);
    await phone.waitForSelector('#quick-confirm[inert]',{state:'attached'});
    await water.click();
    assert.match(await phone.textContent('#quick-history'),/Last at/);
    await phone.emulateMedia({reducedMotion:'no-preference'});
    await phone.press('#quick-grip','Space');
    await phone.waitForSelector('#quick-track[data-state=done]');
    const successMotion = () => phone.locator('.quick-done').evaluate(el=>
      el.getAnimations({subtree:true}).map(a=>a.animationName).filter(Boolean));
    assert((await successMotion()).includes('quick-fill'));
    await walk.click();
    await slide(phone);
    await phone.waitForSelector('#quick-track[data-state=done]');
    assert(await phone.isHidden('.quick-done .quick-glass'));
    assert(await phone.isVisible('.quick-done .quick-steps'));
    assert.deepEqual(await successMotion(),Array(4).fill('quick-step'));
    const coffeeText = 'Coffee break. '.repeat(18)+'Last sentence.';
    await phone.fill('#note-text',coffeeText);
    await phone.setInputFiles('#note-input',['static/images/pwa-180.png','static/images/pwa-180.png']);
    await phone.click('#habit-quick [data-icon=Coffee]');
    await slide(phone);
    await phone.waitForSelector('#quick-track[data-state=done]');
    assert(await phone.isVisible('.quick-done .quick-coffee'));
    assert((await successMotion()).includes('coffee-steam'));
    await phone.emulateMedia({reducedMotion:'reduce'});
    assert.deepEqual(await phone.locator('#habit-quick button span').allTextContents(),['Drink water','Walk','Coffee']);
    await phone.waitForSelector('#journal:not([aria-busy])');
    assert.equal(await water.locator('output').textContent(),'2');
    assert.equal(await phone.locator('#note-previews img').count(),0);
    assert.equal(await phone.inputValue('#note-text'),'');
    assert.deepEqual((await db.query('select count(*) from habit_notes')).rows,notesBefore);
    await phone.click('#note-close');
    assert(await water.isHidden());
    assert.equal(await phone.textContent('#day-count'),'Today  3 / 3');
    assert.equal((await rpc(owner)).habits.length,3);
    await waterLogs.last().waitFor();
    assert.equal(await waterLogs.count(),2);
    assert.equal(await phone.locator('[data-checkin]:has-text("Walk")').count(),1);
    const stamps = await phone.locator('#day-feed time').evaluateAll(times=>times.map(t=>Date.parse(t.dateTime)));
    assert.deepEqual(stamps,stamps.slice().sort((a,b)=>a-b));
    await phone.click('[data-edit="0"]');
    await phone.click('#habit-editor .habit-primary');
    await phone.waitForSelector('#habit-editor',{state:'hidden'});
    privateReads.set(phone,[]);
    await phone.reload();
    await reveal(phone);
    assert.equal(await water.locator('output').textContent(),'2');
    assert.equal(await phone.textContent('#trend-label'),'100% completed');
    await phone.click('button[data-view=day]');
    const coffee = phone.locator('[data-checkin] .entry-preview:has-text("Coffee")');
    await coffee.waitFor();
    await checkTimelineColumn(phone);
    assert(await coffee.locator('.note-content').evaluate(el=>el.scrollHeight>el.clientHeight));
    assert.equal(await coffee.locator('.entry-media-icon').count(),1);
    assert.equal(await coffee.locator('img').count(),0);
    await phone.emulateMedia({reducedMotion:'no-preference'});
    await coffee.click();
    await phone.waitForSelector('#entry-dialog.expanded');
    assert.match(await phone.locator('#entry-dialog').evaluate(el=>getComputedStyle(el,'::backdrop').backdropFilter),/blur/);
    assert.equal(await phone.textContent('#entry-dialog .note-content'),coffeeText);
    assert.equal(await phone.locator('#entry-dialog header #entry-avatar').count(),1);
    assert.match(await phone.textContent('#entry-dialog header time'),/^\d{4}-\d{2}-\d{2} · \d{2}:\d{2}$/);
    assert.equal(await phone.textContent('#entry-dialog header + #entry-title'),'Coffee');
    await phone.waitForFunction(()=>document.querySelectorAll('#entry-dialog .note-media img').length===2);
    await phone.waitForFunction(()=>!document.querySelector('#entry-dialog').getAnimations().length);
    await phone.keyboard.press('Escape');
    await phone.mouse.click(8,8);
    await phone.waitForSelector('#entry-dialog.expanded');
    assert.equal(await phone.textContent('#entry-title'),'Coffee');
    await phone.keyboard.press('Escape');
    await phone.waitForSelector('#entry-dialog',{state:'hidden'});
    const clock = await waterLogs.first().locator('time').boundingBox();
    await phone.mouse.click(clock.x+5,clock.y+5,{delay:100});
    await phone.waitForSelector('#entry-dialog.expanded');
    await phone.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await phone.textContent('#entry-dialog .note-content'),'Keep my draft');
    await phone.click('#entry-delete');
    await phone.waitForSelector('.blog-dialog');
    await phone.mouse.click(8,8);
    await phone.waitForSelector('.blog-dialog',{state:'detached'});
    assert(await phone.isVisible('#entry-dialog'));
    await phone.mouse.click(8,8);
    await phone.waitForSelector('#entry-dialog',{state:'hidden'});
    const photosBefore = (await query(owner,'select * from storage.objects')).length;
    const deleted = phone.waitForResponse(r=>r.request().method()==='DELETE' && r.url().includes('/habit-photos'));
    await deleteEntry(phone,waterLogs.first());
    await deleted;
    assert.equal((await query(owner,'select * from storage.objects')).length,photosBefore-1);
    assert.equal(await water.locator('output').textContent(),'1');
    await deleteEntry(phone,waterLogs.first());
    await phone.waitForSelector('#journal:not([aria-busy])');
    assert.equal(await phone.textContent('#day-count'),'Today  2 / 3');
    assert.equal(await waterLogs.count(),0);
    assert.deepEqual((await rpc(owner)).habits[0].checks,[]);
    await phone.click('td [data-row="0"]');
    assert.equal(await waterLogs.count(),1);
    await phone.click('#note-open');
    await water.click();
    await slide(phone);
    await phone.waitForSelector('#quick-track[data-state=done]');
    assert(await phone.isDisabled('#note-submit'));
    await phone.click('#note-close');
    assert.equal(await waterLogs.count(),2);
    await deleteEntry(phone,waterLogs.last());
    await phone.waitForSelector('#journal:not([aria-busy])');
    assert.equal(await water.locator('output').textContent(),'1');
    assert.equal((await rpc(owner)).habits[0].checks.length,1);
    assert.equal((await db.query('select * from moments')).rows.length,2);
    console.log('PASS repeated quick check-ins, merged timeline, edit, reload, undo and preservation of manual checks');
    assert.deepEqual(errors,[]);
    console.log('PASS owner, edit, check, reload, undo, interrupted saves, chart reversal, rapid month changes, dialog reopen, reduced motion, guest, non-owner, navigation, tray reversal, interruptible composer, private media, conflict rollback, sign-out, delete');
  } finally {await browser.close();await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
