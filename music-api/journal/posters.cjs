// Only runs behind the journal administrator boundary. Never send candidate records to Hugo.
'use strict';
const { tmdbRequest } = require('./tmdb-config.cjs');
const fs=require('node:fs'),path=require('node:path'),sharp=require('sharp');
const {setTimeout:pause}=require('node:timers/promises');
const {request,search,inspect}=require('./network.cjs');
const {digest,processImage}=require('./media.cjs');
const {check,uid,web}=require('./schema.cjs');
const data=require('../../static/js/perception-films-data.js');
const imageTypes=['image/jpeg','image/png','image/webp'];
const sides=['front','back'];
const norm=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const identity=f=>digest(JSON.stringify([f.id,String(f.tmdbId||''),f.kind,norm(f.originalTitle||f.title),f.year,(Array.isArray(f.director)?f.director:[f.director].filter(Boolean)).map(norm)]));
const version=f=>digest(JSON.stringify([identity(f),data.posters(f)]));
function validate(f,origin) {
  check(f && /^[a-z0-9][a-z0-9-]{0,79}$/.test(f.id)&&typeof f.title==='string'&&f.title.trim()&&
    Array.isArray(f.director)&&f.director.every(d=>typeof d==='string')&&Number.isInteger(f.year)&&f.year>=1800&&f.year<=2200,'请先填写影片 ID、片名、年份与主创');
  const error=data.posterError(data.posters(f),origin);
  check(!error,error);
}
function matches(f,d) {
  if(!d||f.kind==='series'||f.tmdbType==='tv'||!d.original_title||d.first_air_date||
    f.tmdbId&&String(d.id)!==String(f.tmdbId)||+d.release_date?.slice(0,4)!==f.year)return false;
  if(f.originalTitle && norm(d.original_title)!==norm(f.originalTitle))return false;
  const directors=(d.credits?.crew||[]).filter(x=>x.job==='Director');
  const match=f.director.some(v=>directors.some(x=>[x.name,x.original_name,...(x.also_known_as||[])].some(name=>norm(name)===norm(v))));
  return (!f.director.length||match)&&!!(f.tmdbId||f.originalTitle&&match);
}
const uniquePath=url=>{const u=new URL(url);return u.origin+u.pathname.replace(/\/t\/p\/(w\d+|original)\//,'/t/p/');};
function score(a,langs) {
  const votes=Math.max(0,a.vote_count||0),rank=langs.indexOf(a.iso_639_1||'null');
  return (a.provider==='tmdb'?12:7)+(a.primary?9:0)+(rank===-1?0:5-rank)+Math.min(7,a.width/200)
    -Math.abs(a.width/a.height-2/3)*22+Math.min(10,a.vote_average||0)*votes/(votes+25);
}
// Compare tonal structure over the whole frame and the inner illustration. The
// central crop ignores most translated billing blocks. Compare mirrored coordinates too.
async function signature(bytes,mime){
  const img=sharp(bytes,{limitInputPixels:30000000,failOn:'warning'});
  const info=await img.metadata();
  if(mime!==undefined)check(mime==='image/'+info.format,'图片 MIME 与文件格式不符');
  check(['png','webp','jpeg'].includes(info.format)&&!(info.pages>1)&&Math.min(info.width,info.height)>=60&&
    info.width/info.height>=.38&&info.width/info.height<=.94,'需要清晰的竖版静态海报');
  const pix=await img.rotate().greyscale().resize(24,36,{fit:'fill'}).raw().toBuffer();
  const thumb=await sharp(pix,{raw:{width:24,height:36,channels:1}}).resize(9,8,{fit:'fill'}).greyscale().raw().toBuffer();
  const hash=[...thumb].flatMap((v,i)=>i%9===8?[]:[+(v>thumb[i+1])]).join('');
  return {hash,pixels:pix.toString('base64'),width:info.width,height:info.height};
}
function similarity(a,b) {
  if(a.sha===b.sha&&a.sha||a.path===b.path&&a.path||a.file===b.file&&a.file)return 1;
  if(!a.sig||!b.sig)return 0;
  return data.compareArtwork(Buffer.from(a.sig.pixels,'base64'),Buffer.from(b.sig.pixels,'base64'),a.sig.hash,b.sig.hash);
}
function distinct(rows,against=[]) {
  const kept=[];
  for(const row of rows)if(![...against,...kept].some(o=>similarity(o,row)>=.84))kept.push(row);
  return kept;
}
class Posters {
  constructor(queue){
    this.queue=queue;this.store=queue.store;this.c=queue.config;
    this.origin=this.c.mediaOrigin||'https://blog-go3.pages.dev';
    this.next=new Map();
    this.inflight=new Map();
    this.slots=new Map();
  }
  async read(url,hosts,opts) {
    const host=new URL(url).hostname;
    const group=host==='api.themoviedb.org'&&url.includes('/search/')?'search':host;
    const slots=this.slots.get(group)||new Set();
    this.slots.set(group,slots);
    while(slots.size>=(group==='search'?2:4))await Promise.race(slots);
    opts.signal?.throwIfAborted();
    let release;
    const slot=new Promise(done=>release=done);
    slots.add(slot);
    try{return await this.attempt(url,hosts,opts,host)}
    finally{slots.delete(slot);release()}
  }
  async attempt(url,hosts,opts,host) {
    for(let n=0;n<3;n++){
      const now=Date.now(),slot=Math.max(now,this.next.get(host)||0);
      this.next.set(host,slot+120);
      await pause(slot-now,null,{signal:opts.signal});
      try{return await (this.c.posterRequest||request)(url,hosts,opts)}
      catch(e){
        if(opts.signal?.aborted||n===2||e.status&&e.remote!==429&&!(e.remote>=500))throw e;
        const delay=Math.max(2**n,e.retryAfter||0)*1000;
        this.next.set(host,Math.max(this.next.get(host),Date.now()+delay));
      }
    }
  }
  async tmdb(f,signal,provided) {
    const api=async endpoint=>{
      const {url,headers}=tmdbRequest(endpoint,this.c);
      return (await this.read(url,['api.themoviedb.org'],{signal,headers})).value;
    };
    check(f.kind!=='series'&&f.tmdbType!=='tv','电影海报检索不适用于剧集');
    let id=f.tmdbId;
    if(!id){
      check(f.originalTitle&&f.director.length,'请填写原名、导演及年份后匹配');
      const list=await api('search/movie?'+new URLSearchParams({query:f.originalTitle,primary_release_year:f.year}));
      const exact=list.results.filter(x=>norm(x.original_title)===norm(f.originalTitle)&&+x.release_date?.slice(0,4)===f.year);
      check(exact.length===1,'影片匹配不唯一，请核对 TMDB ID');
      id=exact[0].id;
    }
    check(/^\d{1,16}$/.test(id),'TMDB ID 无效');
    const key=identity(f);
    const cached=this.store.get('verified-posters',key);
    // Refresh only the artwork pool when the identity was previously verified.
    let d=provided;
    if(!d&&cached?.until>Date.now()&&matches(f,cached.source))d=cached.source;
    if(!d)d=await api('movie/'+id+'?append_to_response=credits,images');
    check(String(d.id)===String(id)&&matches(f,d),'影片身份不符，请核对原名、导演和年份');
    if(provided||d!==cached?.source){
      const {images:ignored,...source}=d;
      this.store.set('verified-posters',key,{until:Date.now()+3600000,source});
    }
    const images=(d!==cached?.source&&d.images)||await api('movie/'+id+'/images');
    check(!images.id||String(images.id)===String(id),'海报属于其他影片');
    const langs=[...new Set([d.original_language,'en',this.c.language||'zh','null'])];
    const cfg=this.settings||=(this.provider ? await this.provider.api('configuration',{},86400000,signal) : await api('configuration')).images;
    const base=cfg.secure_base_url;
    check(web(base)&&new URL(base).hostname==='image.tmdb.org','TMDB 图片服务配置无效');
    const sizes=cfg.poster_sizes.filter(k=>/^w\d+$/.test(k)).sort((a,b)=>+a.slice(1)- +b.slice(1));
    const small=sizes.find(k=>+k.slice(1)>=154)||sizes[0];
    const large=sizes.find(k=>+k.slice(1)>=780)||sizes.at(-1);
    check(small&&large,'无可用海报规格');
    return (images.posters||[]).filter(x=>/^\/[\w-]+\.jpg$/.test(x.file_path)&&x.width>=420&&x.height>=600&&Math.abs(x.width/x.height-2/3)<.2).map(x=>{
      const row={provider:'tmdb',providerId:id,file:x.file_path,primary:d.poster_path===x.file_path,
        url:base+large+x.file_path,preview:base+small+x.file_path,width:x.width,height:x.height,language:x.iso_639_1||'—'};
      return {...row,score:score({...x,...row},langs)};
    }).sort((a,b)=>b.score-a.score||a.file.localeCompare(b.file));
  }
  async extra(f,signal) {
    const sites=(this.c.sources||[]).filter(h=>this.c.licenses?.[h]?.research&&this.c.licenses[h].poster);
    if(!sites.length||!f.originalTitle||!f.director.length)return [];
    const cfg={...this.c,sources:sites};
    const hits=await (cfg.searchProvider||search)(f,{search:4,poster:true,theme:'official movie poster'},cfg,signal);
    const rows=[];
    for(const hit of hits.slice(0,4)){
      if(!web(hit.url)||!sites.includes(new URL(hit.url).hostname))continue;
      const rule=cfg.licenses[new URL(hit.url).hostname];
      const r=await (cfg.extractor||inspect)({...hit,rights:{research:true},license:rule.license},cfg,signal);
      if(!web(r.image)||!cfg.images.includes(new URL(r.image).hostname))continue;
      if(![f.originalTitle,f.year,...f.director].every(v=>norm(r.title+' '+r.summary).includes(norm(v))))continue;
      // Require an explicit, per-film binding for unstructured search hits.
      if(!f.tmdbId||String(rule.films?.[uniquePath(hit.url)]||'')!==String(f.tmdbId))continue;
      rows.push({provider:'official',providerId:f.tmdbId,source:hit.url,url:r.image,preview:r.image,score:6,language:r.language});
    }
    return rows;
  }
  async download(url,small,signal,local=false){
    const hosts=local?[new URL(this.origin).hostname]:['image.tmdb.org',...(this.c.images||[])];
    const key=JSON.stringify([hosts,url,small]);
    signal?.throwIfAborted();
    let entry=this.inflight.get(key);
    if(!entry||entry.cancel.signal.aborted){
      const cancel=new AbortController();
      const promise=this.read(url,hosts,{signal:cancel.signal,accept:imageTypes,max:(small?2:16)*1024*1024,redirects:2})
        .finally(()=>{if(this.inflight.get(key)?.cancel===cancel)this.inflight.delete(key)});
      this.inflight.set(key,entry={promise,cancel,n:0});
    }
    entry.n++;
    let done=false;
    const leave=()=>{if(!done&&!--entry.n)entry.cancel.abort();done=true};
    signal?.addEventListener('abort',leave,{once:true});
    try{const bytes=await entry.promise; signal?.throwIfAborted();return bytes}
    finally{signal?.removeEventListener('abort',leave);leave()}
  }
  async sample(f,row,signal){
    const host=new URL(row.url).hostname,rule=this.c.licenses?.[host];
    if(!rule?.poster||!rule.storage||!rule.image||!rule.credit||!rule.license)return null;
    if(rule.previewOnly&&!this.c.livePreview&&!this.c.direct)return null;
    const key=digest(JSON.stringify(['154-webp',!!this.c.fixture,!!this.c.livePreview,rule,row.preview]));
    const cached=this.store.get('poster-preview',key);
    let sample=cached;
    if(!cached||Date.now()-cached.time>86400000){
      const {data:bytes,mime}=await this.download(row.preview,true,signal);
      const sig=await signature(bytes,mime);
      const preview=(await sharp(bytes).resize(154,null,{withoutEnlargement:true}).webp().toBuffer()).toString('base64');
      sample={sig,sha:digest(bytes),preview,time:Date.now()};
      this.store.set('poster-preview',key,sample);
      this.store.db.prepare("DELETE FROM records WHERE kind='poster-preview' AND rowid IN (SELECT rowid FROM records WHERE kind='poster-preview' ORDER BY rowid DESC LIMIT -1 OFFSET 400)").run();
    }
    return {...row,...sample,width:row.width||sample.sig.width,height:row.height||sample.sig.height,path:uniquePath(row.url),
      sourceId:'p-'+digest(identity(f)+row.url),license:rule.license,credit:rule.credit,previewOnly:!!(rule.previewOnly||this.c.livePreview)};
  }
  async existing(f,m,signal){
    if(!m.url)return null;
    const old=m.sourceId&&this.store.get('poster',m.sourceId);
    if(old){check(old.filmKey===identity(f)&&old.sha===m.assetId,'已选海报归属不符');return old}
    const url=new URL(m.url,this.origin).href;
    const {data:bytes}=await this.download(url,false,signal,true);
    if (m.sourceId?.startsWith('upload-')) {
      check(data.localPoster(m,f.id)&&digest(bytes)===m.assetId,'手动海报的归属或文件哈希不符');
    }
    return {sha:digest(bytes),path:uniquePath(url),sig:await signature(bytes)};
  }
  async run(j,signal,provided,report){
    const f=j.film;
    const progress=(stage)=>{j.progress=stage;if(report)report(stage);else this.queue.persist(j)};
    progress('核对影片身份');
    const pool=this.c.tmdb||this.c.tmdbKey||this.c.fixture||provided?await this.tmdb(f,signal,provided):[];
    if(!provided&&!this.c.fixture&&!this.c.tmdb&&!this.c.tmdbKey&&!this.c.search&&!this.c.searchProvider)check(false,'缺少 TMDB 凭证或授权搜索服务，请手动补充');
    const sidesToFill=sides.filter(k=>!j.pair[k].locked&&(j.side?j.side===k:!j.pair[k].url));
    check(sidesToFill.length,'目标面已有海报或已锁定');
    const keep=[];
    for(const side of sides)if(!sidesToFill.includes(side)&&j.pair[side].url)keep.push(await this.existing(f,j.pair[side],signal));
    const found=[],seen=new Set();let lastError;
    const scan=async items=>{
      const limit=j.fast?Math.max(2,sidesToFill.length):5;
      for(let i=0;i<items.length&&seen.size<10&&found.length<limit;){
        signal.throwIfAborted();
        const batch=[];
        while(i<items.length&&batch.length<Math.min(3,limit-found.length)){
          const item=items[i++],key=uniquePath(item.url);
          if(!seen.has(key)){seen.add(key);batch.push(this.sample(f,item,signal))}
        }
        for(const result of await Promise.allSettled(batch)){
          signal.throwIfAborted();
          if(result.status==='rejected'){
            if(result.reason.remote===429)throw result.reason;
            lastError=result.reason;continue;
          }
          const row=result.value;
          if(row&&distinct([row],[...keep,...found]).length)found.push(row);
        }
        j.found=found;
        progress('已筛选 '+found.length+' 张海报');
      }
    };
    await scan(pool.filter(item=>!j.omit?.has(item.file)).slice(0,8));
    if(found.length<sidesToFill.length)await scan(await this.extra(f,signal));
    if(!found.length&&lastError)throw lastError;
    signal.throwIfAborted();
    const selection={};
    for(const k of sidesToFill){
      const rate=r=>r.score-12*Math.max(0,...keep.map(other=>similarity(other,r)));
      const pick=distinct(found,keep).sort((a,b)=>rate(b)-rate(a))[0];
      if(pick){selection[k]=pick.sourceId;keep.push(pick)}
    }
    j.found=found;j.selection=selection;
    if(lastError&&Object.keys(selection).length<sidesToFill.length)j.incomplete=true;
    if(Object.keys(selection).length<sidesToFill.length)j.warnings.push(found.length?'背面待补全，缺少不同构图':'暂无符合授权及构图要求的海报');
    progress(j.warnings[0]||'已分配，等待确认');
  }
  async save(f,row,bytes,mime){
    check(row.credit?.trim()&&row.credit.length<=320&&row.license?.trim()&&row.license.length<=1000,'需要署名及授权依据');
    const sig=await signature(bytes);
    const sha=await processImage(this.store.media,bytes,mime,true);
    const rec={...row,filmId:f.id,filmKey:identity(f),sha,sig,width:sig.width,height:sig.height,
      fetched:new Date().toISOString(),sourceId:row.sourceId||'p-'+digest(identity(f)+sha),reviewed:true};
    delete rec.preview;
    this.store.set('poster',rec.sourceId,rec);
    return rec;
  }
  async resolve(f,row,signal) {
    const rule=this.c.licenses?.[new URL(row.url).hostname];
    check(rule?.poster&&rule.storage&&rule.image&&row.license===rule.license&&row.credit===rule.credit,'请重新核验来源授权');
    check(!rule.previewOnly||this.c.livePreview||this.c.direct,'图片仅供本地预览',403);
    const rec=this.store.get('poster',row.sourceId);
    if(rec&&!!rec.previewOnly===!!row.previewOnly&&rec.filmKey===identity(f)&&rec.url===row.url&&rec.credit===rule.credit&&rec.license===rule.license&&
      similarity(rec,row)>=.75&&fs.existsSync(path.join(this.store.media,rec.sha,'original'))) return rec;
    const {data:bytes,mime}=await this.download(row.url,false,signal);
    const sig=await signature(bytes,mime);
    check(similarity({sig},row)>=.75,'大图与预览不符，请重搜');
    signal?.throwIfAborted();
    return this.save(f,row,bytes,mime);
  }
  async selected(f,records) {
    const result={};
    for(const [side,row] of Object.entries(records)){
      const opposite=side==='front'?'back':'front';
      const other=records[opposite]||await this.existing(f,data.posters(f)[opposite]);
      if(other&&similarity(row,other)>=.84)
        throw Object.assign(Error('两面构图相同或过于相似'),{status:400,code:'POSTER_CONFLICT'});
      const dir=path.join(this.store.media,row.sha);
      const file=path.join(dir,'poster.webp');
      if(!fs.existsSync(file))fs.writeFileSync(file,await sharp(path.join(dir,'original')).rotate().resize(960,1440,{fit:'inside',withoutEnlargement:true}).webp({quality:90}).toBuffer());
      const blob=fs.readFileSync(file);
      result[side]={assetId:row.sha,sourceId:row.sourceId,reviewed:true,previewOnly:!!row.previewOnly,credit:row.credit,contentHash:digest(blob),image:blob.toString('base64')};
    }
    return result;
  }
  async perform(action,p,owner){
    const q=this.queue;
    if(action==='posterStart'){
      const parallel=p.parallel??2;
      check(Number.isInteger(parallel)&&parallel>0&&parallel<=6&&Array.isArray(p.films)&&p.films.length>0&&p.films.length<=25&&(!p.side||sides.includes(p.side)),'请选择 1–25 部影片，并发 1–6');
      check([...q.jobs.values()].filter(j=>['运行','等待'].includes(j.status)).length+p.films.length<=40,'队列已满，请稍后重试',429);
      const jobs=p.films.map(f=>{
        validate(f,this.origin);
        return {type:'posters',id:uid(),filmId:f.id,film:f,owner,version:version(f),status:'等待',pair:data.posters(f),side:p.side,created:Date.now(),warnings:[],progress:'等待'};
      });
      q.parallel=Math.min(parallel,this.c.model?.concurrency||6);
      for(const j of jobs){q.jobs.set(j.id,j);this.store.set('poster-latest',j.filmId,j.id);q.persist(j)}
      q.pump();return jobs.map(j=>j.id);
    }
    const get=id=>{
      const j=q.jobs.get(id);check(j?.type==='posters'&&j.owner===owner,'无对应任务',404);return j;
    };
    if(action==='posterStatus'){
      check(Array.isArray(p.jobs)&&p.jobs.length<=25,'任务列表无效');
      return p.jobs.map(id=>{
        const j=get(id);
        return {id,status:j.status,progress:j.error||j.progress,selection:j.selection,
          candidates:j.found?.map(({sourceId,provider,language,width,height,credit,license,preview,url,previewOnly})=>({sourceId,provider,language,width,height,credit,license,preview,url,previewOnly}))};
      });
    }
    if(action==='posterControl'){
      const j=get(p.job);
      if(p.op==='pause'&&['等待','运行'].includes(j.status)){
        j.status='暂停';q.running.get(j.id)?.abort();q.persist(j);
      }else if(['retry','resume'].includes(p.op)){
        check(['暂停','失败','部分完成'].includes(j.status)&&!q.running.has(j.id),'请等待当前步骤结束');
        j.status='等待';j.warnings=[];delete j.error;delete j.incomplete;delete j.selection;delete j.found;q.persist(j);q.pump();
      }else check(false,'操作无效');
      return {status:j.status};
    }
    if(action==='posterCancel'){
      const j=get(p.job);
      if(['等待','运行','暂停'].includes(j.status)){j.status='已取消';q.running.get(j.id)?.abort();q.persist(j)}
      return {status:j.status};
    }
    const f=p.film;validate(f,this.origin);
    if(action==='posterReview'){
      const pair=data.posters(f);
      const records=[];
      for(const side of sides){
        const m=pair[side];
        if(!m.url)continue;
        if(!m.assetId||m.sourceId?.startsWith('upload-')){records.push(await this.existing(f,m));continue}
        const r=this.store.get('poster',m.sourceId);
        check(r?.reviewed&&r.sha===m.assetId&&r.filmKey===identity(f)&&r.credit===m.credit,'海报版本或归属不符',409);
        check(fs.existsSync(path.join(this.store.media,r.sha,'original')),'原始海报缺失，请重新获取');
        if(r.provider!=='manual'){
          const rule=this.c.licenses?.[new URL(r.url).hostname];
          check((this.c.livePreview||(!rule?.previewOnly&&!r.previewOnly))&&rule?.poster&&rule.image&&rule.storage&&rule.license===r.license&&rule.credit===r.credit,'海报授权已变更');
        }
        records.push(r);
      }
      check(distinct(records).length===records.length,'请更换近似重复海报');
      return {ok:true};
    }
    if(action==='posterImport'){
      check(sides.includes(p.side)&&!data.posters(f)[p.side].locked&&p.allowed===true,'请先解锁并确认版权和影片归属');
      const {data:bytes,mime}=p.bytes?{data:Buffer.from(p.bytes,'base64'),mime:p.mime}:await this.download(p.url,false);
      const rec=await this.save(f,{provider:'manual',url:p.bytes?'':p.url,credit:p.credit,license:p.license},bytes,mime);
      return this.selected(f,{[p.side]:rec});
    }
    check(action==='posterSelect','未知操作');
    const j=get(p.job);
    const same=()=>check(this.store.get('poster-latest',f.id)===j.id&&j.version===version(f)&&['成功','部分完成'].includes(j.status),'任务已过期，请重新检索',409);
    same();
    const selection=p.selection||j.selection,records={};
    for(const [side,id] of Object.entries(selection)){
      check(sides.includes(side)&&(!j.side||side===j.side)&&!j.pair[side].locked,'该面受保护');
      const row=j.found.find(x=>x.sourceId===id);check(row,'未知候选');
      records[side]=await this.resolve(f,row);
    }
    const result=await this.selected(f,records);
    same();return result;
  }
}
module.exports={Posters,identity,matches,signature,similarity,distinct,version,score};
