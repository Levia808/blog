// Shared with Moments only at the presentation layer. Never enqueue a public post here.
function habitTimeline({dateKey, midnight, arrive, reset, checkins, closeQuick}) {
  const $ = id => document.getElementById(id);
  const form = $('note-form'), input = $('note-input'), text = $('note-text'), error = $('note-error');
  const feed = $('day-feed'), preview = $('note-previews'), photo = $('note-photo');
  const dialog = $('note-dialog'), submit = $('note-submit');
  const tools = form.querySelector('.note-tools');
  const drafts = new Map(), urls = new Map();
  const time = new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const bucket = () => window.blogSupabase.storage.from('habit-photos');
  let owner, date, active, daily = false, generation = 0;
  const release = draft => draft.files.forEach(item => URL.revokeObjectURL(item.url));

  const {morph,dismiss,expand} = window.createComposerDialog(dialog,form,text,open=>{
    if (active && owner) expand(open);
  },closeQuick);
  $('note-open').onclick = () => expand(true);
  $('note-close').onclick = () => expand(false);
  text.onkeydown = event => {
    if (event.key!=='Enter' || event.isComposing || event.keyCode===229) return;
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    if (!submit.disabled) form.requestSubmit();
  };

  function clearFeed() {
    generation++;
    closeDetail(true);
    photo.close();
    photo.querySelector('img').removeAttribute('src');
    feed.replaceChildren();
    delete feed.dataset.ready;
    urls.forEach(promise => promise.then(url=>URL.revokeObjectURL(url),()=>{}));
    urls.clear();
  }
  function clear() {
    dismiss();
    daily = false;
    clearFeed();
    drafts.forEach(release);
    drafts.clear();
    active = date = owner = null;
    form.reset();
    form.removeAttribute('aria-busy');
    preview.replaceChildren();
    error.hidden = true;
    $('quick-includes').textContent = '';
    error.textContent = $('note-date').textContent = $('note-target').textContent = '';
  }
  function updateSubmit() {
    const n = active.files.length;
    const description = [text.value.trim() && 'text', n && (n===1 ? '1 photo' : n+' photos')].filter(Boolean);
    $('quick-includes').textContent = description.length ? 'With '+description.join(' + ') : '';
    submit.disabled = !!active.saving || (!active.files.length && !text.value.trim());
    submit.querySelector('span').textContent = active.saving ? '保存中…' : '保存';
  }
  function compose() {
    text.value = active.text;
    preview.innerHTML = MomentContent.previews(active.files);
    error.textContent = active.error || '';
    error.hidden = !active.error;
    form.setAttribute('aria-busy',String(!!active.saving));
    form.querySelectorAll('textarea,button:not(#note-close),input').forEach(el => el.disabled = !!active.saving);
    updateSubmit();
  }
  function show(day,id) {
    if (!id) return;
    const target = day || midnight(new Date());
    const key = dateKey(target);
    if (date && dateKey(date)===key && owner===id && daily===!!day) {
      if (daily) syncCheckins();
      return;
    }
    if (daily && !day) clearFeed();
    daily = !!day;
    owner = id;
    date = target;
    $('note-date').textContent = key;
    $('note-target').textContent = (key===dateKey(new Date()) ? '今天 · ' : '') + key;
    active = drafts.get(key) || {text:'',files:[]};
    compose();
    if (daily) refresh();
  }
  function changed() {
    preview.getAnimations().forEach(animation=>animation.cancel());
    active.text = text.value;
    updateSubmit();
    error.hidden = true;
    active.error = '';
    active.id = null;
    if (active.files.length || active.text) drafts.set(dateKey(date),active);
    else drafts.delete(dateKey(date));
  }
  text.oninput = changed;
  input.oncancel = () => text.focus({preventScroll:true});
  $('note-pick').onclick = () => input.click();
  input.onchange = () => {
    if (!active || !owner) { input.value = ''; return; }
    let overflow = false;
    MomentContent.selectFiles(input,error,(file,type) => {
      if (active.files.length>=9) { overflow=true; return; }
      active.files.push({file,type,url:URL.createObjectURL(file)});
    },true);
    input.value = '';
    const rejected = !error.hidden;
    changed();
    active.error = overflow ? '每次最多添加 9 张图片。' : rejected ? '请选择支持的图片，单张不超过 25 MiB。' : '';
    compose();
  };
  preview.onclick = event => {
    const button = event.target.closest('[data-remove-media]');
    if (!button || active.saving) return;
    const [item] = active.files.splice(+button.dataset.removeMedia,1);
    URL.revokeObjectURL(item.url);
    changed();
    compose();
  };

  async function upload(draft,current) {
    for (const item of draft.files) {
      if (item.path) continue;
      const pair = await window.Admin.compressImage(item.file);
      if (!current()) return;
      const image = pair.original || pair;
      const type = window.Admin.publicMediaType(image);
      const path = owner+'/'+crypto.randomUUID()+'.'+type.split('/')[1];
      const result = await bucket().upload(path,image,{contentType:type,cacheControl:'0',upsert:false});
      if (!current()) return;
      if (result.error) throw result.error;
      item.path = path;
    }
  }

  async function withDraft(record) {
    if (!active || active.saving || !owner) return;
    const draft = active, uid = owner, key = dateKey(date);
    if (!draft.text.trim() && !draft.files.length) return record();
    const current = () => owner===uid && drafts.get(key)===draft;
    draft.saving = true;
    draft.error = '';
    compose();
    try {
      await upload(draft,current);
      if (!current()) return;
      const saved = await record({content:draft.text.trim(),media:draft.files.map(f=>f.path)});
      if (!saved || !current()) return;
      drafts.delete(key);
      release(draft);
      if (active===draft) {
        const before = tools.offsetTop;
        active = {text:'',files:[]};
        compose();
        const gap = before-tools.offsetTop;
        if (dialog.open && gap>0 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          preview.animate([{height:gap+'px'},{height:'0px'}],{duration:300,easing:'cubic-bezier(.2,.8,.2,1)'});
        }
      }
      return true;
    } catch (e) {
      if (!current()) return;
      if (e?.code==='42501') return reset();
      draft.error = '附件未能保存，已保留草稿。请重试。';
    } finally {
      draft.saving = false;
      if (active===draft) compose();
    }
  }

  // Remove private objects only after the journal revision that drops them is confirmed.
  function cleanupRemoved(before,after) {
    function paths(rows) {
      return rows.flatMap(h=>Object.values(h.times || {}).flatMap(day=>day.flatMap(t=>t?.media || [])));
    }
    const previous = paths(before);
    if (!previous.length) return;
    const kept = new Set(paths(after));
    const removed = previous.filter(path=>path.startsWith(owner+'/') && !kept.has(path));
    if (!removed.length) return;
    const uid = owner;
    bucket().remove(removed).then(({error})=>{if (error) throw error;}).catch(()=>{
      if (uid===owner) $('habit-status').textContent='打卡已删除，但部分私密图片清理失败。';
    });
  }

  form.onsubmit = async event => {
    event.preventDefault();
    if (!active || active.saving || !owner) return;
    const draft = active, key = dateKey(date), uid = owner;
    if (!draft.text.trim() && !draft.files.length) {
      draft.error = '写点文字或添加图片后再保存。';
      return compose();
    }
    draft.saving = true;
    draft.error = '';
    compose();
    const current = () => uid===owner && drafts.get(key)===draft;
    try {
      if (!draft.id) {
        const now = new Date();
        draft.id = crypto.randomUUID();
        draft.time = new Date(date.getFullYear(),date.getMonth(),date.getDate(),now.getHours(),now.getMinutes(),now.getSeconds(),now.getMilliseconds()).toISOString();
      }
      await upload(draft,current);
      if (!current()) return;
      const result = await window.blogSupabase.rpc('habit_add_note',{
        p_id:draft.id,p_time:draft.time,p_text:draft.text.trim(),p_photos:draft.files.map(item=>item.path)
      });
      if (!current()) return;
      if (result.error) throw result.error;
      release(draft);
      drafts.delete(key);
      if (active===draft) {
        // Retain the preview's height until the panel folds back into the button.
        if (dialog.open) morph.style.height = morph.offsetHeight+'px';
        active = {text:'',files:[]};
        compose();
        if (dialog.open) expand(false);
        if (daily) refresh(draft.id);
      }
    } catch (e) {
      if (!current()) return;
      if (e?.code==='42501') return reset();
      draft.saving = false;
      draft.error = '未能确认保存，草稿已保留。请重试。';
      if (active===draft) compose();
    }
  };

  function imageButton(url) {
    const button = document.createElement('button');
    button.type='button';
    const image = document.createElement('img');
    image.alt = '查看图片';
    image.loading = url.startsWith('blob:') ? 'eager' : 'lazy';
    image.src = url;
    image.onerror = () => {
      const link = document.createElement('a');
      link.href = url;
      link.download = 'photo';
      link.textContent = '下载原图';
      button.replaceWith(link);
    };
    button.append(image);
    button.onclick = () => {
      photo.querySelector('img').src = url;
      photo.showModal();
    };
    return button;
  }
  photo.onclick = () => photo.close();
  photo.onclose = () => { if (!photo.open) photo.querySelector('img').removeAttribute('src'); };

  async function attachment(slot,entry,src,request,thumbnail=false) {
    try {
      let url;
      if (entry.source!=='moment') {
        if (!urls.has(src)) {
          urls.set(src,bucket().download(src).then(({data,error})=>{
            if (error) throw error;
            return URL.createObjectURL(data);
          }));
        }
        url = await urls.get(src);
        if (request!==generation || !slot.isConnected) return;
      } else {
        const media = MomentContent.mediaForDisplay(src,entry.visibility==='public');
        const link = new URL(media.full,location.href);
        if (link.protocol!=='https:' && link.origin!==location.origin) throw Error();
        if (/\.(mp4|webm|mov|ogg|m4v)$/i.test(link.pathname)) {
          if (thumbnail && !media.poster) { slot.textContent='视频'; return; }
          if (!thumbnail) {
            const video = document.createElement('video');
            video.controls=true;
            video.preload='metadata';
            video.src=link.href;
            if (media.poster) video.poster=media.poster;
            slot.append(video);
            return;
          }
          url = media.poster;
        } else url = thumbnail && media.preview || link.href;
      }
      if (thumbnail) {
        const image = new Image();
        image.alt='';
        image.loading='lazy';
        image.onerror=()=>{slot.textContent='查看附件';};
        image.src=url;
        slot.append(image);
      } else slot.append(imageButton(url));
    } catch {
      if (request===generation) {
        urls.delete(src);
        slot.textContent='图片加载失败';
      }
    }
  }

  const detail = $('entry-dialog'), detailMedia = detail.querySelector('.note-media');
  const detailText = detail.querySelector('.note-content');
  const remove = $('entry-delete');
  const entryError = $('entry-error'), close = $('entry-close');
  let detailVersion = 0, selectedEntry;

  let deleteTimer, armedAt;
  function setConfirmation(armed, busy=false) {
    clearTimeout(deleteTimer);
    remove.toggleAttribute('data-armed',armed);
    remove.querySelector('span').textContent = busy ? 'Deleting…' : armed ? 'Confirm delete' : 'Delete';
    remove.disabled = close.disabled = busy;
    entryError.textContent = '';
    if (armed && !busy) {
      armedAt = performance.now();
      deleteTimer = setTimeout(()=>setConfirmation(false),5000);
    }
  }
  remove.onkeydown = event => {
    if (event.repeat && event.key==='Enter') event.preventDefault();
  };
  remove.onclick = async () => {
    const entry = selectedEntry, request = generation;
    if (!entry || remove.disabled || !detail.classList.contains('expanded')) return;
    if (!remove.hasAttribute('data-armed')) return setConfirmation(true);
    // Ignore a double tap while the same button is changing its label.
    if (performance.now()-armedAt < 300) return;
    setConfirmation(true,true);
    try {
      if (entry.source==='note') {
        const result = await window.blogSupabase.rpc('habit_remove_note',{p_id:entry.id});
        if (request!==generation) return;
        if (result.error?.code==='42501' || result.status===401) return reset();
        if (result.error) throw result.error;
        if (result.data?.length) {
          // The note is already gone even if private storage cleanup fails.
          try {
            const deletion = await bucket().remove(result.data);
            if (deletion.error) throw deletion.error;
          } catch {
            if (request===generation) $('habit-status').textContent='记录已删除，但部分私密图片清理失败。';
          }
        }
      } else if (!await entry.undo()) {
        throw Error();
      }
      if (request===generation) closeDetail(false,entry.source==='note');
    } catch {
      if (request!==generation) return;
      setConfirmation(false);
      entryError.textContent = entry.undo && $('habit-status').textContent || '无法确认删除结果，请刷新后查看。';
      remove.focus({preventScroll:true});
    }
  };
  function closeDetail(immediate=false, reload=false) {
    const version = ++detailVersion;
    detail.classList.toggle('closing',!immediate);
    detail.classList.remove('expanded');
    const finish = () => {
      if (version!==detailVersion) return;
      selectedEntry = null;
      detail.close();
      setConfirmation(false);
      remove.hidden = true;
      detail.classList.remove('closing');
      detailMedia.replaceChildren();
      detailText.replaceChildren();
      $('entry-title').textContent = $('entry-time').textContent = '';
      $('entry-time').removeAttribute('datetime');
      if (reload) refresh();
    };
    const flight = !immediate && detail.getAnimations().find(a=>a.transitionProperty==='transform');
    if (flight) flight.finished.then(finish,finish);
    else finish();
  }
  function openDetail(button,entry) {
    ++detailVersion;
    selectedEntry = (entry.source==='note' || entry.undo) ? entry : null;
    remove.hidden = !selectedEntry;
    setConfirmation(false);
    const from = button.getBoundingClientRect();
    $('entry-title').textContent=entry.name || '';
    $('entry-time').dateTime=entry.created_at;
    const stamp = new Date(entry.created_at);
    $('entry-time').textContent=dateKey(stamp)+' · '+time.format(stamp);
    detailText.innerHTML=entry.content ? MomentContent.renderMarkdown(entry.content) : '';
    detailMedia.replaceChildren();
    const thumb = button.querySelector('img');
    for (const src of entry.media || []) {
      const slot = document.createElement('div');
      if (entry.media.length===1 && thumb?.naturalWidth) {
        slot.style.aspectRatio = thumb.naturalWidth+' / '+thumb.naturalHeight;
      }
      detailMedia.append(slot);
      attachment(slot,entry,src,generation);
    }
    detail.showModal();
    detail.scrollTop = 0;
    detail.style.setProperty('--origin-x',from.left+from.width/2-innerWidth/2+'px');
    detail.style.setProperty('--origin-y',from.top+from.height/2-innerHeight/2+'px');
    const scale = Math.min(.78,from.width/detail.offsetWidth,from.height/detail.offsetHeight);
    detail.style.setProperty('--origin-scale',Math.max(.28,scale));
    detail.getBoundingClientRect();
    detail.classList.add('expanded');
  }
  close.onclick=()=>closeDetail();
  detail.oncancel=event=>{
    event.preventDefault();
    if (remove.disabled) return;
    if (!remove.hasAttribute('data-armed')) return closeDetail();
    setConfirmation(false);
    remove.focus({preventScroll:true});
  };
  detail.onclick=event=>{
    if (remove.disabled || remove.contains(event.target)) return;
    if (remove.hasAttribute('data-armed')) setConfirmation(false);
    if (event.target!==detail) return;
    const rect=detail.getBoundingClientRect();
    if (event.clientX>=rect.left && event.clientX<=rect.right && event.clientY>=rect.top && event.clientY<=rect.bottom) return;
    if (detail.classList.contains('expanded')) closeDetail();
    else { ++detailVersion; detail.classList.replace('closing','expanded'); }
  };

  function row(entry,request) {
    const item = document.createElement('article');
    const privateNote = entry.source==='note';
    item.innerHTML = '<header><time></time><span></span></header><button type="button" class="entry-preview" aria-haspopup="dialog" aria-controls="entry-dialog"></button>';
    if (entry.id) item.dataset.entry = entry.id;
    const clock = item.querySelector('time'), open = item.querySelector('.entry-preview');
    clock.dateTime = entry.created_at;
    clock.textContent = time.format(new Date(entry.created_at));
    item.querySelector('header span').textContent = entry.name ? 'Check-in' : privateNote ? '私密记录' : '动态';
    if (entry.name) {
      item.dataset.checkin = '';
      const title = document.createElement('strong');
      title.textContent=entry.name;
      open.append(title);
    }
    if (entry.content) {
      const copy = document.createElement('span');
      copy.className='note-content';
      const content=document.createElement('div');
      content.innerHTML=MomentContent.renderMarkdown(entry.content);
      copy.textContent=Array.from(content.children,p=>p.textContent).join(' ');
      open.append(copy);
    }
    if (entry.media?.length) {
      const thumb=document.createElement('span');
      thumb.className='note-media';
      if (entry.media.length>1) thumb.dataset.more='+'+(entry.media.length-1);
      open.append(thumb);
      attachment(thumb,entry,entry.media[0],request,true);
    }
    open.setAttribute('aria-label','查看 '+clock.textContent+' 的'+(entry.name || (privateNote ? '私密记录' : '动态'))+'详情');
    open.onclick=()=>openDetail(open,entry);
    return item;
  }
  // Keep the downloaded photos and any playing videos mounted when a check-in changes.
  function syncCheckins() {
    if (!feed.dataset.ready) return;
    feed.querySelectorAll('[data-checkin]').forEach(el=>el.remove());
    if (!feed.children.length) feed.textContent = '';
    let after = feed.firstElementChild;
    for (const entry of checkins(dateKey(date))) {
      const stamp=entry.stamp;
      const item=row({...entry,source:'checkin',created_at:stamp},generation);
      while (after && Date.parse(after.querySelector('time').dateTime)<=Date.parse(stamp)) after = after.nextElementSibling;
      feed.insertBefore(item,after);
    }
    if (!feed.children.length) feed.textContent='这一天还没有记录。';
  }
  async function refresh(focusId) {
    if (!date || !owner) return;
    clearFeed();
    const request = generation;
    feed.textContent='正在读取…';
    try {
      const result = await window.blogSupabase.rpc('habit_day',{
        p_from:date.toISOString(),p_to:midnight(date,1).toISOString()
      });
      if (request!==generation) return;
      if (result.error?.code==='42501' || result.status===401) return reset();
      if (result.error) throw result.error;
      feed.replaceChildren(...result.data.map(entry=>row(entry,request)));
      feed.dataset.ready = 'true';
      syncCheckins();
      const target = Array.from(feed.children).find(el=>el.dataset.entry===focusId);
      target?.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
      arrive(feed,6,0,200);
    } catch {
      if (request!==generation) return;
      feed.innerHTML='读取失败。<button type="button">重试</button>';
      feed.querySelector('button').onclick = refresh;
    }
  }
  return {show,clear,refresh,withDraft,cleanupRemoved,hasDraft:()=>drafts.size>0};
}
