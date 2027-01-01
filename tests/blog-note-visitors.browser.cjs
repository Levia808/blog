// Requires Hugo on 1450 and node scripts/preview-sticky-notes.cjs. Only
// use an empty preview page. The author and each guest have isolated storage.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const site='http://127.0.0.1:1450',api='http://127.0.0.1:1451';
const path='/archives/';
const pageKey=process.env.KEEP_NOTES_DEMO ? path : '/tests/view-'+Date.now()+'/';
const label=process.env.KEEP_NOTES_DEMO?'嗨，路过的你！\n今天也要开心呀':
  Array.from({length:12},(_,i)=>'清晨的阳光'.repeat(4).slice(0,i<8?17:16)).join('\n');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome'});
  const writes=[],errors=[],requests=[];
  async function visit(name,mobile=false,narrow=mobile){
    const p=await browser.newPage({viewport:narrow?{width:390,height:844}:{width:1280,height:800},
      hasTouch:mobile,isMobile:mobile,serviceWorkers:'block'});
    p.setDefaultTimeout(7500);
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',r=>{
      const req=r.request(),url=new URL(req.url());
      if(url.origin===api){
        requests.push({name,mobile});
        if(req.method()==='POST')writes.push(name);
        if(url.searchParams.get('page')===path)url.searchParams.set('page',pageKey);
        return r.continue({url:url.href});
      }
      return url.origin===site?r.continue():r.abort();
    });
    await p.goto(site+path+(name==='owner'?'?notes=preview':''));
    return p;
  }
  const center=async el=>{
    const r=await el.boundingBox();
    return [r.x+r.width/2,r.y+r.height/2];
  };
  const sheet=p=>p.locator('levia-note .sheet');
  const bin=p=>p.locator('blog-note-tools #bin');
  const snap=async(p,name)=>{
    if(process.env.NOTES_SHOTS)await p.screenshot({path:process.env.NOTES_SHOTS+'/'+name+'.png'});
  };
  try{
    const rows=async()=>await (await fetch(api+'/notes?page='+encodeURIComponent(pageKey),{headers:{Origin:site}})).json();
    assert.equal((await rows()).length,0,'Use an empty local preview page');
    const owner=await visit('owner');
    await owner.mouse.click(776,335,{button:'right'});
    await owner.getByRole('menuitem',{name:'贴便利贴'}).click();
    await owner.getByLabel('便签内容').fill(label);
    await owner.getByRole('button',{name:/字体.*贯旭体/}).click();
    await owner.getByRole('menuitemradio',{name:'喜脉喜欢体'}).click();
    await owner.getByRole('button',{name:'米白色'}).click();
    const scale=owner.getByRole('slider',{name:'字号'});
    await scale.press('ArrowLeft');
    await scale.press('ArrowLeft');
    await owner.getByText('发布到预览',{exact:true}).click();
    await owner.getByLabel('便签内容').waitFor({state:'hidden'});
    const published=await rows();
    assert.equal(published.length,1);
    assert.equal(published[0].message,label);
    assert.equal(published[0].font_id,'xihuan');
    assert.equal(published[0].font_scale,90);
    assert.equal(published[0].color,'#fff7e4');
    const guest=await visit('desktop'),narrow=await visit('narrow',false,true);
    const phone=await visit('mobile',true),phoneOwner=await visit('owner',true);
    for(const mobile of [phone,phoneOwner]){
      assert.equal(await mobile.locator('levia-note,blog-note-tools').count(),0);
      assert.equal(await mobile.evaluate(()=>typeof window.BlogNotes),'undefined');
      assert.equal(await mobile.evaluate(()=>sessionStorage.getItem('levia-sticky-demo')),null);
      await mobile.mouse.click(120,200,{button:'right'});
      await mobile.locator('blog-context #main:not([hidden])').waitFor();
      assert.equal(await mobile.getByRole('menuitem',{name:/便利贴/}).count(),0);
    }
    assert.equal(requests.some(request=>request.mobile),false);
    for(const p of [guest,narrow]){
      await sheet(p).waitFor();
      assert(await bin(p).isHidden());
      await p.locator('.paper3d').waitFor();
      assert.equal(await p.evaluate(()=>sessionStorage.getItem('levia-sticky-demo')),null);
      assert.equal(await p.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('levia-notes-v1'))),false);
      assert.equal(await p.locator('.peel-top .message').textContent(),label);
      await p.evaluate(()=>document.fonts.ready);
      assert.equal(await sheet(p).getAttribute('data-font'),'xihuan');
      assert.match(await p.locator('.peel-top .message').evaluate(e=>getComputedStyle(e).fontFamily),/LeviaXiHuan/);
      assert(await p.evaluate(()=>[...document.fonts].some(f=>f.family==='LeviaXiHuan' && f.status==='loaded')));
      assert(await p.locator('.peel-top .message').evaluate(el=>
        el.offsetHeight<=el.parentElement.clientHeight && el.scrollWidth<=el.parentElement.clientWidth));
      await p.waitForTimeout(300);
    }
    await snap(guest,'visitor');await snap(phone,'mobile');
    // Move the paper behind each header. Hit testing must still reach the navigation.
    for(const p of [guest,narrow]){
      await sheet(p).focus();
      await p.keyboard.press('ArrowUp');
      for(let i=0;i<12;i++)await p.keyboard.press('Shift+ArrowUp');
      await bin(p).waitFor();
      await bin(p).evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
      const header=p.locator(p===guest?'#siteHeader':'#siteHeaderMobile');
      const [cx]=await center(sheet(p));
      const hit=await header.evaluate((el,x)=>{
        const y=el.getBoundingClientRect().bottom-10;
        const stack=document.elementsFromPoint(x,y);
        return el.contains(stack[0]) && stack.some(node=>node.matches('levia-note'));
      },cx);
      assert(hit,'the navigation must stay above the note');
      await snap(p,p===guest?'desktop-held':'narrow-held');
      await p.keyboard.press('Escape');
      await bin(p).waitFor({state:'hidden'});
    }
    // Interrupt both directions at a reproducible point in the transition.
    const binAt=ratio=>bin(guest).evaluate((el,t)=>{
      const a=el.getAnimations().find(a=>a.transitionProperty==='translate');
      if(!a)throw Error('missing bin transition');
      a.pause();
      a.currentTime=t*a.effect.getTiming().duration;
      return el.getBoundingClientRect().x;
    },ratio);
    await guest.keyboard.press('ArrowUp');
    const entering=await binAt(.25);
    await guest.keyboard.press('Escape');
    assert(Math.abs(await binAt(0)-entering)<1);
    const leaving=await binAt(.6);
    assert(leaving>entering);
    await guest.keyboard.press('ArrowUp');
    assert(Math.abs(await binAt(0)-leaving)<1);
    assert(await binAt(.75)<leaving);
    await guest.keyboard.press('Escape');
    await bin(guest).waitFor({state:'hidden'});
    const [x,y]=await center(sheet(guest));
    await guest.mouse.click(x,y,{button:'right'});
    assert.equal(await guest.getByRole('menuitem',{name:/编辑便利贴|删除便利贴|贴便利贴/}).count(),0);
    await guest.keyboard.press('Escape');
    const drag=async(tx,ty)=>{
      const [a,b]=await center(sheet(guest));
      await guest.mouse.move(a,b+99);
      await guest.mouse.down();
      await guest.mouse.move(a,b+22,{steps:5});
      assert(await sheet(guest).evaluate(el=>el.classList.contains('peeling')));
      assert(await bin(guest).isHidden());
      await guest.mouse.move(a,b-19,{steps:3});
      assert(await sheet(guest).evaluate(el=>el.classList.contains('held')));
      await bin(guest).waitFor();
      if(tx==null){
        [tx,ty]=await bin(guest).evaluate(el=>[el.offsetLeft+el.offsetWidth/2,el.offsetTop+el.offsetHeight/2]);
        assert(tx>1180 && ty>620);
      }
      await guest.mouse.move(tx,ty,{steps:9});
      await guest.mouse.up();
      await bin(guest).waitFor({state:'hidden'});
    };
    await drag(430,405);
    assert(Math.abs((await center(sheet(guest)))[0]-430)<2);
    assert.deepEqual(await center(sheet(owner)),[x,y]);
    await drag();
    const undo=guest.getByRole('button',{name:'撤销丢弃'});
    await undo.waitFor();
    assert(await sheet(guest).isHidden());
    assert(await sheet(narrow).isVisible());
    await snap(guest,'discarded');
    await undo.click();
    assert(Math.abs((await center(sheet(guest)))[0]-430)<2);
    await drag();
    await undo.waitFor();
    // Hold the handwriting request to catch blank paper or a fallback-font flash.
    const fontRequest=Promise.withResolvers();
    await guest.route('**/xihuan.woff2',route=>fontRequest.resolve(route),{times:1});
    await guest.reload({waitUntil:'domcontentloaded'});
    await sheet(guest).waitFor({state:'attached'});
    assert(await sheet(guest).isHidden());
    await sheet(guest).evaluate(el=>{
      window.appearance=new Promise(resolve=>{
        const observer=new MutationObserver(()=>{
          if(getComputedStyle(el).visibility==='hidden') return;
          observer.disconnect();
          resolve(el.getAnimations().some(a=>a.effect.getKeyframes()[0].opacity==='0'));
        });
        observer.observe(el,{attributes:true,attributeFilter:['class']});
      });
    });
    await (await fontRequest.promise).continue();
    await sheet(guest).waitFor();
    assert(await guest.evaluate(()=>window.appearance),'paper fades in once ink is ready');
    assert.deepEqual(await center(sheet(guest)),[x,y]);
    await phone.reload();
    assert.equal(await phone.locator('levia-note,blog-note-tools').count(),0);
    assert.equal(requests.some(request=>request.mobile),false);
    for(const p of [guest,narrow])assert.equal(await sheet(p).getAttribute('data-font'),'xihuan');
    assert.deepEqual(await rows(),published);
    assert.deepEqual(writes,['owner']);
    assert.deepEqual(errors,[]);
    if(!process.env.KEEP_NOTES_DEMO){
      // Open the same saved note in a narrow desktop author's browser, then
      // change its font and check the new version from a guest browser.
      const editor=await visit('owner',false,true);
      await sheet(editor).waitFor();
      const [cx,cy]=await center(sheet(editor));
      await editor.mouse.click(cx,cy-20,{button:'right'});
      await editor.getByRole('menuitem',{name:'编辑便利贴'}).click();
      assert.equal(await editor.getByRole('slider',{name:'字号'}).inputValue(),'90');
      await editor.getByRole('button',{name:/字体.*喜脉喜欢体/}).click();
      const menu=await editor.getByRole('menu',{name:'字体'}).boundingBox();
      assert(menu.x>=10 && menu.x+menu.width<=380 && menu.y>=10 && menu.y+menu.height<=834);
      await editor.getByRole('menuitemradio',{name:'贯旭体'}).click();
      await editor.getByText('发布到预览',{exact:true}).click();
      await editor.getByLabel('便签内容').waitFor({state:'hidden'});
      assert.equal((await rows())[0].font_id,'guanxu');
      await guest.reload();
      await guest.locator('.sheet[data-font=guanxu]').waitFor();
      await owner.reload();
      await sheet(owner).waitFor();
      await owner.mouse.click(x,y,{button:'right'});
      await owner.getByRole('menuitem',{name:'删除便利贴'}).click();
      await owner.click('.blog-dialog [data-cf-yes]')
      await sheet(owner).waitFor({state:'detached'});
    }
    console.log('PASS desktop note editing and visitor actions, no mobile note UI, loading or writes.');
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
