(() => {
  'use strict';
  const home = new URL(document.currentScript.dataset.home || '/',document.baseURI).href;
  const {computePosition,offset,flip,shift} = BlogFloating;
  const host = document.createElement('blog-context');
  const root = host.attachShadow({mode:'open'});
  root.innerHTML = `
    <style>
      :host {all:initial!important;--ink:#191919;--glass:rgb(255 255 255 / 40%);--edge:#ffffffa8;--rule:#16161626;--hover:#17171715;--light:1.03;--solid:#fafafa}
      :host([dark]) {--ink:#f7f7f7;--glass:rgb(20 20 20 / 40%);--edge:#fff3;--rule:#fff3;--hover:#ffffff20;--light:.62;--solid:#242424}
      * {box-sizing:border-box}
      [hidden] {display:none!important}
      [popover] {position:fixed;inset:auto;margin:0;padding:0;border:0;color:var(--ink);background:none;overflow:visible;
        z-index:2147483647;font:14px/1.4 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;color-scheme:normal}
      [popover]::backdrop {background:transparent;pointer-events:none}
      .panel {width:min(228px,100vw - 20px);max-height:calc(100dvh - 20px);overflow:auto;overscroll-behavior:contain;
        padding:6px;border:1px solid var(--edge);border-radius:17px;background:var(--glass);
        -webkit-backdrop-filter:blur(21px) saturate(1.25) brightness(var(--light));backdrop-filter:blur(21px) saturate(1.25) brightness(var(--light));
        box-shadow:0 14px 42px #1112,0 2px 6px #1111,inset 0 1px #fff1;scrollbar-width:thin}
      #main:focus {outline:none}
      #branch .panel {width:min(174px,100vw - 20px)}
      button {width:100%;display:flex;align-items:center;gap:12px;padding:0 12px;min-height:39px;cursor:pointer;
        font:inherit;font-weight:500;color:inherit;border:none;background:none;border-radius:10px;text-align:left;white-space:nowrap}
      button:hover,button[aria-expanded=true],button:focus-visible {background:var(--hover)}
      button:focus-visible {outline:1.5px solid currentColor;outline-offset:-2px}
      .bar {display:flex;justify-content:space-between;padding:0 2px}
      .bar button {justify-content:center;width:46px;padding:0}
      svg {width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
      .bar svg {width:18px;height:18px}
      svg.more {margin-left:auto;width:15px}
      hr {margin:5px 8px;border:0;border-top:1px solid var(--rule)}
      #status {left:50%;bottom:max(28px,env(safe-area-inset-bottom));transform:translateX(-50%);padding:10px 16px;
        background:var(--solid);border-radius:12px;box-shadow:0 5px 22px #0002;width:max-content;max-width:90vw}
      @media(pointer:coarse){button{min-height:44px}}
    </style>
    <div id="main" tabindex="-1" role="menu" aria-label="页面菜单" popover="manual" hidden><div class="panel"></div></div>
    <div id="branch" role="menu" aria-label="站内导航" popover="manual" hidden><div class="panel"></div></div>
    <div id="status" role="status" popover="manual" hidden></div>`;
  document.documentElement.append(host);
  const main=root.querySelector('#main'), branch=root.querySelector('#branch'), status=root.querySelector('#status');
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const icons={
    back:'M20 12H4m7-7-7 7 7 7',next:'M4 12h16m-7-7 7 7-7 7',reload:'M3 4v6h6M3 10a9 9 0 1 1 1.4 7',
    home:'M3 10 12 3l9 7v10H15v-7H9v7H3Z',link:'M9 15l6-6M8 10 5 13a4 4 0 0 0 6 6l3-3M16 14l3-3a4 4 0 1 0-6-6l-3 3',
    note:'M4 3h16v11l-7 7H4ZM13 21v-7h7M8 8h7M8 11h3',
    nav:'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z',
    more:'M9 5l7 7-7 7',copy:'M8 8h12v13H8ZM4 16H3V3h12v1',
    open:'M13 3h8v8M21 3 10 14M9 5H4v15h15v-5',top:'M4 4h16M12 21V8M6 14l6-6 6 6',
    login:'M13 4h7v16h-7M3 12h12M9 6l6 6-6 6',edit:'M4 15 16 3l5 5L9 20l-6 1ZM13 6l5 5',
    trash:'M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3M10 10v7M14 10v7',
    search:'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM16 16l6 6',
    archive:'M3 4h18v5H3ZM5 9v11h14V9M10 13h4',tag:'M3 3h9l9 9-9 9-9-9ZM8 8h.1',
    user:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 1 1 16 0',
    disc:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    chat:'M3 4h18v13H9l-6 4ZM8 9h8M8 13h5',paste:'M8 5H5v16h14V5h-3M8 3h8v5H8ZM9 13h6M9 17h4'
  };
  const icon=name=>`<svg class="${name}" viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
  function show(el) {
    el.hidden=false;
    if(el.showPopover && !el.matches(':popover-open')) el.showPopover();
  }
  function hide(el) {
    if(el.hidePopover && el.matches(':popover-open')) el.hidePopover();
    el.hidden=true;
  }
  function theme() {
    const mode=document.documentElement.dataset.theme;
    host.toggleAttribute('dark',mode ? mode==='dark' : matchMedia('(prefers-color-scheme: dark)').matches);
  }
  let messageTimer;
  function toast(message) {
    if (window.BlogDialog) return window.BlogDialog.toast(message);
    theme();
    status.textContent=message;
    show(status);
    clearTimeout(messageTimer);
    messageTimer=setTimeout(()=>hide(status),2200);
  }

  // Position the untransformed outer box. Sample the inner box before interrupting
  // an animation, and let only the current request hide its popover.
  function motionTo(el,open) {
    const panel=el.firstElementChild;
    const old=el.motion;
    const css=getComputedStyle(panel);
    const small={opacity:0,transform:'scale(.935) translateY(-2px)'};
    const full={opacity:1,transform:'none'};
    const from=old ? {opacity:css.opacity,transform:css.transform} : open ? small : full;
    old?.cancel();
    const run=panel.animate([from,open?full:small],{
      duration:motion.matches?0:open ? 185 : 110,
      easing:open?'cubic-bezier(.18,.85,.22,1)':'cubic-bezier(.45,0,.85,.5)',fill:'both'
    });
    el.motion=run;
    run.onfinish=()=>{
      if(el.motion!==run || el.opened!==open) return;
      if(!open) hide(el);
      el.motion=null;
      run.cancel();
    };
  }
  let trigger,openTimer,closeTimer,previous;
  const active=el=>!!el.opened;
  const items=el=>[...el.querySelectorAll('button')];
  function dismiss(el,instant=false) {
    el.ticket=(el.ticket||0)+1;
    el.opened=false;
    el.style.pointerEvents='none';
    if(el.hidden) return;
    if(instant || el.style.visibility==='hidden'){
      el.motion?.cancel();
      el.motion=null;
      hide(el);
    } else motionTo(el,false);
  }
  function closeBranch(instant=false) {
    clearTimeout(openTimer); clearTimeout(closeTimer);
    trigger?.setAttribute('aria-expanded','false');
    if(trigger)trigger.querySelector('.more').style.transform='';
    dismiss(branch,instant);
  }
  function close(restore=false) {
    closeBranch();
    dismiss(main);
    if(restore) previous?.focus?.({preventScroll:true});
  }
  async function place(el,ref,keyboard,compact=false) {
    const id=el.ticket=(el.ticket||0)+1;
    const child=el===branch && !compact;
    const fresh=el.hidden;
    el.opened=true;
    if(fresh) el.style.visibility='hidden';
    show(el);
    const pad=10;
    const result=await computePosition(ref,el,{
      strategy:'fixed',placement:child?'right-start':'bottom-start',
      middleware:[offset(child?5:2),flip({padding:pad,fallbackPlacements:child?['left-start']:['bottom-end','top-start','top-end']}),
        shift({padding:pad,crossAxis:true})]
    });
    if(el.ticket!==id) return;
    let {x,y,placement}=result;
    if(compact) {
      const box=main.getBoundingClientRect();
      x=box.x;
      y=Math.max(pad,Math.min(box.y,innerHeight-pad-el.offsetHeight));
      placement='bottom-start';
    }
    const rect=ref.getBoundingClientRect();
    el.dataset.side=placement.split('-')[0];
    if(child && trigger)trigger.querySelector('.more').style.transform=placement.startsWith('left')?'scaleX(-1)':'';
    Object.assign(el.style,{left:Math.round(x)+'px',top:Math.round(y)+'px',pointerEvents:'auto',visibility:'visible'});
    el.firstElementChild.style.transformOrigin=child
      ? (placement.startsWith('left')?'100%':'0%')+' '+Math.max(0,rect.y-y+rect.height/2)+'px'
      : (placement.endsWith('end')?'100%':'0%')+' '+(placement.startsWith('top')?'100%':'0%');
    motionTo(el,true);
    if(keyboard) items(el)[0]?.focus({preventScroll:true});
    else if(el===main && document.activeElement?.tagName==='IFRAME') main.focus({preventScroll:true});
  }

  function action(parent,label,symbol,fn,onlyIcon=false) {
    const button=document.createElement('button');
    button.type='button';
    button.setAttribute('role','menuitem');
    button.tabIndex=-1;
    button.setAttribute('aria-label',label);
    button.innerHTML=icon(symbol);
    if(onlyIcon) button.title=label;
    else button.append(label);
    if(fn) button.onclick=async()=>{
      close();
      try { await fn() } catch(e) {toast(e.message || '操作未完成')}
    };
    parent.append(button);
    return button;
  }
  const point=(x,y)=>({getBoundingClientRect:()=>new DOMRect(x,y,0,0)});
  function expand(keyboard=false) {
    clearTimeout(openTimer); clearTimeout(closeTimer);
    if(!active(main)) return;
    if(active(branch)){
      if(keyboard) items(branch)[0].focus();
      return;
    }
    trigger.setAttribute('aria-expanded','true');
    const panel=branch.firstElementChild;
    panel.replaceChildren();
    const rect=main.getBoundingClientRect();
    const compact=Math.max(rect.left,innerWidth-rect.right)<190;
    panel.style.width=compact?'min(228px,100vw - 20px)':'';
    if(compact){
      const back=action(panel,'返回上级','back');
      back.onclick=()=>{closeBranch();trigger.focus({preventScroll:true})};
      panel.append(document.createElement('hr'));
    }
    const catalog=[['动态','moments','chat'],['感知','perception','disc'],['追踪','habits','nav'],['归档','archives','archive'],['搜索','search','search'],['标签','tags','tag'],['关于','about','user']];
    const links=[...document.querySelectorAll('#mobileDrawerMenu a')];
    const ordered=links.map(link=>catalog.find(([,path])=>new URL(link.href).pathname==='/'+path+'/')).filter(Boolean);
    for(const [label,path,glyph] of (ordered.length?ordered:catalog)){
      action(panel,label,glyph,()=>location.assign(home+path+'/'));
    }
    const row=trigger.getBoundingClientRect();
    place(branch,compact?point(rect.x,rect.y-2):{getBoundingClientRect:()=>new DOMRect(rect.x,row.y,rect.width,row.height)},keyboard,compact);
  }
  function leave() {
    clearTimeout(openTimer);
    clearTimeout(closeTimer);
    closeTimer=setTimeout(()=>closeBranch(),260);
  }
  branch.onpointerenter=()=>clearTimeout(closeTimer);
  branch.onpointerleave=e=>{if(e.pointerType==='mouse')leave()};
  function open(event,x,y,keyboard=false) {
    theme();
    if(!active(main)) previous=document.activeElement;
    closeBranch(true);
    const target=event.composedPath()[0] || document.body;
    const panel=main.firstElementChild;
    panel.replaceChildren();
    const bar=document.createElement('div');
    bar.className='bar';panel.append(bar);
    action(bar,'后退','back',()=>history.back(),true);
    action(bar,'前进','next',()=>history.forward(),true);
    action(bar,'刷新','reload',()=>location.reload(),true);
    action(bar,'首页','home',()=>location.assign(home),true);
    const divider=()=>panel.append(document.createElement('hr'));
    divider();
    const add=(label,glyph,fn)=>action(panel,label,glyph,fn);
    const copy=async text=>{await navigator.clipboard.writeText(text);toast('已复制')};
    const textbox=target.matches?.('input,textarea') && target.selectionStart!=null;
    const selection=textbox ? target.value.slice(target.selectionStart,target.selectionEnd) :
      event.view?.getSelection()?.toString();
    if(selection && target.type!=='password') add('复制选中内容','copy',()=>copy(selection));
    if(textbox && !target.readOnly && !target.disabled) {
      add('粘贴','paste',async()=>{
        const text=await navigator.clipboard.readText();
        target.focus();
        const room=target.maxLength<0?text.length:Math.max(0,target.maxLength-target.value.length+target.selectionEnd-target.selectionStart);
        target.setRangeText(text.slice(0,room),'end');
        target.dispatchEvent(new Event('input',{bubbles:true}));
      });
    }
    const link=target.closest?.('a[href]');
    if(link && /^https?:$/.test(link.protocol)){
      add('在新标签页打开','open',()=>window.open(link.href,'_blank','noopener'));
      add('复制链接地址','link',()=>copy(link.href));
    }
    if(target.currentSrc && target.tagName==='IMG') add('复制图片地址','copy',()=>copy(target.currentSrc));
    add('复制页面地址','link',()=>copy(location.href));
    trigger=add('站内导航','nav');
    trigger.insertAdjacentHTML('beforeend',icon('more'));
    trigger.setAttribute('aria-haspopup','menu');
    trigger.setAttribute('aria-expanded','false');
    trigger.onclick=()=>expand(true);
    trigger.onpointerenter=e=>{
      if(e.pointerType!=='mouse') return;
      clearTimeout(closeTimer);
      openTimer=setTimeout(expand,105);
    };
    trigger.onpointerleave=e=>{if(e.pointerType==='mouse')leave()};
    add('回到顶部','top',()=>window.scrollTo({top:0,behavior:motion.matches?'instant':'smooth'}));
    window.BlogNotes?.menu({event,x,y,add,divider});
    panel.scrollTop=0;
    place(main,point(x,y),keyboard);
  }
  function intercept(event) {
    if (event.target.closest?.('dialog.blog-dialog[open]')) return;
    // The modal owns layer actions. Leave native editing menus available in its text fields.
    if (event.target.closest?.('dialog.cv-studio[open] :is(.cv-stage,.cv-stack,.cv-context,input,textarea,[contenteditable])')) return;
    event.preventDefault();
    event.stopPropagation();

    const keyboard=!event.clientX && !event.clientY && event.button!==2;
    const focus=event.target.getBoundingClientRect?.();
    open(event,keyboard && focus ? focus.left+12:event.clientX,keyboard && focus ? focus.top+12:event.clientY,keyboard);
  }
  window.addEventListener('contextmenu',intercept,true);
  window.addEventListener('message',e=>{
    if(e.data!=='about-scene:dismiss-menu' && e.data?.type!=='about-scene:menu') return;
    const frame=document.querySelector('.landscape-scene:not([hidden]) iframe');
    if(!frame || e.source!==frame.contentWindow)return;
    if(e.data==='about-scene:dismiss-menu'){if(active(main))close();return}
    const {x,y}=e.data, rect=frame.getBoundingClientRect();
    if(Number.isFinite(x) && Number.isFinite(y) && x>=0 && y>=0 && x<=rect.width && y<=rect.height)
      open(e,rect.left+x,rect.top+y);
  });
  window.addEventListener('pointerdown',e=>{
    if(active(main) && !e.composedPath().includes(host) && e.button!==2) close();
  },true);
  function onLayout(){if(active(main)) close()}
  window.addEventListener('resize',onLayout);
  window.addEventListener('blur',onLayout);
  window.addEventListener('scroll',e=>{if(!e.composedPath().includes(host))onLayout()},true);
  window.addEventListener('keydown',e=>{
    if(!active(main))return;
    const el=active(branch)?branch:main;
    const buttons=items(el);
    const at=buttons.indexOf(root.activeElement);
    if(e.key==='Escape'||e.key==='ArrowLeft'){
      if(el===branch){closeBranch();trigger.focus({preventScroll:true})}
      else close(true);
    } else if(e.key==='ArrowRight' && el===main) expand(true);
    else if(['ArrowDown','ArrowUp','Home','End','Tab'].includes(e.key)){
      const down=e.key==='ArrowDown'||(e.key==='Tab'&&!e.shiftKey);
      const i=e.key==='Home'?0:e.key==='End'?buttons.length-1:at<0?(down?0:buttons.length-1):(at+(down?1:-1)+buttons.length)%buttons.length;
      buttons[i]?.focus();
    } else return;
    e.preventDefault();e.stopPropagation();
  },true);
  window.BlogMenu={toast,close,open};
})();
