'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {setTimeout:wait}=require('node:timers/promises');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {create}=require('../service.cjs'),cinema=require('../cinema.cjs');
const {signature,similarity,matches,distinct}=require('../posters.cjs');
const data=require('../../../static/js/perception-films-data.js');
const {verify,blank,protect,link}=require('../schema.cjs');
const {render}=require('../render.cjs');
const {processImage}=require('../media.cjs');
const sharp=require('sharp');
const films=require('./film-catalog.json').films;
const film=films[1];
const fake=(back=false)=>sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="520" height="780">
<rect width="520" height="780" fill="${back?'#b87132':'#142638'}"/>
${back?'<path fill="#382116" d="M0 100 L180 530 L520 170 V780 H0Z"/><circle fill="#ece5d5" cx="285" cy="232" r="108"/>':'<circle cx="110" cy="400" r="277" fill="#789ba4"/><rect fill="#203442" x="80" y="155" width="73" height="412"/>'}
<text x="33" y="70" font-family="sans-serif" font-size="28" fill="#fff">TEST / ${back?'BACK':'FRONT'}</text>
<text x="33" y="720" font-family="sans-serif" font-size="44" fill="#fff">FIXTURE ${back?'B':'A'}</text></svg>`)).jpeg().toBuffer();
const apiFilm=f=>({id:+f.tmdbId,original_title:f.originalTitle,original_language:'en',release_date:f.year+'-01-01',credits:{crew:[{job:'Director',name:f.director[0]}]}});
async function fixture(t,options={}){
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'cinema-test-'));
  const [a,b]=await Promise.all([fake(),fake(true)]);
  const hits=[];
  const config={directory,origin:'https://blog.invalid',catalog:require.resolve('./film-catalog.json'),
    images:[],sources:[],tmdb:'fixture',licenses:{'image.tmdb.org':{poster:true,image:true,storage:true,credit:'Test only',license:'synthetic fixture'}},
    async posterRequest(url,hosts,{signal}){
      hits.push(url);
      if(options.delay)await wait(options.delay,null,{signal});
      if(options.fail)throw Object.assign(Error('fixture'),{status:502,remote:options.fail});
      if(options.limited){options.limited--;throw Object.assign(Error('fixture'),{status:502,remote:429})}
      if(url.includes('configuration'))return {value:{images:{secure_base_url:'https://image.tmdb.org/t/p/',poster_sizes:['w154','w780']}}};
      if(url.includes('/movie/')){
        const route=new URL(url).pathname;
        const f=films.find(x=>route.split('/')[3]===x.tmdbId);
        if(route.endsWith('/images'))return {value:{id:+f.tmdbId,posters:['a','a','duplicate','b'].map(v=>({file_path:'/'+v+'.jpg',width:520,height:780,iso_639_1:'en'}))}};
        return {value:{...apiFilm(f),poster_path:'/a.jpg',images:{posters:['a','a','duplicate','b'].slice(0,options.single?3:4).map(v=>({file_path:'/'+v+'.jpg',width:520,height:780,iso_639_1:'en'}))}}};
      }
      return {data:url.endsWith('b.jpg')?b:a,mime:'image/jpeg'};
    }};
  const service=create(config);
  t.after(()=>service.store.db.close());
  const post=(k,p)=>service.perform('poster'+k,p,'tester');
  const start=(f=film,params={})=>post('Start',{films:[f],...params}).then(ids=>ids[0]);
  const done=async job=>{
    for(let i=0;i<260;i++){
      const [s]=await post('Status',{jobs:[job]});
      if(!['等待','运行'].includes(s.status))return s;
      await wait(40);
    }
    throw Error('timeout');
  };
  return {service,post,config,hits,start,done,a,b};
}
test('色彩聚类、对比度、锁与确定性。仅色彩进入公开 HTML',async t=>{
  const {service,a,b}=await fixture(t);
  const doc=blank(film.id);
  for(const bytes of [a,b]){
    const hash=await processImage(service.store.media,bytes,'image/jpeg',true);
    const s={...link(film.id,'https://example.org'),verified:true,rights:{storage:true,image:true},license:'fixture'};
    doc.sources.push(s);
    service.store.set('owner',film.id+'-'+hash,{sourceId:s.id});
    doc.media.push({id:'shot-'+doc.media.length,filmId:film.id,hash,verified:true,spoiler:false,tags:'',caption:'',alt:'',credit:'fixture',sourceId:s.id});
  }
  const stats=await cinema.analyse(doc.media,service.store.media);
  assert.equal(stats.frames,2);assert(stats.palette.length>=2);
  assert.deepEqual(cinema.direct(stats),cinema.direct(await cinema.analyse(doc.media,service.store.media)));
  assert.notDeepEqual(cinema.direct(await cinema.analyse([doc.media[0]],service.store.media)),cinema.direct(await cinema.analyse([doc.media[1]],service.store.media)));
  doc.theme={...cinema.defaults,accent:'#abcaba',background:'#ff0000',textPrimary:'#010101'};
  const guarded=protect(blank(film.id),verify(doc,film.id));
  assert(guarded.themeLocks.accent);
  for(const k of ['textPrimary','textSecondary','textMuted','accent','selection'])for(const bg of ['background','surface'])assert(cinema.contrast(doc.theme[k],doc.theme[bg])>=4.5);
  service.store.save(film.id,0,doc);
  const run=(action,p={})=>service.perform(action,{id:film.id,rev:1,...p},'tester');
  const candidate=await run('direction');assert.equal(candidate.candidate.theme.accent,doc.theme.accent);
  await run('decideDirection',{key:candidate.key,accept:false});
  const {key}=await run('direction');await run('decideDirection',{key,accept:true});
  assert.equal(service.store.draft(film.id).rev,2);
  await assert.rejects(run('decideDirection',{key,accept:true}),/冲突/);
  const html=render(doc,film,{});assert(!/themeLocks|autoTheme|test-secret/.test(html));assert(html.includes('--fj-background'));
  assert.throws(()=>verify({...doc,theme:{accent:'red;display:none'}},film.id));
});
test('去重对镜像、色变、翻译文字、裁剪和分辨率不敏感，保留不同构图',async()=>{
  const a=await fake(),b=await fake(true),ref={sig:await signature(a)};
  for(const bytes of [await sharp(a).flop().jpeg().toBuffer(),await sharp(a).resize(200).toBuffer(),await sharp(a).modulate({brightness:1.2,saturation:.1}).toBuffer(),await sharp(a).extract({left:52,top:78,width:416,height:624}).toBuffer(),await sharp(a).composite([{input:Buffer.from('<svg width="520" height="110"><rect width="520" height="110" fill="#000"/><text x="55" y="65" fill="white" font-size="48">翻译</text></svg>'),gravity:'south'}]).toBuffer()]){
    const score=similarity(ref,{sig:await signature(bytes)});assert(score>=.84,String(score));
  }
  assert(similarity(ref,{sig:await signature(b)})<.84);
  assert.equal(distinct([{path:'a'},{path:'a'}]).length,1);
  assert.equal(distinct([{file:'a'},{file:'a'}]).length,1);
});
test('五片身份核对、剧集、重拍版与同名异片拦截，迁移幂等',()=>{
  for(const f of films){
    const raw=apiFilm(f);assert(matches(f,raw));assert(!matches(f,{...raw,id:0}));assert(!matches({...f,kind:'series'},raw));
    assert(!matches(f,{...raw,release_date:'1963-01-01'}));assert(!matches({...f,director:['Someone else']},raw));
  }
  const one=data.normalizeFilm({...film,cover:'/media/a.jpg',backCover:'/media/b.jpg'});
  assert(one.visual.posters.front.locked&&one.visual.posters.back.locked);assert.deepEqual(data.normalizeFilm(one),one);
  assert(data.posterError({...one.visual.posters,back:one.visual.posters.front}));
});
test('独立任务、两面分配、授权、缓存、失效版本、发布检查',async t=>{
  const {start,done,post,hits,service,config}=await fixture(t);
  const job=await start(),r=await done(job);
  assert.equal(r.status,'成功',r.progress);assert.equal(r.candidates.length,2);assert.notEqual(r.selection.front,r.selection.back);
  assert(!hits.some(x=>x.includes('w780')));
  const selected=await post('Select',{job,film});assert.equal(hits.filter(x=>x.includes('w780')).length,2);
  const pair=data.posters(film);
  for(const k of ['front','back']){
    const {assetId,sourceId,credit}=selected[k];Object.assign(pair[k],{assetId,sourceId,credit,url:'/media/'+assetId+'.webp',reviewed:true});
  }
  const current={...film,visual:{posters:pair}};
  assert((await post('Review',{film:current})).ok);
  const before=hits.length;await post('Select',{job,film});assert.equal(hits.length,before);
  const dir=path.join(service.store.media,selected.back.assetId);
  fs.unlinkSync(path.join(dir,'poster.webp'));
  await post('Select',{job,film});assert.equal(hits.length,before);
  fs.unlinkSync(path.join(dir,'original'));
  await assert.rejects(post('Review',{film:current}),/缺失/);
  await post('Select',{job,film});assert.equal(hits.length,before+1);
  await assert.rejects(post('Select',{job,film:current}),/过期/);
  const prior=hits.length;
  const one=await start(current,{side:'back'});assert.equal((await done(one)).candidates.length,1);
  assert.deepEqual(hits.slice(prior).filter(s=>s.includes('/movie/')).map(s=>new URL(s).pathname),['/3/movie/'+film.tmdbId+'/images']);
  const bad={...current,id:'other'};
  await assert.rejects(post('Review',{film:bad}),/归属/);
  assert.equal(service.store.draft(film.id).rev,0);
  config.licenses={};await assert.rejects(post('Review',{film:current}),/授权/);
  assert.equal((await done(await start())).candidates.length,0);
});
test('单张可用时只分配正面，默认并发二，取消和重试',async t=>{
  const {start,post,done,service}=await fixture(t,{single:true,limited:1});
  const id=await start(),s=await done(id);
  assert.equal(s.status,'部分完成');assert(s.selection.front);assert(!s.selection.back);
  const jobs=await post('Start',{films});
  assert.equal(service.queue.running.size,2);
  await Promise.all(jobs.map(job=>post('Cancel',{job})));
  await wait(80);
  assert((await post('Status',{jobs})).every(x=>x.status==='已取消'));
});
test('失联与无凭证降级。手动导入拒绝未授权、无效图片与锁定面',async t=>{
  const {a,start,post,done,config}=await fixture(t,{fail:403});
  assert.equal((await done(await start())).status,'失败');
  config.tmdb=null;
  assert.match((await done(await start())).progress,/凭证/);
  const p={film,side:'front',bytes:a.toString('base64'),mime:'image/jpeg',credit:'Test',license:'synthetic'};
  await assert.rejects(post('Import',p),/解锁/);
  const saved=await post('Import',{...p,allowed:true});assert(saved.front.assetId);
  await assert.rejects(post('Import',{...p,allowed:true,film:{...film,cover:'/media/old.jpg'}}),/解锁/);
  await assert.rejects(post('Import',{...p,allowed:true,bytes:'AAAA'}));
});

test('五部电影批量补全，不改变手动正面或已锁定背面',async t=>{
  const {post,done,service}=await fixture(t);
  const originals=films.map(f=>({...f,cover:'/media/legacy.webp'}));
  originals[4].visual={posters:data.posters({...originals[4],backCover:'/media/existing.webp'})};
  const jobs=await post('Start',{films:originals});
  const states=await Promise.all(jobs.map(done));
  assert.equal(states.length,5);
  for(const [i,state] of states.entries()){
    if(i===4){assert.equal(state.status,'失败');assert.match(state.progress,/锁定|已有/);continue}
    assert.deepEqual(Object.keys(state.selection),['back']);
    const pair=await post('Select',{film:originals[i],job:state.id});
    assert(!pair.front && pair.back.assetId);
    assert.equal(service.store.get('poster',pair.back.sourceId).filmId,originals[i].id);
  }
});
