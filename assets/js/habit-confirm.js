// A shortcut selects the action. Only a completed gesture or keyboard activation saves it.
function habitConfirm({shortcuts,record,reduced}) {
  const $ = id => document.getElementById(id);
  const dialog = $('note-dialog'), form = $('note-form'), panel = $('quick-confirm');
  const track = $('quick-track'), grip = $('quick-grip'), cancel = $('quick-cancel');
  const hint = track.querySelector('.quick-hint'), history = $('quick-history');
  const summary = panel.querySelector('.quick-summary');
  const clock = new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit'});
  let selection, drag, timer, copyMotion, version = 0;

  function position(progress) {
    track.style.setProperty('--progress',progress);
  }
  function release() {
    if (!drag) return;
    drag.abort();
    drag = null;
    delete track.dataset.held;
    position(0);
  }
  function describe(switching = false) {
    const blurred = {filter:'blur(5px)',opacity:0};
    const clear = {filter:'blur(0px)',opacity:1};
    const style = getComputedStyle(summary);
    const current = {filter:style.filter,opacity:style.opacity};
    copyMotion?.cancel();
    copyMotion = null;
    if (!selection) return;
    const {name,output,last} = selection;
    grip.setAttribute('aria-label','Slide to confirm '+name);
    function write() {
      $('quick-name').textContent = name;
      history.textContent = (output.value || '0')+' today'+(last ? ' · Last at '+clock.format(new Date(last)) : '');
    }
    if (!switching || reduced.matches) return write();
    const out = copyMotion = summary.animate([current,blurred],{duration:95,easing:'ease-out'});
    function replace() {
      if (copyMotion!==out) return;
      write();
      if (!reduced.matches) copyMotion = summary.animate([blurred,clear],{duration:165,easing:'ease-out'});
    }
    out.finished.then(replace,replace);
  }
  function select(next) {
    version++;
    clearTimeout(timer);
    release();
    stopReturn();
    position(0);
    delete track.dataset.state;
    hint.textContent = 'Slide to confirm';
    grip.removeAttribute('aria-disabled');
    cancel.removeAttribute('aria-disabled');
    const switching = selection && next && selection!==next;
    selection = next;
    for (const item of shortcuts) item.button.setAttribute('aria-expanded',String(item===next));
    panel.inert = !next;
    describe(switching);
  }
  function collapse() {
    const button = panel.contains(document.activeElement) && selection?.button;
    select(null);
    $('quick-status').textContent = '';
    if (button) button.focus({preventScroll:true});
  }
  for (const item of shortcuts) {
    item.button.setAttribute('aria-controls',panel.id);
    item.button.setAttribute('aria-expanded','false');
    item.button.onclick = () => {
      if (track.dataset.state==='saving') return;
      if (selection===item) return collapse();
      $('quick-status').textContent = '';
      select(item);
      // Reveal the track above a short viewport or a tall photo draft.
      if (reduced.matches) form.scrollTop = form.scrollHeight;
    };
  }
  panel.addEventListener('transitionend',event => {
    if (event.target===panel && event.propertyName==='grid-template-rows' && selection && !form.inert) {
      form.scrollTo({top:form.scrollHeight,behavior:reduced.matches?'instant':'smooth'});
    }
  });
  cancel.onclick = () => { if (track.dataset.state!=='saving') collapse(); };
  dialog.addEventListener('keydown',event => {
    if (event.key==='Escape' && !event.isComposing && selection && track.dataset.state!=='saving') {
      event.preventDefault();
      collapse();
    }
  });

  async function commit() {
    if (!selection || track.dataset.state || form.inert || grip.disabled) return;
    const request = version;
    position(1);
    track.dataset.state = 'saving';
    hint.textContent = 'Saving…';
    grip.setAttribute('aria-disabled','true');
    cancel.setAttribute('aria-disabled','true');
    const saved = await record(selection);
    if (request!==version) return;
    if (!saved) return select(selection);
    describe();
    track.dataset.result = selection.button.dataset.icon;
    track.dataset.state = 'done';
    grip.setAttribute('aria-label',selection.name+' confirmed');
    cancel.removeAttribute('aria-disabled');
    timer = setTimeout(collapse,1500);
  }

  function stopReturn() {
    grip.getAnimations().find(animation=>animation.id==='quick-return')?.cancel();
  }
  track.onpointerdown = event => {
    if (!selection || drag || track.dataset.state || event.button!==0 || !event.isPrimary || grip.disabled) return;
    event.preventDefault();
    stopReturn();
    const box = track.getBoundingClientRect();
    const scale = box.width/track.offsetWidth;
    const travel = track.offsetWidth-track.offsetHeight;
    if (travel<=0 || !scale) return;
    // Pick up an interrupted return exactly where the handle is painted.
    const offset = parseFloat(getComputedStyle(grip).left)-4;
    const start = event.clientX-offset*scale;
    const id = event.pointerId;
    drag = new AbortController();
    track.dataset.held = '';
    const progress = e => Math.max(0,Math.min(1,(e.clientX-start)/(travel*scale)));
    position(progress(event));
    const options = {signal:drag.signal};
    try { track.setPointerCapture(id); } catch { /* Window listeners also work without capture. */ }
    window.addEventListener('pointermove',e=>{
      if (e.pointerId===id) position(progress(e));
    },options);
    window.addEventListener('pointerup',e=>{
      if (e.pointerId!==id) return;
      const reached = e.clientX>event.clientX && progress(e)>=1;
      release();
      if (reached) commit();
      else if (!reduced.matches && progress(e)>.1) {
        grip.animate([{scale:'1 1'},{scale:'.94 1.06'},{scale:'1 1'}],
          {id:'quick-return',delay:180,duration:150,easing:'ease-out'});
      }
    },options);
    window.addEventListener('pointercancel',e=>{ if (e.pointerId===id) release(); },options);
    window.addEventListener('blur',release,options);
    window.addEventListener('resize',release,options);
  };
  // A pointer tap, including a tap at the far end, can never confirm.
  grip.onclick = event => {
    if (!drag && !event.pointerType && event.detail===0) commit();
  };
  return () => {
    select(null);
    $('quick-name').textContent = history.textContent = '';
    grip.removeAttribute('aria-label');
    $('quick-status').textContent = '';
  };
}
