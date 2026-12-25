// Run with Hugo on 1462. Use browser-local notes and a delayed, isolated feed.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const origin='http://127.0.0.1:1462';
const entry=i=>({
  id:randomUUID(),created_at:new Date(Date.now()-i*1800000).toISOString(),
  content:'记录 '+i,profiles:{display_name:'Levia'},moment_likes:[],moment_comments:[]
});
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome'});
  try{
    const p=await browser.newPage({viewport:{width:1330,height:970},reducedMotion:'reduce',serviceWorkers:'block'});
    const target=entry(4),next=entry(5),errors=[];
    let prepend=false,release;
    const delayed=new Promise(resolve=>{release=resolve});
    p.setDefaultTimeout(10000);
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',async r=>{
      const req=r.request(),url=new URL(req.url());
      if(!['GET','HEAD','OPTIONS'].includes(req.method()))return r.abort();
      if(url.pathname==='/rest/v1/moments'){
        if(prepend)await delayed;
        return r.fulfill({status:200,headers:{'access-control-allow-origin':'*'},
          json:prepend?[entry(1),entry(2),entry(3),target,next]:[target,next]});
      }
      return url.origin===origin?r.continue():r.abort();
    });
    const load=role=>p.goto(origin+'/moments/?notes='+role,{waitUntil:'domcontentloaded'});
    const card=p.locator('[data-moment-id="'+target.id+'"]'),paper=p.locator('levia-note .sheet');
    await load('preview');
    await card.waitFor();
    const first=await card.boundingBox();
    await p.mouse.click(first.x+first.width*.58,first.y+first.height*.53,{button:'right'});
    await p.getByRole('menuitem',{name:'贴便利贴',exact:true}).click();
    await p.getByLabel('便签内容').fill('测试动态');
    await p.getByText('保存到本机',{exact:true}).click();
    await p.getByLabel('便签内容').waitFor({state:'hidden'});
    const [pos]=await p.evaluate(()=>JSON.parse(localStorage.getItem('levia-notes-v1:/moments/')));
    assert.equal(pos.anchor_key,'moment:'+target.id);
    assert(Math.abs(pos.anchor_x-.58)<.02 && Math.abs(pos.anchor_y-.53)<.04);
    prepend=true;
    await load('visitor');
    await p.waitForFunction(()=>!!window.createStickyNote);
    assert.equal(await paper.count(),0,'never display a sticky note before the target loads');
    release();
    const aligned=async()=>{
      await paper.waitFor();
      await p.waitForFunction(({anchor_key,anchor_x,anchor_y})=>{
        const rect=document.querySelector('[data-moment-id="'+anchor_key.slice(7)+'"]').getBoundingClientRect();
        const note=document.querySelector('levia-note').shadowRoot.querySelector('.sheet').getBoundingClientRect();
        return Math.abs(note.y+note.height/2-rect.y-rect.height*anchor_y)<1 &&
          Math.abs(note.x+note.width/2-rect.x-rect.width*anchor_x)<1;
      },pos);
    };
    await aligned();
    assert((await card.boundingBox()).y>first.y+300);
    await card.evaluate(el=>el.previousElementSibling.style.minHeight='600px');
    await aligned();
    await p.setViewportSize({width:810,height:960});
    await aligned();
    await card.evaluate(el=>{window.savedCard=el;el.remove()});
    await paper.waitFor({state:'hidden'});
    await p.evaluate(()=>document.querySelector('#momentsList').prepend(window.savedCard.cloneNode(true)));
    await aligned();
    assert.deepEqual(errors,[]);
    console.log('PASS moment note creation, delayed load, prepend, resize, removal and reappearance.');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
