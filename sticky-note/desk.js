'use strict';
// x 和 y 表示纸张中心在视口中的比例。position 改为 'page' 时，y 为距文档顶部的像素数。
const defaults = {
  message: '嗨，路过的你！\n今天也要开心呀',
  signature: 'Levia',
  font_id: 'guanxu', font_scale:100,
  cat: true,
  color: '#ffeb80',
  position:'fixed', x:.5, y:.465, angle:-6, size:100
};
const colors = [
  ['柠檬黄',defaults.color],['樱花粉','#ffb9c9'],['薄荷绿','#b6e6c4'],
  ['晴空蓝','#b3dcff'],['香芋紫','#d4c1f6'],['米白色','#fff7e4']
];
const find = selector => document.querySelector(selector);
const bin=find('#bin'), hint=find('#hint'), palette=find('#palette');
bin.insertAdjacentHTML('afterbegin',window.stickyBinIcon);
const dialog=find('dialog'), form=find('form'), fields=form.elements;
let design={...defaults};
function showHint() {
  const size=Math.min(365*design.size/100,innerWidth*.79,innerHeight*.56);
  const small=innerWidth<=760;
  hint.style.left=(innerWidth/2+(small ? -45 : size*.58))+'px';
  hint.style.top=(innerHeight*defaults.y+size*(small ? .53 : .31))+'px';
  hint.hidden=innerHeight<560 || (!small && innerWidth< size*1.16+465);
}
function onState(state) {
  const gone=state==='discarded';
  bin.classList.toggle('full',gone);
  find('#empty').hidden=!gone;
  if(state==='held' || gone) hint.hidden=true;
  hint.querySelector('span').textContent=state==='peeling'?'继续往上拉':'从底边向上撕';
  if(gone) {
    find('#undo').focus({preventScroll:true});
    find('#status').textContent='便签已丢弃，可撤销';
  } else find('#status').textContent=state==='held'?'已撕下，松手粘贴':state==='peeling'?'继续往上拉':'已贴好';
}
const note=createStickyNote({...design,bin,onState});
function paletteState() {
  for(const b of palette.children) b.setAttribute('aria-pressed',b.value===design.color);
  bin.style.setProperty('--scrap',design.color);
}
for(const [name,tone] of colors) {
  const b=document.createElement('button');
  b.type='button';
  b.title=name;
  b.setAttribute('aria-label',name);
  b.value=tone;
  b.style.setProperty('--tone',tone);
  b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>';
  b.onclick=()=>{
    design.color=tone;
    paletteState();
    note.update(design);
  };
  palette.append(b);
}
paletteState();
showHint();
window.addEventListener('resize',()=>{if(!hint.hidden)showHint()});
find('#reset').onclick=()=>{
  design={...defaults};
  note.update(design,true);
  paletteState();
  showHint();
};
find('#undo').onclick=note.restore;
function readSliders() {
  form.style.setProperty('--editing-size',21*fields.font_scale.value/100+'px');
  for(const key of ['font_scale','size','angle']) fields[key].nextElementSibling.value=fields[key].value+(key==='angle'?'°':'%');
}
find('#edit').onclick=()=>{
  for(const key of ['message','signature','font_scale','size','angle']) fields[key].value=design[key];
  setStickyFontPicker(form,design.font_id);
  fields.cat.checked=design.cat;
  fields.message.setCustomValidity('');
  readSliders();
  dialog.showModal();
};
dialog.oncancel=()=>note.update(design);
form.oninput=e=>{
  if(['font_id','font_scale'].includes(e.target.name))note.update({font_id:fields.font_id.value,font_scale:+fields.font_scale.value});
  readSliders();
  const message=fields.message.value;
  fields.message.setCustomValidity(!message.trim()?'请写下留言':message.split('\n').length>5?'最多可写五行':'');
};
find('#cancel').onclick=()=>{note.update(design);dialog.close()};
form.onsubmit=e=>{
  e.preventDefault();
  Object.assign(design,{
    message:fields.message.value.trim(),signature:fields.signature.value.trim(),
    font_id:fields.font_id.value,font_scale:+fields.font_scale.value,angle:+fields.angle.value,size:+fields.size.value,cat:fields.cat.checked
  });
  note.update(design);
  dialog.close();
  hint.hidden=true;
};
