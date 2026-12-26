const sides=['front','back'];
const name={front:'正面',back:'背面'};
const posterData=window.PerceptionFilmsData;
const pairOf=film=>posterData.posters(film);
const snapshot=film=>JSON.stringify([film.id,film.title,film.tmdbId,film.originalTitle,film.year,film.director,film.kind,pairOf(film)]);
const inputFilm=film=>({id:film.id,tmdbId:film.tmdbId,title:film.title,originalTitle:film.originalTitle,year:film.year,director:film.director,kind:film.kind,tmdbType:film.tmdbType,visual:{posters:pairOf(film)}});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function journalApi(action,data) {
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
async function samplePoster(blob){
  const image=await createImageBitmap(blob);
  try {
    const {width,height}=image;
    if(Math.min(width,height)<240 || width/height<.38 || width/height>.94 || width*height>30000000)
      throw Error('请使用短边至少 240 像素、总像素不超过 3000 万的竖版海报。');
    const canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    function sample(w,h){
      canvas.width=w;canvas.height=h;
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(image,0,0,w,h);
      const rgba=ctx.getImageData(0,0,w,h).data;
      return Uint8Array.from({length:w*h},(_,i)=>Math.round(.299*rgba[i*4]+.587*rgba[i*4+1]+.114*rgba[i*4+2]));
    }
    const thumb=sample(9,8);
    return {pixels:sample(24,36),hash:[...thumb].flatMap((v,i)=>i%9===8?[]:[+(v>thumb[i+1])]).join('')};
  } finally {image.close()}
}
export function posterEditor(root,{imageBlob,all,active,staged,changed,render,busy,image,sync,temporary,remoteApi}) {
  const api=remoteApi||journalApi;
  const $=s=>root.querySelector(s);
  const offline=!!root.closest('[data-journal-offline]');
  const localFiles=offline||!!remoteApi;
  if(remoteApi){
    $('[data-parallel]').max=2;
    for(const el of root.querySelectorAll('[data-url],[data-license]'))el.closest('label').hidden=true;
  }
  if(offline){
    for(const el of root.querySelectorAll('[data-search],[data-fill],[data-cancel],[data-parallel],[data-url],[data-license]'))
      (el.closest('label')||el).hidden=true;
  }
  const output=$('[data-progress]'), candidates=$('[data-candidates]');
  const drafts=new WeakMap(), pending=new Map();
  const retry=document.createElement('div');
  retry.className='fm-tools';retry.hidden=true;
  output.after(retry);
  function recovery(f,text){
    retry.replaceChildren();
    retry.hidden=!/相同或过于相似|不同构图|近似重复|相同的海报/.test(text);
    if(retry.hidden)return;
    for(const k of sides){
      if(pairOf(f)[k].locked||staged.get(f)?.cover)continue;
      button(retry,'重选'+name[k]+'文件',()=>{
        const group=manualBox.closest('details');group.open=true;
        const upload=controls[k].upload;
        if($('[data-allowed]').checked&&$('[data-credit]').value.trim()&&(localFiles||$('[data-license]').value.trim()))upload.click();
        else{$('[data-credit]').focus();group.scrollIntoView({block:'center'})}
      });
      if(!offline)button(retry,'重搜'+name[k],run(()=>{target=k;show(f);return search([f],k)}));
    }
  }
  const storage=()=>window.GitHubMedia?.from('media');
  const state=f=>{
    if(!drafts.has(f))drafts.set(f,{original:pairOf(f),originalVersion:snapshot(f),files:new Map(),serial:0,status:''});
    return drafts.get(f);
  };
  const describe=(f,txt)=>{
    state(f).status=txt;
    if(active()===f){output.textContent=txt;recovery(f,txt)}
  };
  const source=(f,m)=>state(f).files.get(m.assetId)?.url||image(m);
  const run=fn=>async()=>{
    const f=active();
    try{await fn(f)}catch(e){describe(f,e.message)}
  };
  function update(f,pair){
    const d=state(f); d.serial++;
    if(pair.front.url!==f.cover){delete f.collectionPoster;f.posterDerivatives=false}
    f.visual.posters=pair;f.cover=pair.front.url;
    for(const [id,item] of d.files){
      if(sides.some(k=>pair[k].assetId===id))continue;
      URL.revokeObjectURL(item.url);d.files.delete(id);
    }
    changed(f);render();
  }
  function guard(f,serial,version){
    if(busy()||!all().includes(f)||state(f).serial!==serial||snapshot(f)!==version||staged.get(f)?.cover)
      throw Error('影片或海报已更改，放弃旧结果。');
  }
  async function decodePoster(f,ref,image){
    const bytes=Uint8Array.from(atob(image),x=>x.charCodeAt(0));
    const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
    if(sha!==ref.contentHash||!/^[a-f0-9]{64}$/.test(ref.assetId)||
      String.fromCharCode(...bytes.slice(0,4))!=='RIFF'||String.fromCharCode(...bytes.slice(8,12))!=='WEBP')
      throw Error('海报校验失败');
    const path='perception-films/'+f.id+'/'+ref.assetId+'.webp';
    const file=new File([bytes],ref.assetId+'.webp',{type:'image/webp'});
    const sample=await samplePoster(file);
    return {path,file,sample};
  }
  function attach(f,id,item){
    const files=state(f).files;
    if(files.has(id))URL.revokeObjectURL(files.get(id).url);
    files.set(id,{...item,url:URL.createObjectURL(item.file)});
  }
  async function adopt(f,files,previous){
    // Restore only published artwork. A replaced upload may no longer be in this tab.
    state(f).original=pairOf(previous||{});
    const pair=pairOf(f);
    for(const {side,image} of files){
      const ref=pair[side];
      if(!sides.includes(side)||!ref?.reviewed||ref.previewOnly)throw Error('海报许可或归属未核验。');
      const item=await decodePoster(f,ref,image);
      if(ref.url!=='/media/media/'+item.path)throw Error('海报路径与影片不一致。');
      attach(f,ref.assetId,item);
    }
  }
  async function receive(f,result,manual,serial,version){
    const pair=pairOf(f),files=new Map();
    for(const [side,{image,...ref}] of Object.entries(result)){
      const item=await decodePoster(f,ref,image);
      files.set(ref.assetId,item);
      pair[side]={...pair[side],...ref,mode:manual&&!ref.previewOnly?'manual':'auto',locked:manual,url:storage().getPublicUrl(item.path).data.publicUrl};
    }
    guard(f,serial,version);
    const error=posterData.posterError(pair,window.BLOG_PAGES_MEDIA_ORIGIN);
    if(error)throw Error(error);
    for(const [id,item] of files)attach(f,id,item);
    update(f,pair);
    describe(f,remoteApi?'已放入本页预览，发布前需确认所选海报的存储与公开许可。':
      pair.back.url?'已放入草稿，保存前请核对两面。':'已选正面，背面待补全。');
  }
  async function choose(f,job,selection,manual,serial,version){
    guard(f,serial,version);
    describe(f,'正在校验并保存所选海报…');
    const d=state(f);
    if(manual&&d.candidates?.expected!==version)throw Error('草稿已更改，请先重新查找此面。');
    const base=manual?d.candidates.base:inputFilm(f);
    const result=await api('Select',{film:base,job,selection});
    await receive(f,result,manual,serial,version);
    if(d.candidates)d.candidates.expected=snapshot(f);
  }
  async function search(list,side){
    const entries=list.filter(f=>!staged.get(f)?.cover&&sides.some(k=>(!side||k===side)&&!pairOf(f)[k].locked&&(side||!pairOf(f)[k].url)));
    if(!entries.length)throw Error('没有可补全的空面。重新检索请先解锁，并保存已有上传。');
    if(remoteApi)for(const f of entries)if(!f.id&&f.title){
      f.id=posterData.slug(f.title,new Set(all().map(item=>item.id)));
      changed(f);render();
    }
    const parallel=Math.min(remoteApi?2:6,Number($('[data-parallel]').value));
    const batchId=cancelEpoch;
    for(let i=0;i<entries.length&&batchId===cancelEpoch;i+=25){
      const group=entries.slice(i,i+25);
      const tasks=group.map(f=>{
        const d=state(f);
        d.candidates=null;describe(f,'正在连接海报服务…');
        return {f,serial:++d.serial,version:snapshot(f)};
      });
      const jobs=await api('Start',{films:group.map(inputFilm),parallel,side});
      jobs.forEach((id,k)=>pending.set(id,tasks[k]));sync();
      $('[data-cancel]').disabled=false;
      try{
        while(jobs.some(id=>pending.has(id))){
          await sleep(document.hidden?3500:460);
          const statuses=await api('Status',{jobs:jobs.filter(id=>pending.has(id))});
          for(const job of statuses){
            const task=pending.get(job.id);
            if(!task)continue;
            const {f,serial,version}=task;
            const done=!['运行','等待'].includes(job.status);
            if(done)pending.delete(job.id);
            if(serial!==state(f).serial)continue;
            describe(f,job.status+' · '+job.progress);
            if(!job.candidates?.length||['暂停','已取消','失败'].includes(job.status))continue;
            if(!done){
              state(f).candidates={...job,side,base:inputFilm(f),expected:version,loading:true};
              if(f===active())show(f);
              continue;
            }
            try{
              guard(f,serial,version);
              state(f).candidates={...job,side,base:inputFilm(f),expected:version};
              if((!side||!pairOf(f)[side].url)&&Object.keys(job.selection||{}).length)await choose(f,job.id,job.selection,false,serial,version);
              if(f===active())show(f);
            } catch(e){describe(f,e.message)}
          }
          $('[data-batch]').textContent=entries.length>1?'剩余 '+(pending.size+entries.length-i-group.length)+' / '+entries.length:'';
        }
      }finally{sync();jobs.forEach(id=>pending.delete(id));$('[data-cancel]').disabled=!pending.size}
    }
  }
  async function comparePair(f,pair,candidate,candidateId){
    if(!pair.front.url||!pair.back.url)return;
    const get=async m=>{
      const pending=candidate&&m.assetId===candidateId?candidate:state(f).files.get(m.assetId);
      if(pending?.sample)return pending.sample;
      if(pending)return samplePoster(pending.file);
      if(!posterData.mediaUrl(m.url,window.BLOG_PAGES_MEDIA_ORIGIN))throw Error('请核对媒体库图片路径。');
      const cached=image(m);
      const path=cached?.startsWith('blob:')?cached:new URL(m.url,location.origin).pathname;
      const res=await fetch(path,{credentials:'omit',redirect:'error'});
      if(!res.ok || !res.headers.get('Content-Type')?.startsWith('image/'))
        throw Error('暂时无法对照另一面，请在公开图片加载后重试。');
      return samplePoster(await res.blob());
    };
    const [a,b]=await Promise.all(sides.map(k=>get(pair[k])));
    if(posterData.compareArtwork(a.pixels,b.pixels,a.hash,b.hash)>=.84)throw Error('两面构图相同或过于相似，请换一张。');
  }
  async function uploadLocal(f,side,file,credit,serial,version){
    if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('请选择 JPG、PNG 或 WebP。');
    if(!/^[a-z0-9][a-z0-9-]{0,79}$/.test(f.id))throw Error('请先填写影片 ID。');
    const pair=pairOf(f),d=state(f);
    if(pair[side].locked)throw Error('请先解锁'+name[side]+'。');
    const sample=await samplePoster(file);
    const webp=await imageBlob(file,false);
    if(webp.type!=='image/webp')throw Error('当前浏览器无法导出 WebP。');
    const id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await webp.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
    const path='perception-films/'+f.id+'/'+id+'.webp';
    pair[side]={...pair[side],assetId:id,contentHash:id,sourceId:'upload-'+id,mode:'manual',reviewed:true,credit,locked:true,
      url:storage().getPublicUrl(path).data.publicUrl};
    guard(f,serial,version);
    const error=posterData.posterError(pair,window.BLOG_PAGES_MEDIA_ORIGIN);
    if(error)throw Error(error);
    const pending={path,sample,file:new File([webp],id+'.webp',{type:'image/webp'})};
    const other=pair[side==='front'?'back':'front'];
    if(other.url)await comparePair(f,pair,pending,id);
    guard(f,serial,version);
    const old=d.files.get(id);
    if(old)URL.revokeObjectURL(old.url);
    d.files.set(id,{...pending,url:URL.createObjectURL(webp)});
    update(f,pair);
    describe(f,'已放入'+name[side]+'草稿。保存并发布后生效。');
  }
  async function manual(f,side,file){
    const license=$('[data-license]').value.trim(),credit=$('[data-credit]').value.trim();
    if((!localFiles&&!license)||!credit||!$('[data-allowed]').checked)throw Error('请填好署名与许可信息，并核对影片归属。');
    if(file&&file.size>16*1024*1024)throw Error('图片不可大于 16 MiB');
    if (localFiles && !f.id && f.title) {
      f.id=posterData.slug(f.title,new Set(all().map(item=>item.id)));
      if(f===active())render();
    }
    const serial=++state(f).serial,version=snapshot(f);
    describe(f,'正在检查上传素材…');
    if(localFiles)return uploadLocal(f,side,file,credit,serial,version);
    const args=file?{bytes:await base64(file),mime:file.type}:{url:$('[data-url]').value.trim()};
    const result=await api('Import',{film:inputFilm(f),side,credit,license,allowed:true,...args});
    await receive(f,result,true,serial,version);
  }
  let last,target='front';
  for(const b of root.querySelectorAll('[data-face]'))b.onclick=()=>{
    target=b.dataset.face;show(active());
  };
  $('[data-research]').hidden=offline;
  $('[data-research]').onclick=run(f=>search([f],target));
  const manualBox=$('[data-manual-poster]');
  const controls={};
  for(const side of sides){
    const box=document.createElement('div');box.className='poster-face';
    box.innerHTML='<h5>'+name[side]+'</h5><div class="poster-case"><img hidden alt="'+name[side]+'海报"></div><label>显示<select class="form-select"><option value="contain">完整</option><option value="cover">裁切</option></select></label><label>横向焦点<input type="range" min="0" max="1" step=".01"></label><label>纵向焦点<input type="range" min="0" max="1" step=".01"></label><label class="form-switch"><input class="form-check-input" type="checkbox" role="switch"> 锁定'+name[side]+'</label><input type="file" hidden accept="image/jpeg,image/png,image/webp">';
    $('[data-faces]').append(box);
    const attribution=document.createElement('small');
    attribution.className='poster-attribution';
    box.querySelector('.poster-case').after(attribution);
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
    buttons[0].hidden=true;
    if(localFiles)buttons[2].hidden=true;
    manualBox.append(buttons[1],buttons[2]);
    const crop=document.createElement('details');
    crop.innerHTML='<summary>裁切与焦点</summary>';
    if(window.adminIcon)crop.firstChild.append(window.adminIcon('chevron-down'));
    crop.append(fit.parentElement,x.parentElement,y.parentElement,buttons[3]);box.append(crop);
    upload.onchange=run(async f=>{const file=upload.files[0];upload.value='';if(file)await manual(f,side,file)});
    controls[side]=(f,m)=>{
      const url=side==='front'&&staged.get(f)?.cover?.url||source(f,m);
      attribution.textContent=(m.credit||'')+(temporary(m)?' · 公开授权待核验':'');
      attribution.hidden=!m.credit;
      img.hidden=!url;
      if(url&&img.getAttribute('src')!==url)img.src=url;
      if(!url)img.removeAttribute('src');
      img.style.objectFit=fit.value=m.fit;
      x.value=m.focalPoint.x;y.value=m.focalPoint.y;
      img.style.objectPosition=x.value*100+'% '+y.value*100+'%';
      box.querySelector('.poster-case').style.backgroundColor=f.visual.spineColor||'#424648';
      lock.checked=m.locked;for(const b of buttons)b.disabled=m.locked||!!staged.get(f)?.cover;
    };
    controls[side].upload=upload;
  }
  function show(f){
    if(!f)return;
    if(last!==f){
      for(const input of root.querySelectorAll('[data-license],[data-credit],[data-url]'))input.value='';
      $('[data-allowed]').checked=false;last=f;
    }
    const pair=pairOf(f),d=state(f);
    for(const k of sides)controls[k](f,pair[k]);
    root.closest('.film-admin').querySelector('#filmAdminCoverChoose').disabled=!offline&&(pair.front.locked||!!pair.back.url);
    $('[data-swap]').disabled=pair.front.locked||pair.back.locked||!!staged.get(f)?.cover;
    output.textContent=d.status||(!pair.front.url&&!pair.back.url?'正反面待补全':!pair.front.url?'正面待补全':!pair.back.url?'背面待补全':'');
    recovery(f,d.status);
    $('[data-research]').disabled=pair[target].locked;
    for(const b of root.querySelectorAll('[data-face]'))b.setAttribute('aria-pressed',b.dataset.face===target);
    candidates.replaceChildren();
    const job=d.candidates;
    if(!job)return;
    for(const item of job.candidates){
      const el=document.createElement('div'), img=new Image();
      img.loading='lazy';img.decoding='async';img.src='data:image/webp;base64,'+item.preview;img.alt='候选海报';
      const meta=document.createElement('details');
      const summary=document.createElement('summary');
      summary.textContent=item.provider.toUpperCase()+' · '+item.language+(item.previewOnly?' · 仅预览':'');
      if(window.adminIcon)summary.append(window.adminIcon('chevron-down'));
      const other=target==='front'?'back':'front';
      const used=pair[other].sourceId===item.sourceId;
      meta.append(summary,[item.width+' × '+item.height,'比例 '+(item.width/item.height).toFixed(2),item.credit,item.license,item.sourceId].join(' · '));
      const link=document.createElement('a');link.textContent='来源';link.href=item.url;link.target='_blank';link.rel='noopener noreferrer';
      meta.append(link);el.append(img,meta);
      const selected=pair[target].sourceId===item.sourceId;
      const b=button(el,used?'另一面已使用':selected?'当前'+name[target]:'用作'+name[target],run(async()=>{
        const side=target;
        if(job.side&&job.side!==side)throw Error('请重新搜索'+name[side]+'，确保与另一面构图不同。');
        await choose(f,job.id,{[side]:item.sourceId},true,++d.serial,snapshot(f));
      }));
      b.disabled=!!(job.loading||selected||used||pair[target].locked);
      b.setAttribute('aria-pressed',selected);
      const zoom=button(el,'放大查看',()=>{
        const dialog=document.createElement('dialog');dialog.className='fm-zoom';
        const big=img.cloneNode();big.loading='eager';dialog.append(big);
        button(dialog,'关闭',()=>dialog.close());dialog.onclose=()=>dialog.remove();
        document.body.append(dialog);dialog.showModal();
      });
      zoom.className='fm-enlarge';
      candidates.append(el);
    }
  }
  async function recover(f,t){
    const [job]=await api('Status',{jobs:[t.id]});
    if(!job.candidates?.length||!['成功','部分完成'].includes(job.status))return describe(f,job.progress);
    target=t.side||'front';
    state(f).candidates={...job,side:t.side,base:inputFilm(f),expected:snapshot(f)};
    if(active()===f)show(f);
  }
  const control=(job,op)=>api(op==='cancel'?'Cancel':'Control',{job,op});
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
    if(localFiles){
      if(offline&&sides.some(k=>pair[k].assetId&&!posterData.localPoster(pair[k],f.id)))
        throw Error('修改私有服务管理的海报需要先连接该服务。');
      if(remoteApi)for(const m of Object.values(pair)){
        if(m.assetId&&!m.url.endsWith('/perception-films/'+f.id+'/'+m.assetId+'.webp'))
          throw Error('海报与影片 ID 不一致，请恢复 ID 或重新选择海报。');
      }
      if(sides.some(k=>d.files.has(pair[k].assetId)))await comparePair(f,pair);
    }else await api('Review',{film:inputFilm(f)});
    for(const k of sides){
      const pendingFile=d.files.get(pair[k].assetId);
      if(pendingFile)batch.push({path:pendingFile.path,file:pendingFile.file,options:{upsert:false}});
    }
  }
  function reset(f,cache){
    clearTimeout(timers.get(f));fresh.delete(f);
    if(!drafts.has(f))return;
    for(const [id,item] of state(f).files){
      if(cache&&!cache.has(id))cache.set(id,item.url);
      else URL.revokeObjectURL(item.url);
    }
    drafts.delete(f);
  }
  return {show,edited,prepare,adopt,reset,recover,control,url:(f,side)=>source(f,pairOf(f)[side]),added:f=>fresh.add(f),front:f=>source(f,pairOf(f).front)};
}
