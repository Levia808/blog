// Run with Hugo on 1450 and scripts/preview-sticky-notes.cjs on 1451.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const site='http://127.0.0.1:1450', api='http://127.0.0.1:1451';
const prefix='/tests/scene-'+Date.now();
const apple='/about/';
const sheet=p=>p.locator('levia-note .sheet');
const undo=p=>p.getByRole('button',{name:'撤销丢弃'});
const arrow=(p,direction)=>p.locator('.scene-switch [data-direction="'+direction+'"]');

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome',
    args:process.env.USE_VULKAN?['--use-angle=vulkan','--enable-features=Vulkan','--enable-gpu']:[]});
  const writes=[], errors=[];
  let sceneId,scenePath;
  async function visit(owner,mobile=false){
    const p=await browser.newPage(mobile?
      {viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'}:
      {viewport:{width:940,height:640}});
    p.setDefaultTimeout(20000);
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',r=>{
      const request=r.request(), url=new URL(request.url());
      if(url.origin!==api)return url.origin===site?r.continue():r.abort();
      const key=url.searchParams.get('page');
      if(request.method()==='POST')writes.push([owner,key]);
      url.searchParams.set('page',prefix+key);
      return r.continue({url:url.href});
    });
    await p.goto(site+apple+(owner?'?notes=preview':'?notes=visitor'),{waitUntil:'domcontentloaded'});
    // The PWA can return a cached pre-scene loader for an unversioned URL.
    const loader=await p.locator('script[src*="/js/blog-notes.js"]').getAttribute('src');
    assert.match(loader,/\?v=[a-f0-9]{64}$/);
    await p.locator('.scene-controls:not([hidden])').waitFor();
    return p;
  }
  async function change(p,direction){
    const next=direction===1?sceneId:'apple-scene';
    await arrow(p,direction).click();
    await p.locator('#'+next+':not([hidden]):not([inert])').waitFor();
    await p.locator('.scene-controls:not([aria-busy])').waitFor();
    if(direction===1)assert.equal(await p.locator('#'+sceneId).getAttribute('data-state'),'ready');
  }
  async function check(p,label){
    await sheet(p).waitFor();
    assert.deepEqual(await p.locator('levia-note .peel-top .message').allTextContents(),[label]);
  }
  async function publish(p,label){
    // A right drag must never flash the menu, even when it ends at the start.
    const menu=p.locator('blog-context #main');
    await p.mouse.move(325,310);
    await p.mouse.down({button:'right'});
    await p.mouse.move(400,350,{steps:5});
    assert(await menu.isHidden(),'menu opened while panning');
    await p.mouse.move(325,310,{steps:5});
    await p.mouse.up({button:'right'});
    await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert(await menu.isHidden(),'menu opened after panning');
    await p.mouse.click(325,310,{button:'right'});
    await p.getByRole('menuitem',{name:'贴便利贴',exact:true}).click({noWaitAfter:true});
    const input=p.getByLabel('便签内容');
    await input.fill(label);
    if(label==='红苹果'){
      await arrow(p,1).click();
      assert(await p.locator('#apple-scene').isVisible());
      assert.equal(await input.inputValue(),label);
    }
    await p.getByText('发布到预览',{exact:true}).click();
    await input.waitFor({state:'hidden'});
    await check(p,label);
  }
  try{
    const author=await visit(true);
    // Use the registered scene immediately after the apple, including future additions.
    const scenes=await author.locator('.about-scene').evaluateAll(nodes=>nodes.map(n=>n.id));
    assert.equal(new Set(scenes).size,scenes.length);
    sceneId=scenes[1];
    scenePath=apple+'#'+sceneId;
    await publish(author,'红苹果');
    await change(author,1);
    assert.equal(await sheet(author).count(),0);
    await publish(author,'第二场景的便签');
    await change(author,-1);
    await check(author,'红苹果');
    await author.close();

    const guest=await visit(false);
    await check(guest,'红苹果');
    await sheet(guest).press('ArrowUp');
    await guest.keyboard.press('Shift+ArrowRight');
    await guest.keyboard.press('Enter');
    const moved=await sheet(guest).boundingBox();
    await sheet(guest).press('ArrowUp');
    await guest.keyboard.press('Delete');
    await undo(guest).waitFor();
    await change(guest,1);
    await check(guest,'第二场景的便签');
    assert(await undo(guest).isHidden());
    await change(guest,-1);
    await undo(guest).waitFor();
    assert(await sheet(guest).isHidden());
    await undo(guest).click();
    await check(guest,'红苹果');
    assert(Math.abs((await sheet(guest).boundingBox()).x-moved.x)<2);

    // Hold a real response until the guest has already switched back.
    let release;
    const hold=new Promise(r=>release=r);
    const isScene=req=>new URL(req.url()).searchParams.get('page')===scenePath;
    const pending=guest.waitForRequest(isScene);
    const sent=guest.waitForResponse(isScene);
    await guest.route(api+'/notes?*',async r=>{
      const url=new URL(r.request().url());
      if(url.searchParams.get('page')!==scenePath)return r.fallback();
      url.searchParams.set('page',prefix+scenePath);
      const response=await r.fetch({url:url.href});
      await hold;
      await r.fulfill({response});
    });
    await change(guest,1);
    await pending;
    await change(guest,-1);
    await check(guest,'红苹果');
    release();
    await sent;
    await guest.waitForLoadState('networkidle');
    await check(guest,'红苹果');
    assert.deepEqual(writes,[[true,apple],[true,scenePath]]);
    const phone=await visit(false,true);
    assert.equal(await phone.locator('levia-note,blog-note-tools').count(),0);
    assert.equal(await phone.evaluate(()=>typeof window.BlogNotes),'undefined');
    assert.deepEqual(errors,[]);
    console.log('PASS scene-specific publishing, iframe menu, draft protection, undo, stale response, no notes on mobile.');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
