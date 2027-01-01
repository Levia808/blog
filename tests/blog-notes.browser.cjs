// Run against a loopback Hugo server only. The preview adapter never writes to Supabase.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const origin=process.env.NOTES_ORIGIN || 'http://127.0.0.1:1450';
assert.equal(new URL(origin).hostname,'127.0.0.1');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome'});
  try{
    const page=await browser.newPage({viewport:{width:1150,height:750}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>[origin,'http://127.0.0.1:1451'].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
    const pageKey='/tests/menu-'+Date.now()+'/';
    await page.route('http://127.0.0.1:1451/notes?*',route=>{
      const url=new URL(route.request().url());
      if(url.searchParams.get('page')==='/archives/')url.searchParams.set('page',pageKey);
      return route.continue({url:url.href});
    });
    page.setDefaultTimeout(4500);
    const main=page.locator('blog-context #main'), branch=page.locator('blog-context #branch');
    const rc=(x,y)=>page.mouse.click(x,y,{button:'right'});
    const command=name=>page.getByRole('menuitem',{name,exact:true});
    const within=async locator=>{
      await locator.waitFor();
      const b=await locator.boundingBox(),{width,height}=page.viewportSize();
      assert(b.x>=9 && b.y>=9 && b.x+b.width<=width-9 && b.y+b.height<=height-9,JSON.stringify(b));
      return b;
    };
    // Hugo's local player controls otherwise cover the note's drop position.
    await page.addInitScript(()=>addEventListener('DOMContentLoaded',()=>{
      document.querySelector('#fpTuning')?.removeAttribute('open');
    }));
    await page.goto(origin+'/archives/?notes=preview');
    await page.waitForTimeout(450);
    for(const [x,y] of [[1,1],[1149,1],[1149,749],[1,749]]){
      await rc(x,y);
      const m=await within(main);
      await command('站内导航').hover();
      const s=await within(branch);
      assert(x<10?s.x>m.x+m.width:s.x+s.width<m.x);
      await command('关于').hover();
      await page.waitForTimeout(290);
      assert(await branch.isVisible());
      await page.keyboard.press('Escape');
      await branch.waitFor({state:'hidden'});
      assert(await main.isVisible());
      await page.keyboard.press('Escape');
    }
    for(let i=0;i<12;i++){
      await rc(i%2?1060:65,40+i*38);
      if(i%3===0)await page.keyboard.press('Escape');
    }
    await page.waitForTimeout(290);
    assert((await within(main)).x>720);
    assert.equal(await main.locator('.panel').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(255, 255, 255, 0.4)');
    await page.mouse.click(220,300);
    await main.waitFor({state:'hidden'});
    await page.emulateMedia({reducedMotion:'reduce'});
    await rc(550,330);
    await command('贴便利贴').click();
    const input=page.getByLabel('便签内容');
    await input.fill('这是一张本地测试贴');
    await page.getByRole('button',{name:'晴空蓝'}).click();
    await page.getByText('发布到预览',{exact:true}).click();
    const sheet=page.locator('levia-note .sheet');
    await input.waitFor({state:'hidden'});
    const initial=await sheet.boundingBox();
    assert(Math.abs(initial.x+initial.width/2-550)<2);
    await rc(550,330);
    await command('编辑便利贴').click();
    assert.equal(await input.inputValue(),'这是一张本地测试贴');
    const font=page.getByRole('button',{name:/字体.*贯旭体/});
    const choices=page.getByRole('menu',{name:'字体'});
    await font.click();
    await within(choices);
    await page.keyboard.press('Escape');
    await choices.waitFor({state:'hidden'});
    assert(await input.isVisible());
    await font.press('ArrowRight');
    await page.getByRole('menuitemradio',{name:'贯旭体',checked:true}).waitFor();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.locator('.sheet[data-font=xihuan]').waitFor();
    await page.getByRole('button',{name:'取消',exact:true}).click();
    assert.equal(await sheet.getAttribute('data-font'),'guanxu');
    await rc(550,330);
    await command('编辑便利贴').click();
    await font.click();
    await page.getByRole('menuitemradio',{name:'喜脉喜欢体'}).click();
    await input.fill('第二次编辑');
    await page.getByText('发布到预览',{exact:true}).click();
    await input.waitFor({state:'hidden'});
    await page.reload();
    await sheet.waitFor();
    await page.mouse.move(550,430);await page.mouse.down();
    await page.mouse.move(550,302,{steps:4});
    await page.mouse.move(845,311,{steps:5});await page.mouse.up();
    await rc(845,330);
    await command('保存当前位置').click();
    await page.getByText('已保存位置',{exact:true}).waitFor();
    await page.goto(origin+'/archives/?notes=visitor');
    await sheet.waitFor();
    const placed=await sheet.boundingBox();
    assert(placed.x-initial.x>280);
    assert.equal(await sheet.getAttribute('data-font'),'xihuan');
    assert.match(await sheet.getAttribute('aria-label'),/第二次编辑/);
    await rc(845,330);
    assert.equal(await command('编辑便利贴').count(),0);
    await command('本次隐藏便利贴').click();
    assert(await sheet.isHidden());
    await page.reload();await sheet.waitFor();
    await page.goto(origin+'/tags/');
    assert.equal(await sheet.count(),0);
    await page.goto(origin+'/archives/?notes=preview');
    await sheet.waitFor();
    await rc(845,330);
    await command('删除便利贴').click();
    await page.click('.blog-dialog [data-cf-yes]')
    await sheet.waitFor({state:'detached'});
    await page.reload();
    assert.equal(await sheet.count(),0);
    await page.setViewportSize({width:375,height:590});
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    await rc(368,583);await within(main);
    await command('站内导航').click();await within(branch);
    await command('返回上级').click();
    await branch.waitFor({state:'hidden'});
    assert.deepEqual(errors,[]);
    console.log('PASS menu edges, interrupted transitions, compact menu, create/edit/reposition/hide/delete, page scope.');
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
