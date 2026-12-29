// Shared with Moments only at the presentation layer. Never enqueue a public post here.
function habitTimeline({dateKey, midnight, arrive, reset}) {
  const $ = id => document.getElementById(id);
  const form = $('note-form'), input = $('note-input'), text = $('note-text'), error = $('note-error');
  const feed = $('day-feed'), preview = $('note-previews'), photo = $('note-photo');
  const dialog = $('note-dialog'), submit = $('note-submit');
  const desktop = matchMedia('(min-width: 769px)');
  const drafts = new Map(), urls = new Set();
  const time = new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const bucket = () => window.blogSupabase.storage.from('habit-photos');
  let owner, date, active, daily = false, generation = 0;
  const release = draft => draft.files.forEach(item => URL.revokeObjectURL(item.url));

  const {morph,dismiss,expand} = window.createComposerDialog(dialog,form,text,open=>{
    if (active && owner) expand(open);
  });
  function layout() {
    dismiss();
    (desktop.matches ? morph : $('day-panel')).append(form);
    text.placeholder = desktop.matches ? '写下此刻…' : '写下此刻… 仅自己可见';
    text.enterKeyHint = desktop.matches ? 'enter' : 'send';
  }
  layout();
  desktop.addEventListener('change',layout);
  $('note-open').onclick = () => expand(true);
  $('note-close').onclick = () => expand(false);
  text.onkeydown = event => {
    if (event.key!=='Enter' || event.isComposing || event.keyCode===229) return;
    if (desktop.matches && !event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    if (!submit.disabled) form.requestSubmit();
  };

  function clearFeed() {
    generation++;
    photo.close();
    photo.querySelector('img').removeAttribute('src');
    feed.replaceChildren();
    urls.forEach(url => URL.revokeObjectURL(url));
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
    error.textContent = $('note-date').textContent = $('note-target').textContent = '';
  }
  function updateSubmit() {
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
    if (date && dateKey(date)===key && owner===id && daily===!!day) return;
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
    active.text = text.value;
    updateSubmit();
    error.hidden = true;
    active.error = '';
    active.id = null;
    if (active.files.length || active.text) drafts.set(dateKey(date),active);
    else drafts.delete(dateKey(date));
  }
  text.oninput = changed;
  text.onfocus = () => !desktop.matches && form.scrollIntoView({block:'nearest',inline:'nearest'});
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
      for (const item of draft.files) {
        if (item.path) continue;
        const pair = await window.Admin.compressImage(item.file);
        if (!current()) return;
        const image = pair.original || pair;
        const type = window.Admin.publicMediaType(image);
        const path = uid+'/'+crypto.randomUUID()+'.'+type.split('/')[1];
        const result = await bucket().upload(path,image,{contentType:type,cacheControl:'0',upsert:false});
        if (!current()) return;
        if (result.error) throw result.error;
        item.path = path;
      }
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

  async function attachment(slot,entry,src,request) {
    try {
      if (entry.source==='note') {
        const {data,error} = await bucket().download(src);
        if (request!==generation) return;
        if (error) throw error;
        const url = URL.createObjectURL(data);
        urls.add(url);
        slot.append(imageButton(url));
      } else {
        const media = MomentContent.mediaForDisplay(src,entry.visibility==='public');
        const url = new URL(media.full,location.href);
        if (url.protocol!=='https:' && url.origin!==location.origin) throw Error();
        if (/\.(mp4|webm|mov|ogg|m4v)$/i.test(url.pathname)) {
          const video = document.createElement('video');
          video.controls=true;
          video.preload='none';
          video.src=url.href;
          if (media.poster) video.poster=media.poster;
          slot.append(video);
        } else slot.append(imageButton(url.href));
      }
    } catch {
      if (request===generation) slot.textContent='图片加载失败';
    }
  }
  function row(entry,request) {
    const item = document.createElement('article');
    const privateNote = entry.source==='note';
    item.innerHTML = '<header><time></time><span></span></header><div class="note-content"></div><div class="note-media"></div>';
    item.dataset.entry = entry.id;
    item.querySelector('time').textContent = time.format(new Date(entry.created_at));
    item.querySelector('header span').textContent = privateNote ? '私密记录' : '动态';
    item.querySelector('.note-content').innerHTML = MomentContent.renderMarkdown(entry.content);
    if (privateNote) {
      const remove = document.createElement('button');
      remove.type='button';
      remove.innerHTML='<svg aria-hidden="true"><use href="#habit-Trash2"/></svg>';
      remove.setAttribute('aria-label','删除私密记录');
      remove.title='删除私密记录';
      remove.onclick = async () => {
        if (!confirm('删除这条私密记录及所附图片？')) return;
        remove.disabled=true;
        try {
          const result = await window.blogSupabase.rpc('habit_remove_note',{p_id:entry.id});
          if (result.error) throw result.error;
          if (result.data?.length && owner) {
            const deletion = await bucket().remove(result.data);
            if (deletion.error) throw deletion.error;
          }
          if (request===generation) refresh();
        } catch {
          if (request===generation) {
            remove.disabled=false;
            remove.textContent='未确认删除，请刷新';
          }
        }
      };
      item.querySelector('header').append(remove);
    }
    for (const src of entry.media || []) {
      const slot = document.createElement('div');
      item.querySelector('.note-media').append(slot);
      attachment(slot,entry,src,request);
    }
    return item;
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
      if (!result.data.length) feed.textContent='这一天还没有记录。';
      else feed.replaceChildren(...result.data.map(entry=>row(entry,request)));
      const target = Array.from(feed.children).find(el=>el.dataset.entry===focusId);
      target?.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
      arrive(feed,6,0,200);
    } catch {
      if (request!==generation) return;
      feed.innerHTML='读取失败。<button type="button">重试</button>';
      feed.querySelector('button').onclick = refresh;
    }
  }
  return {show,clear,refresh,hasDraft:()=>drafts.size>0};
}
