// Local demo ONLY. No production credentials or application login. Node >=22.13.
const http=require('node:http');
const {DatabaseSync}=require('node:sqlite');
const {randomUUID}=require('node:crypto');
const path=require('node:path');
const os=require('node:os');
const fs=require('node:fs');
const dir=path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(),'.local/state'),'levia-blog');
fs.mkdirSync(dir,{recursive:true,mode:0o700});
const db=new DatabaseSync(path.join(dir,'preview-notes.sqlite'));
db.exec('create table if not exists notes(id text primary key,page text not null,stamp text not null,body text not null)');
const list=db.prepare('select body from notes where page=? order by rowid');
const add=db.prepare('insert into notes values(?,?,?,?)');
const edit=db.prepare('update notes set stamp=?,body=? where id=? and page=? and stamp=?');
const remove=db.prepare('delete from notes where id=? and page=? and stamp=?');
const between=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
function valid(v){
  return typeof v?.message==='string' && v.message.trim() && Array.from(v.message.replaceAll('\n','')).length<=200 && v.message.split('\n').length<=12 &&
    (v.font_id===undefined || ['guanxu','xihuan','bangbang','xiaoya','zhangqingping','woyiqingchen'].includes(v.font_id)) &&
    (v.font_scale===undefined || (Number.isInteger(v.font_scale) && between(v.font_scale,60,150))) &&
    typeof v.signature==='string' && v.signature.length<=14 && typeof v.cat==='boolean' &&
    typeof v.color==='string' && /^#[\da-f]{6}$/i.test(v.color) &&
    between(v.size,48,100) && between(v.angle,-18,18) && between(v.x_ratio,0,1) && between(v.y_px,0,1e7) &&
    (v.anchor_key===null || (typeof v.anchor_key==='string' && v.anchor_key.length<=256 &&
      between(v.anchor_x,0,1) && between(v.anchor_y,0,1)));
}
http.createServer(async(req,res)=>{
  const send=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data))};
  const origin=req.headers.origin;
  if(req.headers.host!=='127.0.0.1:1451'||!['http://127.0.0.1:1450','http://localhost:1450'].includes(origin))return send(403,null);
  res.setHeader('Access-Control-Allow-Origin',origin);
  res.setHeader('Access-Control-Allow-Headers','Content-Type');
  res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');
  if(req.method==='OPTIONS')return send(204,null);
  try{
    const url=new URL(req.url,origin),page=url.searchParams.get('page');
    if(url.pathname!=='/notes'||!page?.startsWith('/')||page.length>2048)return send(400,null);
    if(req.method==='GET')return send(200,list.all(page).map(r=>JSON.parse(r.body)));
    if(req.method!=='POST'||req.headers['content-type']!=='application/json')return send(405,null);
    let body='';
    req.setEncoding('utf8');
    for await(const part of req){body+=part;if(body.length>8192)return send(413,null)}
    const {id,updated_at,values}=JSON.parse(body);
    if(values===null && id){
      return send(remove.run(id,page,updated_at).changes?200:409,null);
    }
    if(!valid(values))return send(400,null);
    const row={font_id:'guanxu',font_scale:100,...values,id:id||randomUUID(),page_path:page,updated_at:randomUUID()};
    const data=JSON.stringify(row);
    if(id){
      if(!edit.run(row.updated_at,data,id,page,updated_at).changes)return send(409,null);
    }else add.run(row.id,page,row.updated_at,data);
    send(200,row);
  }catch{send(400,null)}
}).listen(1451,'127.0.0.1',()=>console.log('Local preview notes ready on 127.0.0.1:1451'));
