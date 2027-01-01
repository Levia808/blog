(() => {
  'use strict';
  if(matchMedia('(hover: none) and (pointer: coarse)').matches) return;
  const script=document.currentScript;
  const {mode,page}=script.dataset;
  let pagePath=page, loadVersion=0, writes=0;
  const local=mode==='local' && ['127.0.0.1','localhost','[::1]'].includes(location.hostname);
  if(!local && mode!=='supabase') return;
  const {toast}=BlogMenu;
  const demoKey='levia-sticky-demo', localKey=()=>'levia-notes-v1:'+pagePath;
  let demo=false, visitor=false, admin=false, signedIn=false, authVersion=0;
  // This loopback preview shares posts across browser profiles, never with production.
  const shared=local && location.port==='1450';
  async function previewRequest(body) {
    const res=await fetch('http://127.0.0.1:1451/notes?page='+encodeURIComponent(pagePath),
      body ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)} : {});
    if(!res.ok) throw Error(res.status===409?'便签已在别处修改，请刷新后重试':'本地预览库暂不可用');
    return res.json();
  }
  if(local) {
    const option=new URLSearchParams(location.search).get('notes');
    visitor=option==='visitor';
    try {
      if(option==='preview') sessionStorage.setItem(demoKey,'1');
      if(option==='visitor') sessionStorage.removeItem(demoKey);
      demo=sessionStorage.getItem(demoKey)==='1';
    } catch {demo=option==='preview'}
  }
  let ready=local;
  const writable=()=>ready && !!pagePath && !visitor && (demo || admin);
  const table=()=>window.blogSupabase.from('blog_sticky_notes');
  const readLocal=()=>JSON.parse(localStorage.getItem(localKey())||'[]');
  async function read() {
    if(shared){
      const privateRows=demo ? readLocal().map(row=>({...row,privateTrial:true})) : [];
      const rows=await previewRequest();
      // Earlier trials stay private unless the author publishes a separate copy.
      return rows.concat(privateRows);
    }
    if(local) return readLocal();
    if(!window.blogSupabase) throw Error('便利贴服务暂不可用');
    const {data,error}=await table().select('*').eq('page_path',pagePath).order('updated_at');
    if(error) throw Error('便利贴读取失败');
    return data;
  }
  async function write(values,previous) {
    writes++;
    try{return await persist(values,previous)}
    finally{writes--}
  }
  async function persist(values,previous) {
    if(!writable() || (!demo && !(await window.Admin?.isAdmin()))) throw Error('需要有效的博主权限');
    const stale='便签已在别处修改，请刷新后重试';
    if(shared && !previous?.privateTrial){
      return previewRequest({values,id:previous?.id,updated_at:previous?.updated_at});
    }
    if(local) {
      const rows=readLocal();
      const index=previous?rows.findIndex(r=>r.id===previous.id && r.updated_at===previous.updated_at):rows.length;
      if(index<0) throw Error(stale);
      if(values) rows[index]={...values,page_path:pagePath,id:previous?.id || crypto.randomUUID(),updated_at:new Date().toISOString()};
      else rows.splice(index,1);
      localStorage.setItem(localKey(),JSON.stringify(rows));
      return values && {...rows[index],privateTrial:shared};
    }
    let query;
    if(!previous) query=table().insert({...values,page_path:pagePath});
    else query=(values?table().update(values):table().delete()).eq('id',previous.id)
      .eq('page_path',pagePath).eq('updated_at',previous.updated_at);
    const {data,error}=await query.select().maybeSingle();
    if(error) throw Error('操作失败，请检查权限和网络');
    if(!data) throw Error(stale);
    return data;
  }

  // Load the 3D renderer and handwriting fonts only on pages that need them.
  const base=new URL('../sticky-note/',script.src);
  const version=new URL(script.src).search;
  let loading;
  function loadRenderer(){
    if(!loading) loading=Promise.all(['vendor/peel.js','vendor/twgl.js','vendor/handwritesim.js','paper3d.js','note.js','bin.js'].map(name=>new Promise((resolve,reject)=>{
      const tag=document.createElement('script');
      tag.async=false;
      tag.src=new URL(name+version,base);
      tag.onload=resolve;
      tag.onerror=()=>{tag.remove();reject(Error('便利贴组件加载失败，请刷新重试'))};
      document.head.append(tag);
    })));
    return loading;
  }

  // The URL identifies the page. A nearby article block or stable ID improves
  // placement after responsive reflow. Never persist the target's text or HTML.
  const blocks='.article-body > *, .fj-standalone main > *';
  const width=()=>document.documentElement.clientWidth;
  const bound=n=>Math.max(0,Math.min(1,n));
  const feed=document.querySelector('.moments-page #momentsList');
  const cards=new Map(), waiting=new Set();
  const onMoment=pos=>pos.anchor_key?.startsWith('moment:');
  function captureMoment(cx,y) {
    // The side margins belong to the same row. Split a gap at its midpoint.
    const list=feed.getBoundingClientRect();
    if(y<list.top || y>list.bottom){
      const edge=y<list.top ? feed.firstElementChild : feed.lastElementChild;
      const rect=edge?.getBoundingClientRect();
      if(!rect || y<rect.top || y>rect.bottom)return;
    }
    let nearest, distance=Infinity;
    for(const card of cards.values()){
      const rect=card.getBoundingClientRect();
      if(!rect.width || !rect.height)continue;
      const gap=Math.max(rect.top-y,y-rect.bottom,0);
      if(gap<distance){
        nearest={card,rect};
        distance=gap;
      }
      if(!gap)break;
    }
    if(!nearest)return;
    const {card,rect}=nearest;
    const anchor_x=bound((cx-rect.left)/rect.width), anchor_y=bound((y-rect.top)/rect.height);
    // Only the overhang needs pixels. Keep both stored fractions within [0,1].
    const dx=Math.round(cx-rect.left-anchor_x*rect.width), dy=Math.round(y-rect.top-anchor_y*rect.height);
    const anchor_key='moment:'+card.dataset.momentId+(dx||dy ? ':'+dx+':'+dy : '');
    if(anchor_key.length<=256)return {anchor_key,anchor_x,anchor_y};
  }
  function capture(cx,cy) {
    const pos={x_ratio:bound(cx/width()),y_px:Math.max(0,Math.round(cy)),anchor_key:null,anchor_x:null,anchor_y:null};
    if(feed){
      const moment=captureMoment(cx,cy-scrollY);
      // Never store the whole feed or main element as a proportional anchor.
      return moment ? {...pos,...moment} : pos;
    }
    const target=document.elementsFromPoint(cx,cy-scrollY).find(el=>!el.matches('levia-note,blog-context,blog-note-tools'));
    const block=target?.closest(blocks);
    const anchor=block || target?.closest('main [id],main,footer[id]');
    if(!anchor || !anchor.id && !block) return pos;
    const rect=anchor.getBoundingClientRect();
    if(!rect.width || !rect.height) return pos;
    const id=anchor.id ? 'id:'+anchor.id : 'block:'+Array.from(document.querySelectorAll(blocks)).indexOf(anchor);
    if(id.length>256) return pos;
    return {...pos,anchor_key:id,anchor_x:bound((cx-rect.x)/rect.width),anchor_y:bound((cy-scrollY-rect.y)/rect.height)};
  }
  function locate(pos) {
    const id=pos.anchor_key;
    if(onMoment(pos)){
      const [,key,dx=0,dy=0]=id.split(':');
      const card=cards.get(key);
      if(!card?.classList.contains('moment-card-in'))return null;
      const rect=card.getBoundingClientRect();
      if(!rect.width || !rect.height || !Number.isFinite(+dx) || !Number.isFinite(+dy))return null;
      return [rect.left+rect.width*pos.anchor_x+(+dx),scrollY+rect.top+rect.height*pos.anchor_y+(+dy)];
    }
    const el=id?.startsWith('id:') ? document.getElementById(id.slice(3)) :
      id?.startsWith('block:') ? document.querySelectorAll(blocks)[+id.slice(6)] : null;
    const rect=el?.getBoundingClientRect();
    if(rect?.width && rect.height) return [rect.x+rect.width*pos.anchor_x,scrollY+rect.y+rect.height*pos.anchor_y];
    return [pos.x_ratio*width(),pos.y_px];
  }
  const host=document.createElement('blog-note-tools');
  const root=host.attachShadow({mode:'open'});
  const colors=['#ffeb80','#ffb9c9','#b6e6c4','#b3dcff','#d4c1f6','#fff7e4'];
  root.innerHTML=`
  <style>
    :host{all:initial!important;--ink:#191919;--bg:#fafafa;--line:#0002;--soft:#0001;--muted:#555}
    :host([dark]){--ink:#f6f6f6;--bg:#1e1e1e;--line:#fff3;--soft:#fff1;--muted:#bbb}
    *{box-sizing:border-box}
    [hidden]{display:none!important}
    [popover]{inset:auto;margin:0;color:var(--ink);background:var(--bg);border:1px solid var(--line);
      box-shadow:0 12px 42px #10101028;position:fixed;z-index:2147483647;
      font:14px/1.5 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;border-radius:17px}
    [popover]::backdrop{pointer-events:none;background:none}
    form{width:min(310px,100vw - 24px);max-height:calc(100dvh - 24px);overflow:auto;
      overscroll-behavior:contain;padding:17px;accent-color:var(--ink)}
    header,footer,label,.colors{display:flex;align-items:center;gap:10px}
    header,footer{justify-content:space-between}
    strong{font-size:17px}small{color:var(--muted);font-size:12px}
    label{margin:10px 0}
    input,textarea,button{font:inherit;color:inherit}
    textarea,input[type=text]{border:1px solid var(--line);border-radius:9px;background:var(--soft);padding:8px 10px;min-width:0;resize:none;font-size:16px}
    textarea{margin-top:13px;display:block;width:100%}
    .note-count{display:block;text-align:right;font-variant-numeric:tabular-nums;margin:3px 0 -4px}
    .note-count.over{color:#aa2620;font-weight:600}
    :host([dark]) .note-count.over{color:#ffaaa3}
    input{min-width:0;min-height:24px;margin:0;flex:1}
    input[type=checkbox]{flex:0 0 auto;width:17px}
    button{cursor:pointer;min-height:38px;background:none;border:0;border-radius:10px;padding:0 13px}
    button:hover{background:var(--soft)}
    button:disabled{cursor:wait;opacity:.55}
    output{width:42px;text-align:right;font-variant-numeric:tabular-nums}
    .save{background:var(--ink);color:var(--bg)}.save:hover{background:var(--ink);opacity:.86}
    .colors{gap:clamp(6px,2.5vw,10px);margin:8px 0}
    .colors button{min-height:30px;width:30px;border-radius:50%;background:var(--tone);border:1px solid #0001}
    .colors [aria-pressed=true]{outline:2px solid var(--ink);outline-offset:2px}
    :focus-visible{outline:2px solid #4284da;outline-offset:3px}
    footer{border-top:1px solid var(--line);padding-top:12px}
    #bin,#undo{position:fixed;z-index:179;right:var(--edge);--edge:max(22px,env(safe-area-inset-right));
      bottom:calc(var(--gap,20px) + env(safe-area-inset-bottom))}
    #bin{width:clamp(68px,6.5vw,96px);pointer-events:none;visibility:hidden;
      translate:calc(100% + var(--edge) + 16px) 0;
      transition:translate .2s cubic-bezier(.4,0,.8,.3),visibility .2s}
    #bin.active{visibility:visible;translate:0 0;
      transition:translate .29s cubic-bezier(.18,.82,.22,1),visibility 0s}
    #bin svg{display:block;width:100%;filter:drop-shadow(1px 5px 4px #18140e40);transition:transform .18s ease-out}
    #bin.target svg{transform:scale(1.16) translateY(-4px) rotate(5deg)}
    #bin span,#undo{white-space:nowrap;color:var(--ink);font:14px/1.5 system-ui,sans-serif;
      background:var(--bg);border:1px solid var(--line);padding:7px 11px;border-radius:12px;box-shadow:0 4px 16px #1112}
    #bin span{position:absolute;right:0;bottom:calc(100% + 12px)}
    #bin:not(.target) span,#bin:not(.full) #scrap,#bin.active + #undo{display:none}
    #undo{min-height:44px}
    @media(max-width:650px){#bin,#undo{--edge:max(12px,env(safe-area-inset-right))}#bin{width:64px}}
    @media(prefers-reduced-motion:reduce){#bin,#bin.active,#bin svg{transition:none}}
    @media(max-width:650px){form{max-height:54dvh;padding:10px 12px}label{margin:4px 0}textarea{margin-top:6px;height:64px}
      button{min-height:44px}footer{position:sticky;bottom:-10px;background:var(--bg);padding:4px 0 0}}
  </style>
  <div id="bin" role="img" aria-label="纸篓"><span>松手丢弃</span></div>
  <button id="undo" hidden>撤销丢弃</button>
  <form popover="manual" hidden aria-label="便利贴编辑器">
    <header><strong>写便利贴</strong><small>${local?'仅保存在本机':'发布后公开可见'}</small></header>
    <textarea name="message" rows="3" aria-describedby="message-count" placeholder="写点什么…" aria-label="便签内容" required></textarea>
    <small id="message-count" class="note-count"></small>
    <label>署名<input name="signature" type="text" maxlength="14" placeholder="可留空"></label>
    <div class="note-fonts"></div>
    <div class="colors" role="group" aria-label="纸张颜色"></div>
    <label>字号<input type="range" name="font_scale" min="60" max="150" step="5" aria-label="字号"><output></output></label>
    <label>纸张<input type="range" name="size" min="48" max="100"><output></output></label>
    <label>角度<input type="range" name="angle" min="-18" max="18"><output></output></label>
    <label><input type="checkbox" name="cat">小猫涂鸦</label>
    <footer><button type="button" id="cancel">取消</button><button class="save">${local?'保存到本机':'发布便签'}</button></footer>
  </form>`;
  document.documentElement.append(host);
  const form=root.querySelector('form'), f=form.elements, bin=root.querySelector('#bin');
  const save=form.querySelector('.save'), notes=new Map();
  let draft=null, busy=false, pending=false, renderFrame;
  function show(el){
    host.toggleAttribute('dark',document.documentElement.dataset.theme==='dark');
    el.hidden=false;
    if(el.showPopover && !el.matches(':popover-open')) el.showPopover();
  }
  function hide(el){
    if(el.hidePopover && el.matches(':popover-open'))el.hidePopover();
    el.hidden=true;
  }
  const undone=[];
  const undo=root.querySelector('#undo');
  function positionBin(){
    let gap=20;
    const limit=width()-bin.offsetWidth-24;
    for(const control of document.querySelectorAll('.scene-switch,.mobile-menu-fab,.moments-fab,.fp-wheel-anchor')){
      const r=control.getBoundingClientRect();
      if(r.width && r.right>limit && r.bottom>innerHeight-170)gap=Math.max(gap,innerHeight-r.top+12);
    }
    host.style.setProperty('--gap',gap+'px');
  }
  function refreshBin(){
    if(!bin.querySelector('svg'))bin.insertAdjacentHTML('afterbegin',window.stickyBinIcon);
    undo.hidden=!undone.length;
    bin.classList.toggle('full',!!undone.length);
    if(undone.length)bin.style.setProperty('--scrap',undone.at(-1).row.color);
    host.toggleAttribute('dark',document.documentElement.dataset.theme==='dark');
    positionBin();
  }
  function discarded(item){
    item.dropping=false;
    item.gone=true;
    undone.push(item);
    refreshBin();
    toast('已丢弃，刷新后恢复');
  }
  undo.onclick=()=>{
    const item=undone.pop();
    if(!item)return;
    item.gone=false;
    item.view.restore();
    place(item);
    item.view.host.shadowRoot.querySelector('.sheet').focus({preventScroll:true});
    refreshBin();
  };
  function mount(row,position){
    const point=locate(position||row);
    if(!point)return null;
    row={font_id:'guanxu',font_scale:100,...row};
    const item={row,position:position||row,moved:!!position,gone:false};
    const [cx,cy]=point;
    // Keep paper below the blog's floating menu (179), headers (180/240) and journal nav (8).
    const zIndex=document.body.classList.contains('fj-standalone') ? 7 : 178;
    const view=item.view=createStickyNote({...row,x:cx/width(),y:cy,position:'page',bin,zIndex,
      onState(state){
        if(feed && state==='stuck' && item.dragging)requestAnimationFrame(reflow);
        item.dragging=state==='held'||state==='peeling';
        if(state==='held' && draft?.item!==item) refreshBin();
        if(state==='discarding')item.dropping=true;
        if(state==='discarded')discarded(item);
      },
      onMove(x,y){
        item.position=capture(x,y);
        item.moved=true;
        if(draft?.item===item) positionEditor();
        else if(writable()) toast('已临时移动，右键便签可保存位置');
      }
    });
    // Touch authors can tap the upper paper. The bottom grip stays reserved for peeling.
    const sheet=view.host.shadowRoot.querySelector('.sheet');
    let tap=false;
    sheet.addEventListener('pointerdown',e=>{tap=e.pointerType==='touch' && !e.target.matches('.grip')});
    sheet.addEventListener('click',e=>{
      if(tap && e.pointerType==='touch' && writable() && !draft && !pending) {
        edit(item);
      }
    });
    notes.set(view.host,item);
    refreshBin();
    return item;
  }
  function remove(item){
    notes.delete(item.view.host);
    item.view.destroy();
    refreshBin();
  }
  function positionEditor(){
    if(!draft)return;
    const point=locate(draft.item.position);
    if(!point)return;
    const [cx,cy]=point;
    const right=cx<width()/2;
    const w=form.offsetWidth,h=form.offsetHeight;
    const top=width()<650 ? (cy-scrollY<innerHeight/2?innerHeight-h-12:12) :
      Math.max(12,Math.min(innerHeight-h-12,cy-scrollY-h/2));
    const gap=Math.min(365,width()*.79,innerHeight*.56)*(+f.size.value/200)+42;
    const side=right?Math.min(width()-w-14,cx+gap):Math.max(14,cx-w-gap);
    form.dataset.side=right?'right':'left';
    form.style.left=(width()<650?(width()-w)/2:side)+'px';
    form.style.top=top+'px';
  }
  function place(item){
    if(item.gone || item.dropping || item.dragging)return;
    const point=locate(item.position);
    if(feed)item.view.host.inert=!point;
    if(point)item.view.place(...point);
  }
  function reflow(){
    for(const row of waiting){
      if(mount(row))waiting.delete(row);
    }
    if(bin.classList.contains('active') || undone.length)positionBin();
    for(const item of notes.values()){
      if(!item.moved || onMoment(item.position))place(item);
    }
    positionEditor();
  }
  const resize=new ResizeObserver(reflow);
  resize.observe(document.body);
  if(feed){
    // A list diff can replace or reorder cards without changing the page height.
    function syncCards(){
      for(const card of cards.values())resize.unobserve(card);
      cards.clear();
      for(const card of feed.querySelectorAll(':scope > .moment-card[data-moment-id]')){
        cards.set(card.dataset.momentId,card);
        resize.observe(card);
      }
      reflow();
    }
    new MutationObserver(changes=>{
      if(changes.some(c=>c.target===feed || c.attributeName==='data-moment-id'))syncCards();
      else if(changes.some(c=>c.target.parentNode===feed))reflow();
    }).observe(feed,{childList:true,subtree:true,attributes:true,attributeFilter:['class','hidden','data-moment-id']});
    resize.observe(feed);
    syncCards();
    // CSS reveal and hover transforms don't trigger ResizeObserver.
    const moving=new Set();
    function follow(){
      for(const item of notes.values()){
        if(!onMoment(item.position))continue;
        const card=cards.get(item.position.anchor_key.split(':')[1]);
        if(moving.has(card) || moving.has(feed.parentElement))place(item);
      }
      if(draft)positionEditor();
      for(const el of moving){
        if(!el.isConnected || !el.getAnimations().some(a=>a.transitionProperty==='transform' && a.playState==='running'))moving.delete(el);
      }
      if(moving.size)requestAnimationFrame(follow);
    }
    feed.parentElement.addEventListener('transitionrun',event=>{
      if(event.propertyName!=='transform' || event.pseudoElement)return;
      if(event.target!==feed.parentElement && event.target.parentNode!==feed)return;
      if(!moving.size)requestAnimationFrame(follow);
      moving.add(event.target);
    });
  }
  window.addEventListener('resize',()=>requestAnimationFrame(reflow));
  function fields(){
    return {message:f.message.value.trim(),signature:f.signature.value.trim(),font_id:f.font_id.value,font_scale:+f.font_scale.value,color:draft.color,
      size:+f.size.value,angle:+f.angle.value,cat:f.cat.checked};
  }
  function preview(){
    if(!draft)return;
    if(!form.hidden)positionEditor();
    for(const prop of ['font_scale','size','angle']) f[prop].nextElementSibling.value=f[prop].value+(prop==='angle'?'°':'%');
    for(const b of form.querySelectorAll('.colors button'))b.setAttribute('aria-pressed',b.value===draft.color);
    const data=fields();
    cancelAnimationFrame(renderFrame);
    if(!checkStickyMessage(f.message))return;
    renderFrame=requestAnimationFrame(()=>{
      if(draft)draft.item.view.update({...data,message:data.message||'写点什么…',discardable:false});
    });
  }
  colors.forEach((tone,i)=>{
    const btn=document.createElement('button');
    btn.type='button';
    btn.value=tone;
    btn.setAttribute('aria-label',['柠檬黄','樱花粉','薄荷绿','晴空蓝','香芋紫','米白色'][i]);
    btn.style.setProperty('--tone',tone);
    btn.onclick=()=>{draft.color=tone;preview()};
    form.querySelector('.colors').append(btn);
  });
  async function edit(item,pos){
    if(draft || pending) return;
    pending=true;
    try{
      await loadRenderer();
      if(!writable())return;
      const row=item?.row || {...pos,message:'',signature:'Levia',color:colors[0],cat:true,font_scale:100,size:72,angle:-5};
      item ||= mount(row);
      if(!item)return toast('这条动态已不在当前列表中');
      draft={item,color:row.color,previous:item.position,moved:item.moved};
      for(const field of ['message','signature','font_scale','size','angle'])f[field].value=row[field];
      setStickyFontPicker(form,row.font_id);
      f.cat.checked=row.cat;
      const sharedEdit=shared&&!row.privateTrial;
      form.querySelector('small').textContent=sharedEdit?'仅本地预览访客可见':local?'仅此浏览器可见':'发布后公开可见';
      save.textContent=sharedEdit?'发布到预览':local?'保存到本机':'发布便签';
      form.querySelector('strong').textContent=row.id?'编辑便利贴':'写便利贴';
      preview();
      show(form);
      positionEditor();
      f.message.focus({preventScroll:true});
    } finally {pending=false}
  }
  function finish(row){
    if(!draft)return;
    cancelAnimationFrame(renderFrame);
    const {item,previous,moved}=draft;
    draft=null;
    hide(form);
    if(!row && !item.row.id) return remove(item);
    item.row=row || item.row;
    item.position=row || previous;
    item.moved=row?false:moved;
    item.view.update({...item.row,discardable:true});
    place(item);
  }
  form.oninput=preview;
  form.querySelector('#cancel').onclick=()=>{if(!busy)finish()};
  form.onsubmit=async event=>{
    event.preventDefault();
    if(busy||!draft)return;
    const {item}=draft;
    if(!locate(item.position))return toast('动态暂不可见，请等它重新载入后再保存');
    busy=save.disabled=true;
    try{
      const row=await write({...positionFields(item.position),...fields()},item.row.id?item.row:null);
      if(draft?.item===item)finish(row);
      toast(shared&&!row.privateTrial?'已发布到本地预览':local?'已保存到本机':'便利贴已发布');
    }catch(e){toast(e.message)}
    finally{busy=save.disabled=false}
  };
  window.addEventListener('keydown',e=>{
    if(!e.defaultPrevented && e.key==='Escape' && draft && !busy && !draft.item.view.host.shadowRoot.querySelector('.held,.peeling')){
      e.preventDefault();finish();
    }
  });
  function positionFields({x_ratio,y_px,anchor_key,anchor_x,anchor_y}){
    return {x_ratio,y_px,anchor_key,anchor_x,anchor_y};
  }
  async function destroy(item){
    if(!(await window.BlogDialog.confirm({title:'删除便利贴？',confirmText:'删除',danger:true,message:local?'删除这张本机便利贴？':'删除这张已发布的便利贴？所有访客都将看不到它。'})))return;
    await write(null,item.row);
    remove(item);
  }
  window.BlogNotes={leaveScene,enterScene,menu({event,x,y,add,divider}){
    if(!pagePath || draft || pending)return;
    const item=notes.get(event.target);
    if(item||writable()||(!signedIn && window.BlogAuth))divider();
    if(writable()){
      if(item){
        add('编辑便利贴','edit',()=>edit(item));
        if(item.row.privateTrial) add('发布副本到预览','note',async()=>{
          const {message,signature,font_id,font_scale,cat,size,color,angle}=item.row;
          const row=await write({message,signature,font_id,font_scale,cat,size,color,angle,...positionFields(item.position)},null);
          remove(item);
          mount(row);
          toast('已发布副本，原稿仍在此浏览器');
        });
        if(item.moved) add('保存当前位置','note',async()=>{
          const {id,page_path,updated_at,privateTrial,...original}=item.row;
          const row=await write({...original,...positionFields(item.position)},item.row);
          item.row=item.position=row;
          item.moved=false;
          toast('已保存位置');
        });
        add('删除便利贴','trash',()=>destroy(item));
      } else {
        const pos=capture(x,y+scrollY);
        add('贴便利贴','note',()=>edit(null,pos));
      }
      if(demo)add('退出本地试贴','login',()=>{
        const url=new URL(location.href);
        url.searchParams.set('notes','visitor');location.replace(url);
      });
    } else {
      if(item) add('本次隐藏便利贴','trash',()=>{item.view.host.shadowRoot.querySelector('.sheet').hidden=true;discarded(item)});
      if(!signedIn && window.BlogAuth)add('登录','login',()=>BlogAuth.open ? BlogAuth.open('login') : location.assign(new URL('login/',new URL(script.dataset.home,document.baseURI))));
    }
  }};
  function syncAuth(){
    const version=++authVersion;
    admin=false;
    // Avoid requesting the user inside the Supabase auth event's lock.
    setTimeout(async()=>{
      const session=await window.Auth?.session().catch(()=>null);
      const allowed=session && await window.Admin?.isAdmin().catch(()=>false);
      if(version!==authVersion)return;
      signedIn=!!session;
      admin=!!allowed;
      if(!writable() && draft)finish();
    },0);
  }
  // Keep only temporary placement and undo history, never inactive WebGL surfaces.
  const visits=new Map();
  function leaveScene(){
    if(draft || pending || writes){
      toast(draft && !writes?'请先保存或取消便签编辑':'便签正在处理，请稍后切换场景');
      return false;
    }
    BlogMenu.close();
    loadVersion++;
    waiting.clear();
    if(notes.size){
      const positions=new Map(), discarded=undone.map(item=>item.row.id);
      for(const item of notes.values()){
        if(item.dropping)discarded.push(item.row.id);
        if(item.moved)positions.set(item.row.id,item.position);
        item.view.destroy();
      }
      visits.set(pagePath,{positions,discarded});
      notes.clear();
      undone.length=0;
      refreshBin();
    }
    pagePath=null;
  }
  async function enterScene(scene){
    // Keep pre-existing /about/ notes on the original apple scene.
    pagePath=scene && scene.id!=='apple-scene' ? page+'#'+scene.id : page;
    ready=local;
    const token=++loadVersion;
    try{
      const rows=await read();
      if(token!==loadVersion)return;
      ready=true;
      if(!rows.length)return;
      await loadRenderer();
      if(token!==loadVersion)return;
      const visit=visits.get(pagePath);
      const items=new Map();
      for(const row of rows){
        const item=mount(row,visit?.positions.get(row.id));
        if(!item)waiting.add(row);
        else if(visit)items.set(row.id,item);
      }
      for(const id of visit?.discarded || []){
        const item=items.get(id);
        if(!item)continue;
        item.gone=true;
        item.view.host.shadowRoot.querySelector('.sheet').hidden=true;
        undone.push(item);
      }
      if(undone.length)refreshBin();
    } catch(e){
      if(token!==loadVersion)return;
      console.warn('[便利贴]',e.message);
      if(demo)toast('本地预览库未连接');
    }
  }
  function init(){
    window.Auth?.onAuthChange(syncAuth);
    syncAuth();
    if(!loadVersion && !document.querySelector('.scene-controls[aria-busy]'))
      enterScene(document.querySelector('.about-scene:not([hidden])'));
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
})();
