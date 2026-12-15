const sides=['front','back'];
const name={front:'正面',back:'背面'};
const posterData=window.PerceptionFilmsData;
const pairOf=film=>posterData.posters(film);
const snapshot=film=>JSON.stringify([film.id,film.title,film.tmdbId,film.originalTitle,film.year,film.director,film.kind,pairOf(film)]);
const inputFilm=film=>({id:film.id,tmdbId:film.tmdbId,title:film.title,originalTitle:film.originalTitle,year:film.year,director:film.director,kind:film.kind,tmdbType:film.tmdbType,visual:{posters:pairOf(film)}});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function api(action,data) {
  const local=location.origin==='http://127.0.0.1:1313'&&sessionStorage.getItem('journal-local');
  const token=local||(await window.Auth?.session())?.access_token;
  if(!token)throw Error('请重新登录管理员账号');
  const response=await fetch((local?'http://127.0.0.1:4197':'')+'/api/journal/poster'+action,{
    method:'POST',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(70000),
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({id:'posters',...data})});
  const result=await response.json().catch(()=>null);
  if(!response.ok||!result)throw Error(result?.error||'影视私有服务尚未连接，可继续编辑影片资料。');
  return result;
}
function button(parent,label,fn) {
  const b=document.createElement('button');
  b.type='button';b.className='btn';b.textContent=label;
  b.onclick=fn;parent.append(b);return b;
}
function base64(file){
  return new Promise((resolve,reject)=>{
    const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.onerror=reject;r.readAsDataURL(file);
  });
}
export function posterEditor(root,{all,active,staged,changed,render,busy}) {
  const $=s=>root.querySelector(s);
  const offline=!!root.closest('[data-journal-offline]');
  if(offline){
    for(const el of root.querySelectorAll('.film-admin-actions,.film-admin-fields'))el.hidden=true;
  }
  const output=$('[data-progress]'), candidates=$('[data-candidates]');
  const drafts=new WeakMap(), pending=new Map();
  const storage=()=>window.GitHubMedia?.from('media');
  const state=f=>{
    if(!drafts.has(f))drafts.set(f,{original:pairOf(f),originalVersion:snapshot(f),files:new Map(),serial:0,status:''});
    return drafts.get(f);
  };
  const describe=(f,txt)=>{
    state(f).status=txt;
    if(active()===f)output.textContent=txt;
  };
  const source=(f,m)=>state(f).files.get(m.assetId)?.url||m.url;
  const run=fn=>async()=>{
    const f=active();
    try{await fn(f)}catch(e){describe(f,e.message)}
  };
  function update(f,pair){
    const d=state(f); d.serial++;
    if(pair.front.url!==f.cover){delete f.collectionPoster;f.posterDerivatives=false}
    f.visual.posters=pair;f.cover=pair.front.url;
    changed();render();
  }
  function guard(f,serial,version){
    if(busy()||!all().includes(f)||state(f).serial!==serial||snapshot(f)!==version||staged.get(f)?.cover)
      throw Error('影片或海报已更改，放弃旧结果。');
  }
  async function receive(f,result,manual,serial,version){
    const pair=pairOf(f),d=state(f);
    for(const [side,{image,contentHash,...ref}] of Object.entries(result)){
      const bytes=Uint8Array.from(atob(image),x=>x.charCodeAt(0));
      const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
      if(sha!==contentHash)throw Error('海报校验失败');
      guard(f,serial,version);
      const path='perception-films/'+f.id+'/'+ref.assetId+'.webp';
      const file=new File([bytes],ref.assetId+'.webp',{type:'image/webp'});
      const old=d.files.get(ref.assetId);
      if(old)URL.revokeObjectURL(old.url);
      d.files.set(ref.assetId,{path,file,url:URL.createObjectURL(file)});
      pair[side]={...pair[side],...ref,mode:manual?'manual':'auto',locked:manual,url:storage().getPublicUrl(path).data.publicUrl};
    }
    guard(f,serial,version);
    const error=posterData.posterError(pair,window.BLOG_PAGES_MEDIA_ORIGIN);
    if(error)throw Error(error);
    update(f,pair);
    describe(f,pair.back.url?'已放入草稿，保存前请核对两面。':'已选正面，背面待补全。');
  }
  async function choose(f,job,selection,manual,serial,version){
    guard(f,serial,version);
    describe(f,'正在校验并保存所选海报…');
    const d=state(f);
    if(manual&&d.candidates?.expected!==version)throw Error('草稿已更改，请先重新查找此面。');
    const base=manual?d.candidates.base:inputFilm(f);
    const result=await api('Select',{film:base,job,selection});
    await receive(f,result,manual,serial,version);
    if(!manual && d.candidates)d.candidates.expected=snapshot(f);
  }
  async function search(list,side){
    const entries=list.filter(f=>!staged.get(f)?.cover&&sides.some(k=>(!side||k===side)&&!pairOf(f)[k].locked&&(side||!pairOf(f)[k].url)));
    if(!entries.length)throw Error('没有可补全的空面。重新检索请先解锁，并保存已有上传。');
    const parallel=Number($('[data-parallel]').value);
    const batchId=cancelEpoch;
    for(let i=0;i<entries.length&&batchId===cancelEpoch;i+=25){
      const group=entries.slice(i,i+25);
      const tasks=group.map(f=>{
        const d=state(f);
        d.candidates=null;describe(f,'正在连接海报服务…');
        return {f,serial:++d.serial,version:snapshot(f)};
      });
      const jobs=await api('Start',{films:group.map(inputFilm),parallel,side});
      jobs.forEach((id,k)=>pending.set(id,tasks[k]));
      $('[data-cancel]').disabled=false;
      try{
        while(jobs.some(id=>pending.has(id))){
          await sleep(800);
          const statuses=await api('Status',{jobs:jobs.filter(id=>pending.has(id))});
          for(const job of statuses){
            const task=pending.get(job.id);
            if(!task)continue;
            const {f,serial,version}=task;
            const done=!['运行','等待'].includes(job.status);
            if(done)pending.delete(job.id);
            if(serial!==state(f).serial)continue;
            describe(f,job.status+' · '+job.progress);
            if(!done||!job.candidates?.length)continue;
            try{
              guard(f,serial,version);
              state(f).candidates={...job,side,base:inputFilm(f),expected:version};
              if(!side&&Object.keys(job.selection).length)await choose(f,job.id,job.selection,false,serial,version);
              if(f===active())show(f);
            } catch(e){describe(f,e.message)}
          }
          $('[data-batch]').textContent=entries.length>1?'剩余 '+(pending.size+entries.length-i-group.length)+' / '+entries.length:'';
        }
      }finally{jobs.forEach(id=>pending.delete(id));$('[data-cancel]').disabled=!pending.size}
    }
  }
  async function manual(f,side,file){
    const license=$('[data-license]').value.trim(),credit=$('[data-credit]').value.trim();
    if(!license||!credit||!$('[data-allowed]').checked)throw Error('请填写署名、授权依据并核对影片归属。');
    if(file&&file.size>16*1024*1024)throw Error('图片不可大于 16 MiB');
    const serial=++state(f).serial,version=snapshot(f);
    describe(f,'正在检查上传素材…');
    const args=file?{bytes:await base64(file),mime:file.type}:{url:$('[data-url]').value.trim()};
    const result=await api('Import',{film:inputFilm(f),side,credit,license,allowed:true,...args});
    await receive(f,result,true,serial,version);
  }
  let last;
  const controls={};
  for(const side of sides){
    const box=document.createElement('div');box.className='poster-face';
    box.innerHTML='<h5>'+name[side]+'</h5><div class="poster-case"><img hidden alt="'+name[side]+'海报"></div><label>显示<select><option value="contain">完整</option><option value="cover">裁切</option></select></label><label>横向焦点<input type="range" min="0" max="1" step=".01"></label><label>纵向焦点<input type="range" min="0" max="1" step=".01"></label><label><input type="checkbox"> 锁定'+name[side]+'</label><input type="file" hidden accept="image/jpeg,image/png,image/webp">';
    $('[data-faces]').append(box);
    const img=box.querySelector('img'),fit=box.querySelector('select'),[x,y,lock,upload]=box.querySelectorAll('input');
    const refresh=()=>{
      const f=active(),pair=pairOf(f);
      Object.assign(pair[side],{locked:lock.checked,fit:fit.value,focalPoint:{x:+x.value,y:+y.value}});
      f.visual.posters=pair;state(f).serial++;changed();show(f);
    };
    for(const n of [x,y,lock,fit])n.oninput=refresh;
    const buttons=[
      button(box,'重搜'+name[side],run(f=>search([f],side))),
      button(box,'上传'+name[side],()=>upload.click()),
      button(box,'用链接',run(f=>manual(f,side))),
      button(box,'恢复原图',run(f=>{const pair=pairOf(f);pair[side]=structuredClone(state(f).original[side]);update(f,pair)}))
    ];
    if(offline) for(const b of buttons)b.hidden=true;
    upload.onchange=run(async f=>{const file=upload.files[0];upload.value='';if(file)await manual(f,side,file)});
    controls[side]=(f,m)=>{
      const url=side==='front'&&staged.get(f)?.cover?.url||source(f,m);
      img.hidden=!url;
      if(url&&img.getAttribute('src')!==url)img.src=url;
      if(!url)img.removeAttribute('src');
      img.style.objectFit=fit.value=m.fit;
      x.value=m.focalPoint.x;y.value=m.focalPoint.y;
      img.style.objectPosition=x.value*100+'% '+y.value*100+'%';
      box.querySelector('.poster-case').style.backgroundColor=f.visual.spineColor||'#424648';
      lock.checked=m.locked;for(const b of buttons)b.disabled=m.locked||!!staged.get(f)?.cover;
    };
  }
  function show(f){
    if(!f)return;
    if(last!==f){
      for(const input of root.querySelectorAll('[data-license],[data-credit],[data-url]'))input.value='';
      $('[data-allowed]').checked=false;last=f;
    }
    const pair=pairOf(f),d=state(f);
    for(const k of sides)controls[k](f,pair[k]);
    root.closest('.film-admin').querySelector('#filmAdminCoverChoose').disabled=pair.front.locked||!!pair.back.url;
    $('[data-swap]').disabled=pair.front.locked||pair.back.locked||!!staged.get(f)?.cover;
    output.textContent=d.status||(!pair.back.url?'背面待补全':'');
    candidates.replaceChildren();
    const job=d.candidates;
    if(!job)return;
    for(const item of job.candidates){
      const el=document.createElement('div'), img=new Image();
      img.src='data:image/webp;base64,'+item.preview;img.alt='候选海报';
      const meta=document.createElement('p');
      meta.textContent=[item.provider,item.language,item.width+' × '+item.height,item.credit,item.license].join(' · ');
      const link=document.createElement('a');link.textContent='来源';link.href=item.url;link.target='_blank';link.rel='noopener noreferrer';
      el.append(img,meta,link);
      for(const k of sides)if(!job.side||job.side===k)
        button(el,'用作'+name[k],run(()=>choose(f,job.id,{[k]:item.sourceId},true,d.serial,snapshot(f)))).disabled=pair[k].locked;
      candidates.append(el);
    }
  }
  $('[data-swap]').onclick=run(f=>{const pair=pairOf(f);update(f,{front:pair.back,back:pair.front})});
  $('[data-search]').onclick=run(f=>search([f]));
  $('[data-fill]').onclick=run(()=>search(all()));
  $('[data-cancel]').onclick=run(async()=>{
    cancelEpoch++;
    for(const [job,{f}] of pending){state(f).serial++;pending.delete(job);describe(f,'已取消');await api('Cancel',{job})}
  });
  const timers=new WeakMap();
  let cancelEpoch=0;
  const fresh=new WeakSet();
  function edited(f){
    if(offline||!fresh.has(f))return;
    clearTimeout(timers.get(f));
    timers.set(f,setTimeout(()=>{
      if(!all().includes(f)||busy()||!f.title||(!f.tmdbId&&(!f.originalTitle||!f.director.length))||f.year<1800||f.year>2200||f.kind==='series')return;
      if(!f.id) {f.id=posterData.slug(f.title,new Set(all().map(x=>x.id)));if(f===active())render()}
      search([f]).catch(e=>describe(f,e.message));
    },1000));
  }
  async function prepare(f,batch){
    const d=state(f),pair=pairOf(f);
    if(staged.get(f)?.cover&&pair.back.url)throw Error('已有背面，请使用双面海报区替换正面并核验构图。');
    if(!sides.some(k=>pair[k].assetId))return;
    if(!sides.some(k=>d.files.has(pair[k].assetId))&&snapshot(f)===d.originalVersion)return;
    if(offline)throw Error('修改已审核海报或影片身份需要连接影视私有服务。');
    await api('Review',{film:inputFilm(f)});
    for(const k of sides){
      const pendingFile=d.files.get(pair[k].assetId);
      if(pendingFile)batch.push({path:pendingFile.path,file:pendingFile.file,options:{upsert:false}});
    }
  }
  function reset(f){
    clearTimeout(timers.get(f));fresh.delete(f);
    if(!drafts.has(f))return;
    for(const item of state(f).files.values())URL.revokeObjectURL(item.url);
    drafts.delete(f);
  }
  return {show,edited,prepare,reset,added:f=>fresh.add(f),front:f=>source(f,pairOf(f).front)};
}
