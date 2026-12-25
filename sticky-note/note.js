(() => {
  'use strict';
  const base = document.currentScript.src || document.baseURI;
  const cdn = 'https://cdn.jsdelivr.net/gh/Levia808/blog@d3361e87cab20be70657610756782d4ed807dec6/';
  const local = location.protocol==='file:' || ['localhost','127.0.0.1','[::1]'].includes(location.hostname);
  const fonts = new Map();
  // Only catalog keys can select a resource. Registering a face does not fetch it.
  for(const [id,family,name] of [
    ['guanxu','LeviaGuanXu','贯旭体'],['xihuan','LeviaXiHuan','喜脉喜欢体'],
    ['bangbang','LeviaBangBang','棒棒体'],['xiaoya','LeviaXiaoYa','小芽体'],
    ['zhangqingping','LeviaZhangQingPing','瑞美加张清平硬笔行书'],
    ['woyiqingchen','LeviaWoYiQingChen','我逸清晨体']
  ]) {
    const file=id+'.woff2';
    const bundled=new URL('vendor/'+file,base).href;
    const sources=local ? [bundled,cdn+file] : [cdn+file,bundled];
    const face=new FontFace(family,sources.map(url=>'url("'+url+'") format("woff2")').join(','));
    document.fonts.add(face);
    const label=new FontFace(family+'Label','url("'+new URL('vendor/'+id+'-label.woff2',base).href+'") format("woff2")');
    document.fonts.add(label);
    fonts.set(id,{face,label,name});
  }

  // Count Unicode code points like PostgreSQL. Line breaks have their own limit.
  window.checkStickyMessage = function(input) {
    const value=input.value;
    let chars=0, lines=1;
    for(const char of value) {
      if(char==='\n') lines++;
      else chars++;
    }
    const error=chars>200?'超出 '+(chars-200)+' 字':lines>12?'超出 '+(lines-12)+' 行':'';
    input.setCustomValidity(error || (!value.trim()?'请写下留言':''));
    const meter=input.form.querySelector('.note-count');
    meter.textContent=error || chars+' / 200 字 · '+lines+' / 12 行';
    meter.classList.toggle('over',!!error);
    return !error;
  };

  // The same catalog drives both editors. Keep unselected samples inside the
  // closed popover so simply opening the editor doesn't download every font.
  window.setStickyFontPicker = function(form,id) {
    const group=form.querySelector('.note-fonts');
    if(!group.childElementCount) {
      group.innerHTML=`<style>
        .note-fonts {margin:8px 0}
        .note-fonts button {display:flex;align-items:center;gap:10px;width:100%;min-height:44px;
          padding:0 12px;border-radius:9px;white-space:nowrap;font-weight:400}
        .note-fonts .font-trigger {border:1px solid var(--line);font-size:14px}
        .font-trigger span {margin-left:auto;font-size:21px;line-height:1.25;overflow:hidden;text-overflow:ellipsis}
        .font-trigger svg {width:16px;height:16px;transition:rotate .16s}
        .font-trigger[aria-expanded=true] svg {rotate:90deg}
        .note-fonts [role=menu] {position:fixed;inset:auto;margin:0;width:min(252px,100vw - 24px);
          max-height:min(320px,55dvh);overflow:auto;overscroll-behavior:contain;padding:6px;
          color:var(--ink);background:var(--bg,var(--panel));border:1px solid var(--line);
          box-shadow:0 8px 28px #10101024;border-radius:14px;opacity:0;scale:.96;
          transition:opacity .14s,scale .16s,display .16s allow-discrete,overlay .16s allow-discrete}
        .note-fonts [role=menu]:popover-open {opacity:1;scale:1}
        .note-fonts [role=menu]:not(:popover-open) {pointer-events:none}
        @starting-style { .note-fonts [role=menu]:popover-open {opacity:0;scale:.96} }
        .note-fonts [role=menuitemradio] {font-size:clamp(16px,6vw,20px);line-height:1.3;justify-content:space-between;padding:0 8px}
        .note-fonts [aria-checked=true]::after {content:"";width:6px;height:12px;border:solid currentColor;
          border-width:0 2px 2px 0;rotate:45deg;margin:-3px 4px 0 0}
        .note-fonts button:is(:hover,[aria-expanded=true],[aria-checked=true]) {background:#8882}
        .note-fonts button:focus-visible {outline:2px solid #4284da;outline-offset:-2px}
        @media(prefers-reduced-motion:reduce){.note-fonts [role=menu],.font-trigger svg {transition:none}}
      </style>
      <input type="hidden" name="font_id">
      <button type="button" class="font-trigger" aria-haspopup="menu" aria-expanded="false" popovertarget="note-font-menu">
        字体<span></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
      <div id="note-font-menu" role="menu" aria-label="字体" popover="auto"></div>`;
      const trigger=group.querySelector('button'), menu=group.querySelector('[role=menu]');
      const field=form.elements.font_id;
      const close=()=>{menu.hidePopover();trigger.focus({preventScroll:true})};
      for(const [key,{label,name}] of fonts) {
        const option=document.createElement('button');
        option.type='button';
        option.tabIndex=-1;
        option.setAttribute('role','menuitemradio');
        option.setAttribute('aria-label',name);
        option.value=key;
        option.textContent=name;
        option.style.fontFamily=label.family+', cursive';
        option.onclick=()=>{
          close();
          if(field.value===key)return;
          setStickyFontPicker(form,key);
          field.dispatchEvent(new Event('input',{bubbles:true}));
        };
        menu.append(option);
      }
      function position(){
        const row=trigger.getBoundingClientRect();
        const box=(form.closest('dialog') || form).getBoundingClientRect();
        const w=menu.offsetWidth;
        const left=box.left>=w+20 && (form.dataset.side==='left' || innerWidth-box.right<w+20);
        const right=!left && innerWidth-box.right>=w+20;
        const spaceBelow=innerHeight-row.bottom-18, spaceAbove=row.top-18;
        const below=spaceBelow>=Math.min(menu.scrollHeight+2,320) || spaceBelow>=spaceAbove;
        menu.style.maxHeight=right||left?'':'min(320px,'+Math.max(90,spaceBelow,spaceAbove)+'px)';
        const h=menu.offsetHeight;
        const x=right?box.right+8:left?box.left-w-8:row.right-w;
        const y=right||left?row.top-6:below?row.bottom+6:row.top-h-6;
        menu.style.left=Math.max(12,Math.min(x,innerWidth-w-12))+'px';
        menu.style.top=Math.max(12,Math.min(y,innerHeight-h-12))+'px';
        menu.style.transformOrigin=right?'left top':left||below?'right top':'right bottom';
      }
      menu.onbeforetoggle=e=>trigger.setAttribute('aria-expanded',e.newState==='open');
      function open(){
        menu.showPopover({source:trigger});
        position();
        // Focus synchronously so the next key reaches the menu even mid-transition.
        const selected=menu.querySelector('[aria-checked=true]');
        selected.focus({preventScroll:true});
        selected.scrollIntoView({block:'nearest'});
      }
      trigger.onclick=e=>{
        e.preventDefault();
        if(menu.matches(':popover-open'))close();
        else open();
      };
      trigger.onkeydown=e=>{
        if(['ArrowRight','ArrowDown','ArrowUp'].includes(e.key)){
          e.preventDefault();
          open();
        }
      };
      menu.onkeydown=e=>{
        if(['Escape','ArrowLeft','Tab'].includes(e.key)){
          if(e.key!=='Tab')e.preventDefault();
          e.stopPropagation();
          close();
          return;
        }
        const items=[...menu.children], i=items.indexOf(e.target);
        const next={ArrowDown:(i+1)%items.length,ArrowUp:(i+items.length-1)%items.length,Home:0,End:items.length-1};
        if(Object.hasOwn(next,e.key)){
          e.preventDefault();
          items[next[e.key]].focus();
        }
      };
      const dismiss=()=>{if(menu.matches(':popover-open'))menu.hidePopover()};
      form.addEventListener('scroll',dismiss);
      form.closest('dialog')?.addEventListener('scroll',dismiss);
      window.addEventListener('resize',dismiss);
    }
    const key=fonts.has(id)?id:'guanxu';
    const {face,name,label}=fonts.get(key), current=group.querySelector('span');
    form.elements.font_id.value=key;
    current.textContent=name;
    current.style.fontFamily=label.family+', cursive';
    form.style.setProperty('--editing-font',face.family);
    for(const option of group.querySelectorAll('[role=menuitemradio]')) option.setAttribute('aria-checked',option.value===key);
  };

  // One deterministic height field for the whole sheet. Clumps of pulp have
  // softer edges than individual fibres, which mostly follow the paper grain.
  function paperStock() {
    let seed=731;
    const random=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
    const tile=document.createElement('canvas'), c=tile.getContext('2d');
    tile.width=tile.height=512;
    c.fillStyle='#808080';
    c.fillRect(0,0,512,512);
    const layer=document.createElement('canvas'), noise=layer.getContext('2d');
    for(const [size,weight] of [[18,.14],[68,.20],[215,.27],[512,.31]]){
      layer.width=layer.height=size;
      const image=noise.createImageData(size,size), data=image.data;
      for(let i=0;i<data.length;i+=4){
        data[i]=data[i+1]=data[i+2]=255*random();
        data[i+3]=255;
      }
      noise.putImageData(image,0,0);
      c.globalAlpha=weight;
      c.drawImage(layer,0,0,512,512);
    }
    c.lineCap='round';
    for(let i=0;i<6300;i++){
      const x=random()*512, y=random()*512, a=(random()-.5)*Math.PI;
      const length=3+random()**3*29, dx=Math.cos(a)*length, dy=Math.sin(a)*length*.7;
      c.globalAlpha=.13+random()*.46;
      c.lineWidth=.42+random()*.85;
      c.strokeStyle=random()<.52?'#fff':'#211d12';
      c.beginPath();
      c.moveTo(x,y);
      c.quadraticCurveTo(x+dx*.5+random()*4-2,y+dy*.5+random()*4-2,x+dx,y+dy);
      c.stroke();
    }
    return tile;
  }
  const tile=paperStock();
  const grain=tile.toDataURL('image/jpeg',.88);
  const clamp = (n,min,max) => Math.max(min,Math.min(n,max));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');

  const letters = typeof Intl.Segmenter==='function' && new Intl.Segmenter('zh',{granularity:'grapheme'});

  // Follow browser wrapping, including blank lines. Keep joined letters in one run.
  function writeText(ctx,el,box,seed) {
    const node=el.firstChild;
    if(!node) return;
    const style=getComputedStyle(el), em=parseFloat(style.fontSize);
    const range=document.createRange();
    const runs=[];
    let index=0, last;
    for(const part of letters ? letters.segment(node.data) : node.data) {
      const char=part.segment ?? part;
      range.setStart(node,index);
      index+=char.length;
      range.setEnd(node,index);
      seed=Math.imul(seed^char.codePointAt(0),16777619);
      if(!char.trim()) { last=null; continue }
      const rect=range.getBoundingClientRect();
      const join=/^[\p{L}\p{N}]/u.test(char) && !/\p{Script=Han}/u.test(char);
      if(join && last?.join && Math.abs(rect.top-last.top)<em*.45) {
        last.text+=char;
        last.left=Math.min(last.left,rect.left);
        last.right=Math.max(last.right,rect.right);
      } else {
        last={text:char,join,seed,left:rect.left,right:rect.right,top:rect.top,height:rect.height};
        runs.push(last);
      }
    }
    for(const run of runs) {
      const x=(run.left+run.right)/2-box.left-box.width/2;
      const y=run.top+run.height/2-box.top-box.height/2;
      window.drawHandwrittenRun(ctx,run.text,x,y,em,style.fontFamily,run.seed);
    }
  }

  function writeInk(sheet,canvas,size) {
    const ctx=canvas.getContext('2d');
    const msg=sheet.querySelector('.message'), sig=sheet.querySelector('.signature');
    const transform=sheet.style.transform;
    sheet.style.transform=msg.style.transform=sig.style.transform='none';
    try {
      const origin=sheet.getBoundingClientRect();
      ctx.clearRect(0,0,canvas.width,canvas.height);
      const scale=canvas.width/size;
      for(const el of [msg,sig.firstElementChild]) {
        if(!el.textContent) continue;
        const box=el.getBoundingClientRect();
        ctx.save();
        ctx.scale(scale,scale);
        ctx.translate(box.left-origin.left+box.width/2,box.top-origin.top+box.height/2);
        ctx.rotate((el===msg ? .8 : -6)*Math.PI/180);
        writeText(ctx,el,box,el===msg ? 2166136261 : 314159265);
        ctx.restore();
      }
    } finally {
      sheet.style.transform=transform;
      msg.style.transform=sig.style.transform='';
    }
  }

  window.createStickyNote = function(options) {
    // In page mode, coordinates belong to the document, not an ancestor's transform.
    const onPage = options.position === 'page';
    // A browser top-layer popover always wins over the site's navigation.
    const layer=Number.isInteger(options.zIndex) ? options.zIndex : null;
    const host = document.createElement('levia-note');
    const root = host.attachShadow({mode:'open'});
    root.innerHTML = `
    <style>
      :host {
        all:initial!important; position:${onPage?'absolute':'fixed'}!important; inset:0!important;
        z-index:${layer ?? 2147483647}!important; display:block!important; pointer-events:none!important;
        overflow:visible!important; direction:ltr!important; isolation:isolate!important;
      }
      :host([inert]) { visibility:hidden!important; overflow:clip!important }
      :host::backdrop { pointer-events:none!important; background:transparent!important }
      .sheet {
        position:absolute; left:0; top:0; transform-origin:center;
        user-select:none; -webkit-user-select:none; -webkit-touch-callout:none; touch-action:auto;
        cursor:default; pointer-events:auto; outline:none; container-type:inline-size;
        color:#282621; text-align:center;
      }
      .sheet.pending { visibility:hidden }
      .sheet:focus-visible { outline:3px solid #4984ce; outline-offset:8px }
      .sheet .grip {
        position:absolute; bottom:0; inset-inline:0; height:32%;
        cursor:n-resize; pointer-events:auto; touch-action:none;
      }
      .sheet.held,.sheet.held .grip { cursor:grabbing }
      .sheet.peeling,.sheet.peeling .grip { cursor:n-resize }
      /* Only size interpolates. Pointer tracking never waits for the transition. */
      .sheet { scale:1; transition:scale .24s cubic-bezier(.2,.72,.28,1) }
      .sheet.near { scale:.49; transition-duration:.19s }
      @media(prefers-reduced-motion:reduce) { .sheet { transition:none } }
      .sheet * { pointer-events:none; box-sizing:border-box }
      .sheet[hidden],[hidden] { display:none!important }
      .sheet::before,.sheet::after {
        content:""; position:absolute; z-index:-1;
        background:#261b0e; transform-origin:top center;
        opacity:calc(.34 - var(--lift)*.12);
        scale:1 calc(1 - var(--shorten));
      }
      .sheet::before {
        inset:1% 2.5% -.5% .7%; transform:skewX(-.6deg) rotate(-.5deg);
        border-radius:0 0 25% 5%; filter:blur(calc(6px + var(--lift)*14px));
        top:calc(4% + var(--lift)*6%);
      }
      .sheet::after {
        inset:calc(45% - var(--shorten)*45%) 3% -3.3% 2%; border-radius:0 0 35% 42%;
        transform:translate(1%,calc(var(--lift)*12%)) rotate(.6deg);
        filter:blur(calc(12px + var(--lift)*8px)); opacity:.24;
      }
      .paper,.peel-layer,.ink,.content { position:absolute; inset:0; width:100%; height:100%; transform-origin:top left }
      .paper {
        filter:drop-shadow(0 1px 1px #27190b36);
        clip-path:polygon(0 0,100% 0,100% 87%,99.85% 96%,98% 100%,83% 99.55%,66% 99.25%,50% 99.15%,33% 99.36%,15% 99.72%,0 100%);
      }
      .peel-bottom { display:none }
      .peel-top,.peel-back {
        background-color:var(--color);
        background-image:linear-gradient(179.6deg,#84630b10 0%,#8e610914 12%,#815a0a13 13.9%,#5638050a 14.2%,transparent 15%,#fff2 46%,#fff1 75%,#67451109 94%,#ffffff26 99%),
          linear-gradient(101deg,#fff2,transparent 17%,#fff1 76%,#62420c0a 95%,#fff1);
        box-shadow:inset 0 1px #fff6,inset 1px 0 #fff4,inset -1px -1px #55390617;
        overflow:hidden;
      }
      .peel-top::before,.peel-back::before {
        content:""; position:absolute; inset:0; opacity:.18;
        background:var(--pulp) center/100% 100%;
        mix-blend-mode:overlay;
      }
      .peel-top::after,.peel-back::after {
        content:""; position:absolute; inset:0; pointer-events:none;
        background:var(--pulp) center/100% 100%; opacity:.08; mix-blend-mode:multiply;
      }
      .peel-back::after { transform:scaleX(-1) }
      .peel-back {
        background-image:linear-gradient(110deg,#fff4,transparent 70%,#fff2);
        box-shadow:inset -1px 0 #fff7,inset 0 -1px #fff9;
      }
      .peel-back .ink { opacity:.085; transform:scaleX(-1); transform-origin:center }
      .content {
        inset:14% auto auto 50%; transform:translateX(-50%); width:var(--measure); height:var(--room);
        display:flex; align-items:center; justify-content:center;
      }
      .message {
        margin:0; font:normal 11cqw/1.32 var(--note-font),"Kaiti SC",KaiTi,cursive;
        max-width:100%; white-space:pre-wrap; overflow-wrap:anywhere; tab-size:2; transform:rotate(.8deg);
        color:transparent;
      }
      .doodle { position:absolute; left:var(--cat-left); top:var(--cat-top); width:var(--cat-width); transform:rotate(-2deg) }
      .signature {
        position:absolute; right:10%; bottom:var(--sig-inset); max-width:65%;
        font:normal 10cqw/1 var(--note-font),"Kaiti SC",KaiTi,cursive; transform:rotate(-6deg);
        overflow-wrap:anywhere;
      }
      .signature span { color:transparent }
      .handwriting { position:absolute; inset:0; width:100%; height:100% }
      .signature svg { display:block; width:100%; height:3cqw }
      .sheet.held .paper { filter:drop-shadow(1px 2px 2px #27190b24) }
      .paper3d { display:none; position:absolute; inset:-30%; width:160%; height:160% }
      .spatial .paper3d { display:block }
      .spatial .paper { visibility:hidden }
      .sheet.spatial::before,.sheet.spatial::after { display:none }
      .sheet.spatial .grip { z-index:1 }
    </style>
    <div class="sheet pending" role="button" tabindex="0" aria-roledescription="便利贴" aria-describedby="help">
      <div class="paper" aria-hidden="true">
        <div class="peel-top">
          <div class="ink">
            <div class="content"><p class="message"></p></div>
            <canvas class="handwriting" width="1024" height="1024"></canvas>
            <svg class="doodle" viewBox="0 0 166 119" fill="none" stroke="currentColor" stroke-width="3.1" stroke-linecap="round" stroke-linejoin="round">
              <path d="M28 73C22 62 25 49 31 40Q31 13 35 11Q40 10 55 25Q69 20 84 24Q104 6 106 9Q110 12 108 39Q120 52 114 73C135 45 159 65 145 82Q140 88 133 85Q126 82 132 75Q128 75 121 90"/>
              <path d="M28 71Q22 86 29 92M113 71Q119 84 114 94M5 94Q77 92 141 95L154 95M15 99Q45 97 59 99M107 100L132 100"/>
              <path d="M35 93C29 80 54 79 55 90C58 102 39 100 35 93M42 91L43 97M48 91L49 97M85 93C81 80 106 81 105 92C104 102 88 100 85 93M93 92L94 98M99 92L100 97" fill="var(--color)"/>
              <path d="M43 54Q48 46 54 54M82 53Q87 46 92 53M61 61Q66 67 69 60Q73 66 78 60M67 56L71 56L69 58Z"/>
              <path d="M16 54L33 57M14 63L31 62M106 55L123 52M107 61L122 63M60 26L61 32M68 24L69 33M77 25L76 31" stroke-width="2.4"/>
              <path d="M120 30L129 19M126 36L139 32M15 39L8 32" stroke-width="2.5"/>
              <g stroke="#e96749" stroke-width="2.6">
                <path d="M38 62L35 68M44 62L41 67M48 63L46 67M92 62L90 67M98 62L95 68M102 63L100 67"/>
                <path d="M140 25Q121 8 133 6Q139 5 141 13Q149 1 154 9Q158 15 140 25Z" fill="#f77b61"/>
              </g>
            </svg>
            <div class="signature"><span></span><svg viewBox="0 0 110 12" preserveAspectRatio="none" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 8Q54 -1 106 5Q62 5 43 10"/></svg></div>
          </div>
        </div>
        <div class="peel-back"></div>
      </div>
      <div class="grip" aria-hidden="true"></div>
    </div>
    <span id="help" hidden>按住底边向上撕，撕下后拖动，松手贴上。键盘按向上键撕下，再用方向键移动，回车贴上，删除键丢弃，Esc 取消。</span>`;
    const $ = s => root.querySelector(s);
    const sheet = $('.sheet');
    const paper = $('.paper');
    paper.style.setProperty('--pulp','url('+grain+')');
    const grip = $('.grip');
    const bin = options.bin;
    const nativeLayer = layer===null && typeof host.showPopover === 'function';
    if (nativeLayer) host.popover = 'manual';
    document.documentElement.append(host);
    if (nativeLayer) host.showPopover();

    let surface;
    const spatial=()=>surface?.valid && !reduce.matches;
    function selectRenderer() {
      if(!reduce.matches && !surface && window.NoteGL) surface=window.createPaperSurface?.(sheet,tile,reveal);
      sheet.classList.toggle('spatial',!!spatial());
    }
    selectRenderer();
    let config = {...options}, size, x, y, peel, lift=0, foldX=.072, foldY=.095, frame=0;
    let gesture=null, removed=false, dropping=false, lean=0;
    const scrollOffset = () => onPage ? scrollY : 0;
    const controller = new AbortController();
    const listen = (el,type,fn,opts={}) => el.addEventListener(type,fn,{...opts,signal:controller.signal});
    const viewport = () => [document.documentElement.clientWidth,innerHeight];
    const bounds = () => {
      const [w,h] = viewport();
      const pad = Math.ceil(size * Math.sin(Math.abs(config.angle)*Math.PI/180)/2)+5;
      return [pad, Math.max(pad,w-size-pad), Math.max(pad,(onPage ? document.documentElement.scrollHeight : h)-size-pad)];
    };
    function move(a,b) {
      const [pad,maxX,maxY] = bounds();
      x = clamp(a,pad,maxX);
      y = clamp(b,pad,maxY);
    }
    function draw() {
      sheet.style.translate = `${x}px ${y}px`;
      if(spatial()) {
        sheet.style.transform = `rotate(${config.angle}deg)`;
        return;
      }
      sheet.style.transform = `perspective(950px) rotate(${config.angle+lean}deg) rotateX(${-lift*8}deg) scale(${1+lift*.033})`;
      sheet.style.setProperty('--lift',lift);
      const left = foldY<0;
      sheet.style.setProperty('--shorten',Math.max(0, Math.abs(foldY)*.46-foldX*.6));
      peel.corner = peel.getCornerPoint(left ? 2 : 3);
      peel.setPeelPosition(size*(left ? foldX : 1-foldX), size*(1-Math.abs(foldY)));
    }
    function animate(toLift,toX,toY,duration) {
      cancelAnimationFrame(frame);
      const start = performance.now(), fromLift=lift, fromX=foldX, fromY=foldY;
      function step(now) {
        const t = reduce.matches ? 1 : clamp((now-start)/duration,0,1);
        const k = 1-(1-t)**3;
        lift = fromLift + (toLift-fromLift)*k;
        foldX = fromX + (toX-fromX)*k;
        foldY = fromY + (toY-fromY)*k;
        draw();
        if (t<1) frame = requestAnimationFrame(step);
      }
      step(start);
    }
    // The hidden sheet keeps its layout for measuring ink, but cannot take clicks or focus.
    function reveal(printed) {
      if(printed!==config || !sheet.classList.contains('pending')) return;
      sheet.classList.remove('pending');
      sheet.animate({opacity:[0,1]},{duration:reduce.matches?120:240,easing:'ease-out'});
      if(reduce.matches) return;
      if(spatial()) surface.land();
      else {
        // Keep the same top-edge hinge when WebGL is unavailable.
        const start=performance.now();
        function settle(now) {
          const t=clamp((now-start)/650,0,1);
          lift=(1-t)**2*Math.abs(Math.cos(t*7.5));
          foldY=.095+.32*lift;
          draw();
          if(t<1) frame=requestAnimationFrame(settle);
        }
        settle(start);
      }
    }
    const handwriting=$('.handwriting');
    let inkKey, activeFont;
    function fit() {
      if(sheet.classList.contains('pending') && activeFont.status==='loading') return;
      const text = $('.message'), sig = $('.signature');
      const box = $('.content');
      const scale=(config.font_scale ?? 100)/100;
      // Measure real wrapping in the chosen font. The illustration makes room
      // for long copy while the paper and the author's preferred size stay put.
      function fits(em) {
        const tight=clamp((11-em)/6.5,0,1);
        const room=config.cat?40+24*tight:config.signature?58+7*tight:72+8*tight;
        sheet.style.setProperty('--room',room+'%');
        sheet.style.setProperty('--measure',86+4*tight+'%');
        text.style.fontSize=em+'cqw';
        text.style.lineHeight=1.32-.07*tight;
        return text.offsetHeight<=box.clientHeight && text.scrollWidth<=box.clientWidth;
      }
      let em=11*scale;
      if(!fits(em)) {
        let low=0, high=em;
        for(let i=0;i<9;i++) {
          const mid=(low+high)/2;
          if(fits(mid)) low=mid;
          else high=mid;
        }
        em=low;
        fits(em);
      }
      const tight=clamp((11-em)/6.5,0,1);
      sheet.style.setProperty('--cat-left',13-6*tight+'%');
      sheet.style.setProperty('--cat-top',53+26*tight+'%');
      sheet.style.setProperty('--cat-width',46-26*tight+'%');
      sheet.style.setProperty('--sig-inset',11-6*tight+'%');
      sig.style.fontSize=Math.min(10*scale,em+1)+'cqw';
      for(let n=parseFloat(sig.style.fontSize); n>2.5; n-=.5) {
        if(sig.offsetWidth<=size*(config.cat ? .32+.22*tight:.65) && sig.offsetHeight<=size*.14) break;
        sig.style.fontSize=Math.max(2.5,n-.5)+'cqw';
      }
      const key=JSON.stringify([size,config.message,config.signature,config.cat,config.font_id,scale,activeFont.status]);
      if(key!==inkKey) {
        writeInk(sheet,handwriting,size);
        inkKey=key;
      }
      if(spatial()) {surface.print(config);return}
      $('.peel-back .ink')?.remove();
      const back=$('.peel-top .ink').cloneNode(true);
      back.querySelector('.handwriting').getContext('2d').drawImage(handwriting,0,0);
      $('.peel-back').prepend(back);
      reveal(config);
    }
    function layout(reset=false) {
      if(removed || dropping) return;
      const [w,h] = viewport();
      const oldSize = size;
      size = Math.round(Math.min(Math.min(365, w*.79, h*.56)*config.size/100, w*.76/(.84+Math.abs(config.angle)*.009), h*.68));
      sheet.style.width = sheet.style.height = size+'px';
      if (!spatial() && !peel) {
        peel = new LeviaPeel.Peel(paper, {
          bottomShadow:false, topShadowAlpha:.39, topShadowBlur:9, topShadowOffsetY:4,
          backShadowDistribute:false, backShadowSize:.036, backShadowAlpha:.21,
          backReflection:true, backReflectionDistribute:false, backReflectionSize:.035, backReflectionAlpha:.32
        });
      } else if (!spatial()) {
        peel.setupDimensions();
      }
      if(reset) move(w*config.x-size/2,(onPage ? config.y : h*config.y)-size/2);
      else move(x+(oldSize-size)/2,y+(oldSize-size)/2);
      fit();
      draw();
    }
    function update(next,reset=false) {
      if(dropping) return;
      if(gesture) end(true);
      config = {...config,...next};
      if(!fonts.has(config.font_id)) config.font_id='guanxu';
      const {face,name}=fonts.get(config.font_id);
      if(face!==activeFont) {
        activeFont=face;
        sheet.style.setProperty('--note-font',face.family);
        sheet.dataset.font=config.font_id;
        // A slower request for an earlier selection must never overwrite the active ink.
        if(face.status!=='loaded') face.load().catch(()=>{
          console.warn(name+'加载失败，使用系统字体替代');
        }).then(()=>{
          if(activeFont===face && host.isConnected && !removed && !dropping) fit();
        });
      }
      removed = sheet.hidden = false;
      sheet.style.setProperty('--color',config.color);
      $('.message').textContent = config.message;
      $('.signature span').textContent = config.signature;
      $('.signature').hidden = !config.signature;
      $('.doodle').toggleAttribute('hidden',!config.cat);
      sheet.setAttribute('aria-label',config.message+' '+config.signature);
      layout(reset);
      config.onState?.('stuck');
    }
    // The bin slides, but its final drop zone stays fixed even on a fast throw.
    const binBounds = () => ({
      left:bin.offsetLeft, top:bin.offsetTop, width:bin.offsetWidth, height:bin.offsetHeight
    });
    const overBin = (a,b) => {
      if(!bin || config.discardable===false) return false;
      const r = binBounds();
      return a>=r.left-20 && a<=r.left+r.width+20 && b>=r.top-20 && b<=r.top+r.height+20;
    };
    // The grip follows the rotated sheet. The release threshold is measured
    // vertically in screen space, so an angled note still pulls straight up.
    function begin(a,b,id,across) {
      cancelAnimationFrame(frame);
      gesture = {a,b,id,x,y,scroll:scrollOffset(),across,free:false};
      if(spatial()) surface.grip(across);
      sheet.classList.add('peeling');
      config.onState?.('peeling');
    }
    function detach(g) {
      g.free=true;
      sheet.classList.replace('peeling','held');
      if(spatial()) surface.release(true);
      else animate(1,.12,g.across<.5 ? -.22 : .22,210);
      if(config.discardable!==false) bin?.classList.add('active');
      config.onState?.('held');
    }
    function follow(a,b) {
      const g=gesture;
      if(!g.free) {
        const up=g.b-b, travel=size*.42;
        const progress=clamp(up/travel,0,1);
        if(spatial()) surface.peel(progress);
        else {
          const side=g.across<.5 ? -1 : 1;
          lift=0;
          foldX=.072*(1-progress)+Math.abs(g.across-.5)*.25*progress;
          foldY=progress ? (.095*(1-progress)+.83*progress)*side : .095;
          draw();
        }
        if(progress<1 || Math.abs(a-g.a)>up) return;
        g.b-=travel;
        g.a=a;
        detach(g);
      }
      const prevX=x,prevY=y;
      move(g.x+a-g.a,g.y+b-g.b+scrollOffset()-g.scroll);
      if(spatial()) surface.drag((x-prevX)/size,(y-prevY)/size);
      g.near=overBin(a,b);
      sheet.classList.toggle('near',g.near);
      bin?.classList.toggle('target',g.near);
      lean=reduce.matches ? 0 : clamp((a-g.a)/39,-5,5);
      draw();
    }
    function end(cancel=false,discarding=false) {
      if(!gesture) return;
      const g=gesture;
      gesture=null;
      if(cancel || !g.free) move(g.x,g.y);
      if(g.id!=null && sheet.hasPointerCapture(g.id)) sheet.releasePointerCapture(g.id);
      sheet.classList.remove('peeling','held');
      if(!discarding) sheet.classList.remove('near');
      if(g.free) bin?.classList.remove('target','active');
      lean=0;
      if(spatial()) {
        surface.release(false);
        draw();
      } else animate(0,.072,.095,260);
      config.onState?.('stuck');
      if(g.free && !cancel && !discarding) config.onMove?.(x+size/2,y+size/2);
    }
    async function discard() {
      if(!gesture?.free || removed || dropping || config.discardable===false) return;
      const from=sheet.style.transform;
      const previous=gesture;
      end(false,true);
      cancelAnimationFrame(frame);
      dropping=true;
      config.onState?.('discarding');
      sheet.style.pointerEvents='none';
      const r = bin && binBounds();
      const destX = r ? r.left+r.width/2-size/2 : x;
      const destY = scrollOffset()+(r ? r.top+r.height/2-size/2 : innerHeight);
      const fly = sheet.animate([
        {translate:sheet.style.translate,transform:from, opacity:1},
        {translate:`${(x+destX)/2}px ${(y+destY)/2-60}px`,transform:'rotate(36deg) scale(.6,.39)',opacity:1,offset:.5},
        {translate:`${destX}px ${destY}px`,transform:'rotate(113deg) scale(.08)',opacity:0}
      ],{duration:reduce.matches?0:390,easing:'cubic-bezier(.38,0,.52,1)'});
      await fly.finished;
      if(controller.signal.aborted)return;
      sheet.style.pointerEvents='';
      surface?.reset();
      removed = sheet.hidden = true;
      sheet.classList.remove('near');
      move(previous.x,previous.y);
      dropping=false;
      lift=lean=0;foldX=.072;foldY=.095;
      config.onState?.('discarded');
    }
    listen(grip,'pointerdown',e=>{
      if(e.button || !e.isPrimary || gesture || dropping) return;
      e.preventDefault();
      begin(e.clientX,e.clientY,e.pointerId,e.offsetX/size);
      sheet.setPointerCapture(e.pointerId);
    });
    listen(sheet,'pointermove',e=>{
      if(gesture?.id===e.pointerId) follow(e.clientX,e.clientY);
    });
    listen(sheet,'pointerup',e=>{
      if(gesture?.id!==e.pointerId) return;
      if(gesture.free && overBin(e.clientX,e.clientY)) discard();
      else {
        if(gesture.free) follow(e.clientX,e.clientY);
        end();
      }
    });
    listen(sheet,'lostpointercapture',e=>{if(gesture?.id===e.pointerId) end(true)});
    listen(sheet,'pointercancel',e=>{if(gesture?.id===e.pointerId) end(true)});
    listen(window,'blur',()=>end(true));
    listen(window,'keydown',e=>{if(e.key==='Escape') end(true)});
    listen(sheet,'blur',()=>{if(gesture?.id===null) end(true)});
    listen(sheet,'keydown',e=>{
      if(dropping || gesture?.id!=null) return;
      const delta = e.shiftKey ? 30 : 6;
      const dirs = {ArrowLeft:[-delta,0],ArrowRight:[delta,0],ArrowUp:[0,-delta],ArrowDown:[0,delta]};
      if(!gesture) {
        if(e.key!=='ArrowUp') return;
        begin(x+size/2,y+size-scrollOffset(),null,.5);
        follow(gesture.a,gesture.b-size*.43);
      } else if(Object.hasOwn(dirs,e.key)) {
        const [dx,dy]=dirs[e.key];
        move(x+dx,y+dy); draw();
      } else if(e.key==='Delete'||e.key==='Backspace') discard();
      else if(e.key==='Enter'||e.key===' ') end();
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
    listen(reduce,'change',()=>{
      end(true);
      surface?.reset();
      cancelAnimationFrame(frame);
      lift=lean=0;foldX=.072;foldY=.095;
      selectRenderer();
      layout();
    });
    listen(sheet,'paperfallback',()=>layout());
    listen(window,'resize',()=>{end(true);layout()});
    update({},true);
    return {host,update,
      place(cx,cy){
        if(gesture || removed || dropping) return;
        move(cx-size/2,cy-size/2);
        draw();
      },
      restore:()=>update({}),reset:()=>update({},true),
      destroy(){end(true);controller.abort();cancelAnimationFrame(frame);surface?.destroy();host.remove()}};
  };
})();
