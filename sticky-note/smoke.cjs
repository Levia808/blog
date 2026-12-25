// NODE_PATH=../writing/node_modules node smoke.cjs (from sticky-note/)
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome'});
  try {
    const errors=[];
    const open=async opts=>{
      const page=await browser.newPage(opts);
      page.setDefaultTimeout(3000);
      page.on('pageerror',e=>errors.push(e.message));
      await page.goto(pathToFileURL(__dirname+'/index.html').href);
      await page.evaluate(()=>document.fonts.ready);
      return page;
    };
    const page=await open({viewport:{width:1280,height:800}});
    assert(await page.evaluate(()=>[...document.fonts].some(f=>f.family==='LeviaGuanXu' && f.status==='loaded')),
      'local GuanXu font loaded');
    const sheet=page.locator('.sheet');
    const canvas=page.locator('.paper3d');
    await canvas.waitFor();
    const heartPixels=async()=>{
      const image=await page.screenshot({clip:{x:430,y:160,width:420,height:420}});
      return page.evaluate(async base64=>{
        const img=new Image();
        img.src='data:image/png;base64,'+base64;
        await img.decode();
        const c=document.createElement('canvas');
        c.width=c.height=420;
        const ctx=c.getContext('2d');
        ctx.drawImage(img,0,0);
        const data=ctx.getImageData(0,0,420,420).data;
        let count=0;
        for(let i=0;i<data.length;i+=4) if(data[i]>180 && data[i]-data[i+1]>64 && data[i+2]<160) count++;
        return count;
      },image.toString('base64'));
    };
    assert(await heartPixels()>100,'illustration rendered onto the 3D surface');
    const ink=()=>page.locator('.peel-top .handwriting').evaluate(c=>c.toDataURL());
    const originalInk=await ink();
    await page.locator('#edit').click();
    const font=page.locator('.font-trigger');
    const scale=page.getByRole('slider',{name:'字号'});
    const pixels=()=>sheet.locator('.peel-top .message').evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
    const fullSize=await pixels();
    const message=page.getByLabel('留言');
    const initialText=await message.inputValue();
    const long='天'.repeat(188)+'🌤'+'\n晴'.repeat(11);
    for(const [value,error] of [[long+'天','超出 1 字'],[long+'\n','超出 1 行']]){
      await message.fill(value);
      assert.equal(await message.inputValue(),value);
      assert.equal(await message.evaluate(el=>el.validationMessage),error);
    }
    await message.fill(long);
    assert.equal(await page.locator('#message-count').textContent(),'200 / 200 字 · 12 / 12 行');
    assert(await message.evaluate(el=>el.validity.valid));
    assert(await pixels()>0 && await pixels()<fullSize);
    assert(await sheet.locator('.peel-top .message').evaluate(el=>
      el.offsetHeight<=el.parentElement.clientHeight && el.scrollWidth<=el.parentElement.clientWidth));
    await message.fill(initialText);
    assert.equal(await pixels(),fullSize);
    assert.equal(await ink()===originalInk,true,'shortening restores ink');
    await scale.press('Home');
    assert(await pixels()<fullSize*.7);
    assert(await ink()!==originalInk,'size change repaints handwriting');
    for(let i=0;i<8;i++)await scale.press('ArrowRight');
    assert(await ink()===originalInk,'restoring size restores ink');
    for(const name of ['棒棒体','小芽体','瑞美加张清平硬笔行书','我逸清晨体','贯旭体','喜脉喜欢体']){
      await font.click();
      await page.getByRole('menuitemradio',{name}).click();
      await page.evaluate(()=>document.fonts.ready);
      assert.equal(await ink()===originalInk,name==='贯旭体','font choice changes ink deterministically');
    }
    await page.keyboard.press('Escape');
    await page.locator('.sheet[data-font=guanxu]').waitFor();
    assert(await ink()===originalInk,'cancel restores committed handwriting');
    const marks=await page.evaluate(()=>{
      note.update({message:'天天天天',signature:'Levia',cat:false,angle:0});
      const c=note.host.shadowRoot.querySelector('.peel-top .handwriting');
      const ctx=c.getContext('2d');
      const coverage=(x,y,w,h)=>{
        const pixels=ctx.getImageData(x,y,w,h).data;
        let total=0;
        for(let i=3;i<pixels.length;i+=4) total+=pixels[i];
        return Math.round(total/255);
      };
      return {glyphs:[0,1,2,3].map(i=>coverage(288+i*112,350,112,180)),
        signature:coverage(500,700,500,260)};
    });
    assert(marks.glyphs.every(n=>n>100),'all four characters have ink');
    assert(new Set(marks.glyphs).size>=3,'repeated characters vary in ink coverage');
    assert(marks.signature>100,'handwritten signature is present');
    await page.evaluate(()=>note.update(defaults,true));
    assert(await ink()===originalInk,'restoring the text reproduces the original handwriting');
    const initial=await sheet.boundingBox();
    const bin=page.locator('#bin');
    assert(await bin.isHidden());
    const center=async locator=>{
      const b=await locator.boundingBox();
      return [b.x+b.width/2,b.y+b.height/2];
    };
    const lift=async()=>{
      const [cx,cy]=await center(sheet);
      await page.mouse.move(cx,cy+143);
      await page.mouse.down();
      await page.mouse.move(cx,cy+64,{steps:5});
      assert(await sheet.evaluate(el=>el.classList.contains('peeling')));
      assert(await bin.isHidden());
      assert.deepEqual(await center(sheet),[cx,cy]);
      await page.mouse.move(cx,cy-12,{steps:4});
      assert(await sheet.evaluate(el=>el.classList.contains('held')));
      await bin.waitFor();
    };
    const drag=async(x,y)=>{
      await lift();
      await page.mouse.move(x,y-10.3,{steps:9});
      await page.mouse.up();
      await page.waitForTimeout(350);
    };
    // Tapping, dragging the centre, horizontal/downward pulls, a short pull,
    // or dragging straight to the bin without peeling cannot move the sheet.
    for(const [start,x,y] of [[372,640,372],[372,640,150],[520,820,520],[520,640,600],[520,640,430],[520,1195,714]]) {
      await page.mouse.move(640,start);
      await page.mouse.down();
      await page.mouse.move(x,y,{steps:6});
      await page.mouse.up();
      assert.deepEqual(await sheet.boundingBox(),initial);
      assert(await sheet.evaluate(el=>!el.classList.contains('held')));
    }
    // An ordinary overlay and hostile global styles must not swallow the note.
    await page.evaluate(()=>{
      document.body.insertAdjacentHTML('beforeend','<div id="cover" style="position:fixed;inset:0;z-index:2147483647;filter:blur(3px);transform:translateZ(0);background:white"></div>');
      document.body.style.cssText='filter:grayscale(1);overflow:hidden;clip-path:inset(5px);transform:translateZ(0)';
      document.head.insertAdjacentHTML('beforeend','<style>.sheet,.paper,.message { display:none!important } levia-note {opacity:0!important;filter:blur(40px)!important}</style>');
    });
    assert(await page.evaluate(()=>document.elementFromPoint(640,372).matches('levia-note:popover-open')));
    assert.equal(await page.locator('levia-note').evaluate(e=>getComputedStyle(e).opacity),'1');
    await drag(332,400);
    assert(await ink()===originalInk,'peeling and moving keep the ink');
    assert(Math.abs((await center(sheet))[0]-332)<2);
    await lift();
    await page.mouse.move(520,470);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.waitForTimeout(300);
    assert(Math.abs((await center(sheet))[0]-332)<2);
    await page.reload();
    assert.deepEqual(await sheet.boundingBox(),initial);
    await page.evaluate(()=>document.fonts.ready);
    assert(await ink()===originalInk,'handwriting survives reload');
    await page.locator('#edit').click();
    await page.locator('textarea').fill('测试留言');
    await page.locator('input[name=signature]').fill('新署名');
    await page.locator('input[name=cat]').uncheck();
    await page.locator('button[type=submit]').click();
    assert.equal(await page.locator('.peel-top .message').textContent(),'测试留言');
    assert.equal(await heartPixels(),0,'illustration removed on edit');
    const editedInk=await ink();
    await page.getByRole('button',{name:'晴空蓝'}).click();
    assert(await ink()===editedInk,'paper colour is independent of ink');
    assert.equal(await sheet.evaluate(e=>e.style.getPropertyValue('--color')),'#b3dcff');
    const beforeBin=await sheet.boundingBox();
    await lift();
    const target=await bin.evaluate(el=>[el.offsetLeft+el.offsetWidth/2,el.offsetTop+el.offsetHeight/2]);
    // Reverse mid-shrink, then reverse mid-recovery. Translation must not lag.
    const scaleAt=ratio=>sheet.evaluate((el,t)=>{
      const a=el.getAnimations().find(a=>a.transitionProperty==='scale');
      if(!a) throw Error('missing scale transition');
      a.pause();
      a.currentTime=t*a.effect.getTiming().duration;
      return parseFloat(getComputedStyle(el).scale);
    },ratio);
    await page.mouse.move(...target);
    const small=await scaleAt(.45);
    assert(small>.49 && small<1);
    await page.mouse.move(780,420);
    assert(Math.abs((await center(sheet))[0]-780)<1);
    assert(Math.abs(await scaleAt(0)-small)<.01);
    const recovering=await scaleAt(.35);
    assert(recovering>small && recovering<1);
    await page.mouse.move(...target);
    assert(Math.abs(await scaleAt(0)-recovering)<.01);
    await sheet.evaluate(el=>el.getAnimations().forEach(a=>a.finish()));
    await page.mouse.up();
    await bin.waitFor({state:'hidden'});
    await page.locator('#undo').click();
    assert.deepEqual(await sheet.boundingBox(),beforeBin);
    await sheet.focus();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Delete');
    await page.locator('#undo').waitFor();
    await page.reload();
    assert.deepEqual(await sheet.boundingBox(),initial);
    assert(await heartPixels()>100,'illustration restored on reload');
    await page.evaluate(()=>{
      note.destroy();
      document.body.style.minHeight='2600px';
      window.testNote=createStickyNote({...defaults,bin:document.querySelector('#bin'),position:'page',y:1400});
      window.scrollTo(0,1000);
    });
    assert(Math.abs((await center(sheet))[1]-400)<1);
    await drag(480,360);
    await page.evaluate(()=>window.scrollTo(0,1120));
    assert(Math.abs((await center(sheet))[1]-240)<2);
    await page.locator('.paper3d').evaluate(el=>el.getContext('webgl').getExtension('WEBGL_lose_context').loseContext());
    await page.locator('.peel-top .doodle').waitFor();
    assert(await ink()===originalInk,'fallback keeps the handwriting');
    assert(await page.locator('.peel-back .handwriting').evaluate(c=>c.toDataURL())===originalInk,'back carries the same ink');
    await drag(620,460);
    assert(Math.abs((await center(sheet))[1]-460)<2);
    await page.close();

    const phone=await open({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
    const paper=phone.locator('.sheet');
    assert(await phone.locator('.peel-top .doodle').isVisible());
    await phone.emulateMedia({reducedMotion:'no-preference'});
    await phone.locator('.paper3d').waitFor();
    const start=await center(paper);
    await phone.touchscreen.tap(...start);
    await phone.touchscreen.tap(195,520);
    assert.deepEqual(await center(paper),start);
    const session=await phone.context().newCDPSession(phone);
    const touch=(type,x,y)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y}]:[]});
    await touch('touchStart',195,520);
    await touch('touchMove',195,431);
    await touch('touchEnd');
    assert.deepEqual(await center(paper),start);
    await touch('touchStart',195,520);
    await touch('touchMove',195,385);
    await touch('touchMove',195,322);
    await touch('touchEnd');
    assert(Math.abs((await center(paper))[1]-324)<3);
    await phone.emulateMedia({reducedMotion:'reduce'});
    await phone.locator('.peel-top .doodle').waitFor();
    await touch('touchStart',195,450);
    await touch('touchMove',195,305);
    await touch('touchMove',...await center(phone.locator('#bin')));
    await touch('touchEnd');
    await phone.locator('#undo').waitFor();
    assert(await paper.isHidden());
    assert.deepEqual(errors,[]);
    console.log('Passed: stable handwriting, repeated characters, signature, 3D texture pixels, WebGL loss fallback, file://, top layer, peel gate, drag/cancel, edit, colour, bin/undo, keyboard, reload, page scroll, mobile peel/drag, reduced motion.');
  } finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
