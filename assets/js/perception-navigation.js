(() => {
  'use strict';
  const page = document.querySelector('.perception-page');
  const track = page.querySelector('.collection-track');
  const cd = page.querySelector('#record-collection');
  const vhs = page.querySelector('#film-collection');
  const buttons = page.querySelectorAll('.collection-switch button');
  const loader = page.querySelector('.film-loading');
  const counter = loader.querySelector('strong');
  const error = page.querySelector('.collection-error');
  const {reduced} = perceptionSpace;
  let target = 'cd', version = 0, ready = false, initializing, stylesheet;
  const paint = () => new Promise(resolve => requestAnimationFrame(resolve));

  function style() {
    if (!stylesheet) stylesheet = new Promise((resolve, reject) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = vhs.dataset.sheet;
      link.onload = resolve;
      link.onerror = () => {
        link.remove();
        stylesheet = null;
        reject(new Error('VHS stylesheet failed'));
      };
      document.head.append(link);
    });
    return stylesheet;
  }

  let failures = 0;
  async function prepare() {
    const src = vhs.dataset.module + (failures ? '?retry=' + failures : '');
    const [module] = await Promise.all([import(src), style()]);
    await module.mount(vhs, perceptionSpace, (count, total) => {
      counter.textContent = [count, total].map(n => String(n).padStart(2, '0')).join(' / ');
    });
    await paint();
    await paint();
    ready = true;
  }

  function busy(value) {
    buttons[1].setAttribute('aria-busy', value);
    loader.hidden = !value;
    cd.inert = value || page.dataset.active === 'vhs';
    loader.removeAttribute('data-settling');
    if (value) page.dataset.loadingTarget = 'vhs';
    else delete page.dataset.loadingTarget;
  }

  async function settleLoader() {
    if (reduced.matches) return;
    // Fold the live strips into the final silhouette from their actual offsets.
    const strips = [...loader.querySelectorAll('.press-strip')];
    const offsets = strips.map(strip => getComputedStyle(strip).transform);
    loader.setAttribute('data-settling', '');
    const folds = strips.map((strip, i) => strip.animate(
      {transform:[offsets[i], 'translateY(0)']}, {duration:190, easing:'ease-out'}
    ));
    await Promise.allSettled([...folds, ...loader.getAnimations()].map(animation => animation.finished));
  }

  async function go(name) {
    if (name === target) return;
    target = name;
    const request = ++version;
    error.hidden = true;
    if (name === 'vhs' && !ready) {
      if (cd.querySelector('dialog[open]')) cd.dispatchEvent(new Event('collectionleave'));
      busy(true);
      try {
        initializing ||= prepare().catch(reason => { failures++; initializing = null; throw reason; });
        await initializing;
        if (request !== version) return;
        await settleLoader();
      } catch (reason) {
        if (request !== version) return;
        console.warn('VHS', reason);
        error.hidden = false;
        target = 'cd';
        busy(false);
        cd.dispatchEvent(new Event('collectionenter'));
        return;
      }
      if (request !== version) return;
    }
    busy(false);
    const film = name === 'vhs';
    const url = new URL(location.href);
    if (!film) url.searchParams.delete('film');
    url.hash = film ? '#film-collection' : '';
    history.replaceState(history.state, '', url);
    if (name === page.dataset.active) {
      cd.inert = false;
      cd.dispatchEvent(new Event('collectionenter'));
      return;
    }
    const from = film ? cd : vhs, to = film ? vhs : cd;
    from.dispatchEvent(new Event('collectionleave'));
    from.inert = true;
    to.inert = false;
    page.dataset.active = name;
    buttons.forEach(button => button.setAttribute('aria-pressed', button.dataset.section === name));
    page.dataset.transitioning = name;
    to.dispatchEvent(new Event('collectionshow'));
    await Promise.allSettled(track.getAnimations().map(animation => animation.finished));
    if (request !== version) return;
    delete page.dataset.transitioning;
    to.dispatchEvent(new Event('collectionenter'));
  }

  page.addEventListener('click', event => {
    const button = event.target.closest('[data-section]');
    if (button) go(button.dataset.section);
  });
  document.addEventListener('keydown', event => {
    if (page.dataset.active === 'vhs' && vhs.hasAttribute('data-journal')) return;
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || page.querySelector('dialog[open]')) return;
    if (!page.contains(event.target) && event.target !== document.body) return;
    if (event.target.closest('input,textarea,audio,[contenteditable]')) return;
    if (event.key === 'Escape' && !loader.hidden) go('cd');
    else if (event.key === 'PageDown' || event.key === 'PageUp') go(event.key === 'PageDown' ? 'vhs' : 'cd');
    else return;
    event.preventDefault();
  });

  // Leave the wheel on a physical object to its owner. A gesture on the canvas
  // background moves between collections, even if it reverses mid-transition.
  const step = perceptionSpace.wheelSteps();
  page.addEventListener('wheel', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    if (event.target.closest('dialog,.film-detail,.jewel,.film-object,[data-inspect]')) return;
    event.preventDefault();
    const direction = step(event, event.deltaY);
    if (direction) go(direction > 0 ? 'vhs' : 'cd');
  }, {passive:false});
  let touch;
  page.addEventListener('touchstart', event => {
    touch = event.touches.length === 1 && !event.target.closest('dialog,.film-detail,[data-journal],.disc-archive[data-inspect]')
      ? event.touches[0] : null;
  }, {passive:true});
  page.addEventListener('touchcancel', () => { touch = null; });
  page.addEventListener('touchend', event => {
    if (!touch) return;
    const end = event.changedTouches[0];
    const dy = touch.clientY - end.clientY, dx = touch.clientX - end.clientX;
    touch = null;
    if (Math.abs(dy) >= 54 && Math.abs(dy) > Math.abs(dx) * 1.45) go(dy > 0 ? 'vhs' : 'cd');
  }, {passive:true});
  const hashChange = () => go(/^#(film-collection$|fj-)/.test(location.hash) ? 'vhs' : 'cd');
  window.addEventListener('hashchange', hashChange);
  if (new URLSearchParams(location.search).has('film')) go('vhs');
  else hashChange();
})();
