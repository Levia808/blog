const cache = new Map();
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const behavior = () => (reduce.matches ? 'instant' : 'smooth');
function load(url) {
  if (!cache.has(url)) {
    const page = fetch(url, { mode: 'same-origin' })
      .then(async (response) => {
        if (!response.ok) throw Error('journal');
        const fragment = document.createElement('template');
        fragment.innerHTML = await response.text();
        const article = fragment.content.querySelector('article.journal');
        if (!article) throw Error('journal');
        return article;
      })
      .catch((error) => {
        cache.delete(url);
        throw error;
      });
    if (cache.size >= 4) cache.delete(cache.keys().next().value);
    cache.set(url, page);
  }
  return cache.get(url);
}

function view(article, link) {
  const group = [...article.querySelectorAll('[data-still="' + link.dataset.still + '"]')];
  const dialog = document.createElement('dialog');
  dialog.className = 'fj-viewer';
  dialog.style.cssText=article.style.cssText;
  dialog.setAttribute('aria-label', '剧照查看器');
  dialog.innerHTML =
    '<div></div><footer><p></p><button data-action="prev">上一张</button><button data-action="next">下一张</button><button data-action="zoom">放大</button><button data-action="close" autofocus>关闭</button></footer>';
  document.body.append(dialog);
  const img = new Image();
  img.draggable = false;
  dialog.firstElementChild.append(img);
  let index = group.indexOf(link),
    zoom = 1,
    x = 0,
    y = 0,
    start,
    distance;
  function update(scale = zoom) {
    zoom = Math.max(1, Math.min(5, scale));
    const clamp = (v, size) => Math.max((-size * (zoom - 1)) / 2, Math.min((size * (zoom - 1)) / 2, v));
    x = clamp(x, img.width);
    y = clamp(y, img.height);
    img.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + zoom + ')';
    dialog.querySelector('[data-action=zoom]').textContent = zoom === 1 ? '放大' : '复位';
  }
  function show(offset) {
    index = (index + offset + group.length) % group.length;
    const current = group[index];
    img.src = current.href;
    img.alt = current.firstElementChild.alt;
    dialog.querySelector('p').textContent = current.nextElementSibling.textContent;
    update(1);
  }
  if (group.length === 1)
    dialog.querySelectorAll('[data-action=prev],[data-action=next]').forEach((b) => (b.hidden = true));
  const toggle = () => update(zoom === 1 ? 2 : 1);
  dialog.onclick = (e) => {
    const a = e.target.dataset.action;
    if (a === 'close' || e.target === img.parentElement) dialog.close();
    if (a === 'zoom') toggle();
    if (a === 'prev' || a === 'next') show(a === 'prev' ? -1 : 1);
  };
  img.ondblclick = toggle;
  dialog.onkeydown = (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') show(e.key === 'ArrowRight' ? 1 : -1);
    if (['+', '=', '-'].includes(e.key)) update(zoom + (e.key === '-' ? -0.5 : 0.5));
    e.stopPropagation();
  };
  dialog.onwheel = (e) => {
    e.preventDefault();
    update(zoom - e.deltaY * 0.003);
  };
  const fingers = new Map();
  const gap = () => {
    const [a, b] = fingers.values();
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  img.onpointerdown = (e) => {
    img.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, e);
    start = { x: e.x, y: e.y, swipe: zoom === 1 && fingers.size === 1 };
    if (fingers.size === 2) distance = gap();
  };
  img.onpointermove = (e) => {
    const prev = fingers.get(e.pointerId);
    if (!prev) return;
    fingers.set(e.pointerId, e);
    if (fingers.size === 2) {
      const next = gap();
      update((zoom * next) / Math.max(1, distance));
      distance = next;
    } else if (zoom > 1) {
      x += e.x - prev.x;
      y += e.y - prev.y;
      update();
    }
  };
  img.onpointercancel = img.onpointerup = (e) => {
    fingers.delete(e.pointerId);
    if (e.type === 'pointerup' && start?.swipe && Math.abs(e.x - start.x) > 55) show(e.x > start.x ? -1 : 1);
    start = null;
  };
  dialog.onclose = () => {
    dialog.remove();
    link.focus({ preventScroll: true });
  };
  show(0);
  dialog.showModal();
}

function reading(article, root, close) {
  const signalController = new AbortController();
  const { signal } = signalController;
  const nav = article.querySelector('.fj-nav'),
    menu = nav.querySelector('details');
  const links = [...menu.querySelectorAll('a')];
  const nodes = links.map((link) => article.querySelector(link.hash));
  const target = root || window;
  const page = root?.closest('.perception-page');
  if (page) page.append(nav);
  const offset = () => root?.getBoundingClientRect().top || 0;
  const wide = matchMedia('(min-width: 1100px)');
  const resize = () => (menu.open = wide.matches);
  resize();
  wide.addEventListener('change', resize, { signal });
  let active = -1,
    frame = 0;
  function sync() {
    frame = 0;
    const top = offset();
    const visible = !root || (!root.inert && article.getBoundingClientRect().top - top < innerHeight * 0.14);
    nav.hidden = !visible;
    page?.toggleAttribute('data-reading', visible);
    if (!visible) return;
    const i = Math.max(
      0,
      nodes.findLastIndex((node) => node?.getBoundingClientRect().top < top + innerHeight * 0.36),
    );
    if (i !== active) {
      links[active]?.removeAttribute('aria-current');
      links[i]?.setAttribute('aria-current', 'location');
      active = i;
    }
  }
  function scroll() {
    frame ||= requestAnimationFrame(sync);
  }
  function jump(hash, instant = false) {
    if (root && !root.inert && /^#fj-[a-z\d-]+$/.test(hash)) {
      const url = new URL(location.href);
      url.searchParams.set('film', article.dataset.filmId);
      url.hash = hash;
      history.replaceState(history.state, '', url);
    }
    if (!/^#fj-[a-z\d-]+$/.test(hash)) return;
    const node = article.querySelector(hash);
    if (!node) return;
    const y = node.getBoundingClientRect().top - offset() + (root ? root.scrollTop : scrollY) - 12;
    target.scrollTo({ top: y, behavior: instant ? 'instant' : behavior() });
    node.tabIndex = -1;
    node.focus({ preventScroll: true });
  }
  function click(e) {
    const link = e.target.closest('a');
    if (!link || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (link.dataset.still) {
      e.preventDefault();
      view(article, link);
    } else if (root && link.hash === '#film-collection') {
      e.preventDefault();
      close();
    } else if (link.getAttribute('href').startsWith('#fj-')) {
      e.preventDefault();
      if (!root) history.replaceState(history.state, '', link.hash);
      jump(link.hash);
      if (!wide.matches) menu.open = false;
    }
  }
  article.addEventListener('click', click, { signal });
  if (page) nav.addEventListener('click', click, { signal });
  target.addEventListener('scroll', scroll, { passive: true, signal });
  window.addEventListener('resize', scroll, { signal });
  window.addEventListener('hashchange', () => jump(location.hash), { signal });
  article.addEventListener('toggle', scroll, { capture: true, signal });
  root?.addEventListener(
    'collectionleave',
    () => {
      nav.hidden = true;
      page.removeAttribute('data-reading');
    },
    { signal },
  );
  root?.addEventListener('collectionenter', sync, { signal });
  sync();
  return {
    jump,
    destroy() {
      signalController.abort();
      cancelAnimationFrame(frame);
      page?.removeAttribute('data-reading');
      article.remove();
      article.prepend(nav);
      for (const details of article.querySelectorAll('details')) details.open = false;
      for (const link of links) link.removeAttribute('aria-current');
    },
  };
}

export function attach(root, film, close) {
  if (!document.querySelector('link[href="/journal/reader.css"]')) {
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = '/journal/reader.css';
    document.head.append(style);
  }
  const guide = document.createElement('a');
  guide.className = 'fj-guide';
  guide.href = film.journal;
  guide.innerHTML =
    '进入电影专题 <svg width="16" height="24" viewBox="0 0 16 24" fill="none" stroke="currentColor"><path d="M8 1v20m-6-6 6 6 6-6"/></svg>';
  root.querySelector('.film-stage').append(guide);
  let reader,
    dead = false;
  const css = document.querySelector('link[href="/journal/reader.css"]');
  const styled = css.sheet
    ? Promise.resolve()
    : new Promise((ok, fail) => {
        css.addEventListener('load', ok, { once: true });
        css.addEventListener(
          'error',
          () => {
            css.remove();
            fail();
          },
          { once: true },
        );
      });
  const ready = Promise.all([load(film.journal), styled])
    .then(([node]) => {
      if (dead) return;
      const article = node;
      for(const key of article.style) if(key.startsWith('--fj-')) root.style.setProperty(key,article.style.getPropertyValue(key));
      root.setAttribute('data-journal', '');
      root.append(article);
      reader = reading(article, root, close);
      guide.onclick = (e) => {
        if (!e.metaKey && !e.ctrlKey) {
          e.preventDefault();
          reader.jump('#' + article.querySelector('.fj-block').id);
        }
      };
    })
    .catch(() => {
      guide.firstChild.data = '在独立页面阅读 ';
    });
  return {
    ready,
    jump: (hash) => reader?.jump(hash, true),
    destroy() {
      dead = true;
      guide.remove();
      reader?.destroy();
      root.scrollTop = 0;
      root.removeAttribute('data-journal');
      for (const key of [...root.style]) if(key.startsWith('--fj-')) root.style.removeProperty(key);
      const url = new URL(location.href);
      url.searchParams.delete('film');
      url.hash = '#film-collection';
      history.replaceState(history.state, '', url);
    },
  };
}
const standalone = document.querySelector('.fj-standalone .journal');
if (standalone) reading(standalone);
