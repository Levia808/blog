'use strict';
const fs = require('node:fs'), path = require('node:path'), sharp = require('sharp');
const colors = {
  background:'#10161a', surface:'#171f24', textPrimary:'#e5eaed', textSecondary:'#b3c0c8',
  textMuted:'#93a4ad', accent:'#afcada', divider:'#37434b', selection:'#c3d5de',
};
const presets = ['cinema','monument','asymmetric','photo','split'];
const defaults = { ...colors, heroTemplate:'cinema' };
const keys = Object.keys(defaults);
const schema = {
  type:'object',additionalProperties:false,
  properties:{
    ...Object.fromEntries(Object.keys(colors).map(k=>[k,{type:'string',pattern:'^#[a-fA-F0-9]{6}$'}])),
    heroTemplate:{enum:presets},
  },
};
const hex = rgb => '#' + rgb.map(n=>Math.round(Math.min(255,Math.max(0,n))).toString(16).padStart(2,'0')).join('');
const rgb = s=>s.slice(1).match(/../g).map(h=>parseInt(h,16));
const luma = a=>a[0]*.2126+a[1]*.7152+a[2]*.0722;
const lum = a=>luma(rgb(a).map(n=>n<=10?n/3294.6:((n/255+.055)/1.055)**2.4));
const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
function constrain(theme) {
  const t={...defaults,...theme};
  for (const key of Object.keys(colors)) {
    const c=rgb(t[key]), y=luma(c), dark=['background','surface'].includes(key);
    const v=Math.min(dark?42:key==='divider'?104:246,y);
    const scale=Math.min(1,(dark?15:key==='accent'?62:38)/Math.max(1,Math.max(...c)-Math.min(...c)));
    let mixed=c.map(n=>v+(n-y)*scale);
    if (!dark && key!=='divider') {
      while (Math.min(contrast(hex(mixed),t.background),contrast(hex(mixed),t.surface))<4.5)
        mixed=mixed.map(n=>n+5);
    }
    t[key]=hex(mixed);
  }
  return t;
}
// Quantise equally sized frames. Ignore near-black bars and isolated saturated objects.
async function analyse(media,dir) {
  const bins=new Map();
  let count=0, dark=0, warmth=0, saturation=0, light=0, frames=0, landscape=0;
  for(const m of media.filter(x=>!x.spoiler).slice(0,10)) {
    const folder=path.join(dir,m.hash);
    if (!fs.existsSync(path.join(folder,'info.json'))) continue;
    const info=JSON.parse(fs.readFileSync(path.join(folder,'info.json')));
    const file=path.join(folder,info.widths[0]+'.webp');
    if (!fs.existsSync(file)) continue;
    const data=await sharp(file).removeAlpha().toColourspace('srgb').resize(48,32,{fit:'fill'}).raw().toBuffer();
    frames++;
    if (info.width/info.height>1.65) landscape++;
    for(let i=0;i<data.length;i+=3) {
      const c=[data[i],data[i+1],data[i+2]], y=luma(c), s=Math.max(...c)-Math.min(...c);
      count++; light+=y; saturation+=s;
      if(y<70) dark++;
      if(y<14||y>238||s>103) continue;
      warmth+=c[0]-c[2];
      const k=c.map(n=>n>>5).join('');
      const b=bins.get(k)||{sum:[0,0,0],n:0};
      b.n++; c.forEach((n,j)=>b.sum[j]+=n); bins.set(k,b);
    }
  }
  const clusters=[...bins.values()].sort((a,b)=>b.n-a.n).slice(0,8).map(b=>({rgb:b.sum.map(v=>v/b.n),weight:b.n}));
  const frac=n=>+(n/(count||1)).toFixed(3);
  return {frames,light:frac(light),dark:frac(dark),saturation:frac(saturation),warmth:frac(warmth),landscape,
    palette:clusters.map(b=>({color:hex(b.rgb),weight:frac(b.weight)}))};
}
function direct(stats,advice={}) {
  const {frames,light,dark,saturation,warmth,palette,landscape}=stats;
  const best=palette.slice().sort((a,b)=> {
    const score=p=>p.weight**.6*(Math.max(...rgb(p.color))-Math.min(...rgb(p.color)));
    return score(b)-score(a);
  })[0];
  const tint=best ? rgb(best.color) : rgb(colors.accent);
  const shift=frames ? Math.min(10,Math.max(-10,warmth*.6)) : -5;
  const vector=tint.map((v,i)=>(v-luma(tint))*.46+[shift,0,-shift][i]);
  const tone=(v,strength)=>hex(vector.map(n=>v+n*strength));
  const heroTemplate=presets.includes(advice.preset)?advice.preset:!frames?'cinema':dark>.58?'photo':landscape<frames/2?'asymmetric':light>145?'monument':saturation<9?'split':'cinema';
  const y=13+Math.min(10,light*.055);
  const accent=/^#[a-f\d]{6}$/i.test(advice.accent)?advice.accent:tone(185,2.3);
  return constrain(frames ? {background:tone(y,.7),surface:tone(y+8,.83),textPrimary:tone(231,.35),
    textSecondary:tone(191,.75),textMuted:tone(154,.86),divider:tone(62,.8),accent,selection:tone(208,1.05),heroTemplate}
    :{...defaults,heroTemplate});
}
function apply(doc,auto,scope='all') {
  const hero=doc.blocks.find(b=>b.type==='hero');
  const t=constrain({...doc.theme,heroTemplate:doc.theme?.heroTemplate||hero?.layout.preset||defaults.heroTemplate});
  doc.autoTheme={...doc.autoTheme};
  for(const key of keys){
    if(scope==='hero' && key!=='heroTemplate'||scope==='colors' && key==='heroTemplate') continue;
    doc.autoTheme[key]=auto[key];
    if(doc.themeLocks?.[key]||key==='heroTemplate'&&(hero?.locks.layout||hero?.locks.all)) continue;
    t[key]=auto[key];
  }
  doc.theme=t;
  return doc;
}
module.exports={defaults,colors,keys,schema,presets,constrain,analyse,direct,apply,contrast};
