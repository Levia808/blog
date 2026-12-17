// Loaded on first intent. The shell measures 246 × 420 × 60; the insert is
// 103 × 187 × 25 mm at 2.16 CSS pixels/mm, including the tape guard.
export async function mount(root, space, progress) {
  const films = JSON.parse(root.querySelector('#film-data').textContent);
  if (!films.length) return;
  const {pose, rotate, light, mobile, reduced, dragDistance} = space;
  const find = selector => root.querySelector(selector);
  const rack = find('.film-rack');
  const template = find('#film-object-template');
  const detail = find('.film-detail');
  const ruler = find('.disc-ruler');
  const years = space.yearScale(ruler, films, () => current, select);
  const wheelStep = space.wheelSteps();
  const caption = space.lettering(find('[data-film-title]'), find('.disc-note'));
  const clamp = n => Math.max(0, Math.min(films.length - 1, n));
  const kinds = {movie:'电影', series:'剧集', animation:'动画', documentary:'纪录片', short:'短片'};
  const models = new Map();
  const cache = new Map();
  const route = new URL(location.href);
  const linked = films.findIndex(film => film.journal && film.id === route.searchParams.get('film'));
  let current = linked >= 0 ? linked : clamp(Number(root.dataset.start) || 0);
  let position = current, speed = 0, opening = 0, turn = 0, mode = 0;
  let inspect = false, flipped = false, shelf = false, detailIndex = current;
  let drag, suppress = false, active = false, frame, lastTime;
  let width = rack.clientWidth, height = rack.clientHeight;
  const mix = (a, b, t) => a + (b - a) * t;
  const pad = n => String(n).padStart(3, '0');

  // Never replace a decoded texture with a pending one, even on a quick reversal.
  function decode(url) {
    if (!cache.has(url)) {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      const pending = new Promise(resolve => {
        const timeout = setTimeout(() => resolve(false), 10000);
        img.decode().then(() => resolve(true), () => resolve(false)).finally(() => clearTimeout(timeout));
      });
      cache.set(url, pending);
      pending.then(ok => { if (!ok && cache.get(url) === pending) cache.delete(url); });
      if (cache.size > 28) cache.delete(cache.keys().next().value);
    }
    return cache.get(url);
  }

  const focus = v => (Number.isFinite(v) && v >= 0 && v <= 1 ? v : .5) * 100 + '%';
  function fit(img, face) {
    img.style.objectFit = face?.fit === 'cover' ? 'cover' : 'contain';
    img.style.objectPosition = focus(face?.focalPoint?.x)+' '+focus(face?.focalPoint?.y);
  }
  let warmTimer;
  function warmBack(delay = 0) {
    clearTimeout(warmTimer);
    const index = current, film = films[index], face = film.visual?.posters?.back;
    if (!face?.url || [film.cover,film.originalPoster].includes(face.url)) return;
    warmTimer = setTimeout(async () => {
      const model=models.get(index);
      if (!active || index!==current || !model || model.back || model.loadingBack) return;
      model.loadingBack=true;
      try {
        const img=new Image();
        img.alt=''; img.draggable=false;
        fit(img,face);
        img.src=face.url;
        await img.decode();
        if (!model.el.isConnected || index!==current || !active) return;
        model.back=img;
        if (inspect || shelf || mode) model.rear.replaceChildren(img);
      } catch { /* Keep the neutral back. Retry on the next selection or flip. */ }
      finally {model.loadingBack=false}
    },delay);
  }

  function texture(model, i, distance) {
    const film = films[i];
    const full = Math.abs(distance) <= 1.25 || !film.thumb || (devicePixelRatio > 1.5 && !mobile.matches);
    const url = full ? film.cover : film.thumb;
    if (!url || model.url === url || model.url === film.cover) return model.pending;
    model.url = url;
    model.pending = (async () => {
      let source = url;
      if (!await decode(url)) {
        source = full ? film.originalPoster : film.originalThumb || film.originalPoster;
        if (!source || !await decode(source)) {
          source = full ? film.thumb : film.cover;
          if (!source || source === url || !await decode(source)) {
            if (model.url === url) model.failed = true;
            return;
          }
        }
      }
      if (model.url !== url || !model.el.isConnected) return;
      model.img.src = source;
      try {
        await model.img.decode();
        model.img.hidden = false;
      } catch { if (model.url === url) model.img.hidden = true; }
    })();
    return model.pending;
  }

  function create(i) {
    const film = films[i];
    const el = template.content.firstElementChild.cloneNode(true);
    const palette = film.visual || {};
    let hash = 0;
    for (const c of film.id) hash = Math.imul(31, hash) + c.charCodeAt(0) | 0;
    const valid = color => /^#[a-f\d]{6}$/i.test(color);
    const stock = valid(palette.spineColor) ? palette.spineColor : 'hsl(' + Math.abs(hash % 360) + ' 23% 31%)';
    let ink = valid(palette.textColor) ? palette.textColor : '#f7f4ef';
    if (valid(stock)) {
      const luminance = color => color.slice(1).match(/../g).reduce((sum, hex, j) => {
        const v = parseInt(hex,16) / 255;
        return sum + [0.2126, 0.7152, 0.0722][j] * (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
      }, 0);
      const bg = luminance(stock), fg = luminance(ink);
      if ((Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05) < 4.5) ink = bg < .18 ? '#fff' : '#090909';
    }
    el.style.setProperty('--stock', stock);
    el.style.setProperty('--print', ink);
    el.style.setProperty('--wear', Math.max(0, Math.min(.4, palette.wearIntensity ?? .12)));
    el.dataset.film = i;
    const code = 'LV–' + pad(i + 1);
    const credit = (film.director || []).join(' / ');
    for (const [key, text] of Object.entries({title:film.title, year:film.year, code, credit})) {
      el.querySelectorAll('[data-' + key + ']').forEach(node => { node.textContent = text; });
    }
    const spine=el.querySelector('.vhs-spine strong');
    spine.textContent=palette.spineTitle||film.title;
    spine.style.fontSize = Math.max(11, Math.min(20, 248 / spine.textContent.length)) + 'px';
    el.querySelector('.tape-label em').textContent = [film.year, film.runtime && film.runtime + ' MIN'].filter(Boolean).join(' · ');
    rack.append(el);
    const model = {el, body:el.firstElementChild, rear:el.querySelector('.vhs-back'), img:el.querySelector('.vhs-art img'), tape:el.querySelector('.vhs-tape')};
    fit(model.img,palette.posters?.front);
    models.set(i, model);
    return model;
  }

  function updateWindow() {
    const start = clamp(Math.floor(position) - 5), end = clamp(Math.ceil(position) + 5);
    for (const [i, model] of models) {
      if (i < start || i > end) {
        model.el.remove();
        models.delete(i);
      }
    }
    for (let i = start; i <= end; ++i) {
      const model = models.get(i) || create(i);
      const selected = i === current;
      if (model.selected !== selected || model.inspect !== inspect) {
        model.selected = selected;
        model.inspect = inspect;
        model.el.tabIndex = selected ? 0 : -1;
        model.el.setAttribute('aria-label', (selected ? inspect ? '收起' : '查看' : '选择') + ' · ' + films[i].title);
        if (selected) model.el.setAttribute('aria-current','true');
        else model.el.removeAttribute('aria-current');
        model.el.inert = inspect && !selected;
      }
      if (Math.abs(i - position) < 4.65 && (Math.abs(position - current) < 4 || i === current)) texture(model, i, i - position);
    }
  }

  function draw() {
    updateWindow();
    const phone = mobile.matches;
    const unit = phone ? Math.min(width * .66, height * .39) : Math.min(height * .565, width * .46);
    const cy = phone ? (height - 210) * .49 + 19 : height * .38;
    const detailUnit = phone ? Math.min(width * .68, height * .405) : Math.min(width * .39, height * .69);
    const spread = phone ? unit * 1.29 : Math.min(width * .45, unit * 1.16);
    for (const [i, model] of models) {
      const {body, tape, el} = model;
      const d = i - position;
      const distance = Math.abs(d);
      const [x, y, pitch, yaw, roll, scale] = pose(d);
      const [sx, , , sr, , ss] = pose(d, true);
      const open = i === detailIndex ? opening : 0;
      // Decode once at rest. Wave poses only show the front and the spine.
      if (model.back) {
        if (mode || open || shelf) {
          if (!model.back.parentNode) model.rear.append(model.back);
        } else if (model.back.parentNode) model.back.remove();
      }
      const dx = mix(x * spread, sx * unit * .76, mode);
      const dy = mix(y * unit * (phone ? .65 : .73) + cy - (phone ? 38 : 0), height * .43, mode);
      // Turn the two objects around their common centre, including on phones.
      const flip = turn * 180;
      const tx = mix(dx, (phone ? 0 : -width * .19) + detailUnit * .29 * Math.cos(Math.PI * turn), open);
      const ty = mix(dy, height * (phone ? .27 : .48), open);
      const rx = mix(pitch * (1 - mode), -7, open);
      const ry = mix(mix(yaw * (phone ? .75 : .87), -sr, mode), -15, open) + flip * open;
      const rz = mix(roll * (1 - mode), 4, open);
      const size = mix(unit * mix(scale, ss, mode), detailUnit, open);
      const z = mix(-Math.min(distance, 5) * 26 * (1 - mode), 0, open);
      const onScreen = Math.abs(tx) < width / 2 + size * .72 || open > 0;
      const alpha = Number(onScreen) * Math.min(1, Math.max(0, 4.65 - distance)) * (i === detailIndex ? 1 : 1 - opening);
      el.style.opacity = alpha;
      el.style.visibility = alpha <= .001 ? 'hidden' : 'visible';
      const depth = mode > .5 ? Math.round(distance) : i;
      el.style.zIndex = films.length - depth + (open > .02 || (phone && distance < .5) ? films.length : 0);
      if (alpha <= .001) continue;
      body.style.transform = 'translate3d(' + tx + 'px,' + (ty - height / 2) + 'px,0) scale(' + size / 420 + ') '
        + rotate(rx, ry, rz) + ' translateZ(' + z + 'px)';
      // The cassette clears the left lip before it can tip towards the reader.
      // The opaque inset hides the reels until the tape moves past the lip.
      el.toggleAttribute('data-extracted', open > 0);
      const free = Math.max(0, (open - .91) / .09);
      tape.style.transform = 'translate3d(' + (-258 * open) + 'px,0,' + (free * 34) + 'px) rotateZ(' + (-8 * free) + 'deg)';
      const shine = light(ry, rz);
      if (model.shine !== shine && (model.shine == null || Math.abs(model.shine - shine) > 12 || (!frame && !drag))) {
        body.style.setProperty('--shine', shine + 'deg');
        model.shine = shine;
      }
    }
  }

  function renderText() {
    const film = films[current];
    caption.changeTitle(film.title);
    caption.changeNote(film.note || film.caption || '');
    find('.film-meta').textContent = [film.originalTitle, film.year, ...film.director, kinds[film.kind]].filter(Boolean).join(' · ');
    const factor = Math.min(1, 10 / film.title.length);
    find('.disc-info').style.setProperty('--title-size', Math.max(21, Math.min(94, width * (mobile.matches ? .091 : .052) * factor, height * .094)) + 'px');
    find('[data-film-action="previous"]').disabled = current === 0;
    find('[data-film-action="next"]').disabled = current === films.length - 1;
    years.update(film.year, shelf);
  }

  function showFacts() {
    const film = films[current];
    detail.scrollTop = 0;
    find('#film-detail-title').textContent = film.title;
    find('.film-byline').textContent = [film.originalTitle, film.year].filter(Boolean).join(' · ');
    const facts = [['导演 / 主创', film.director.join(' / ')], ['类型',[kinds[film.kind],...(film.genres || [])].join(' · ')],
      ['片长',film.runtime && film.runtime + ' 分钟'], ['观影日期', film.watchedAt], ['收藏', film.favorite && '已标记']];
    const list = find('.film-facts');
    list.replaceChildren();
    for (const [key, value] of facts) {
      if (!value) continue;
      const dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = key;
      dd.textContent = value;
      list.append(dt, dd);
    }
    find('.film-note').textContent = film.detail || film.note || '';
    const backdrops = find('.film-backdrops');
    backdrops.replaceChildren();
    for (const [i, url] of film.backdrops.entries()) {
      const image = new Image();
      image.loading = 'lazy';
      image.alt = film.title + ' 剧照 ' + (i + 1);
      image.onerror = () => image.remove();
      image.src = url;
      backdrops.append(image);
    }
    const links = find('.film-links');
    links.replaceChildren();
    function link(label, url) {
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.rel = 'noopener noreferrer';
      anchor.target = '_blank';
      anchor.textContent = label;
      links.append(anchor);
    }
    for (const [i, path] of (film.relatedArticles || []).entries()) {
      if (/^\/(?!\/)/.test(path) && !/[\\\x00-\x1f]/.test(path)) link(film.relatedArticleTitles?.[i] || '相关博文', path);
    }
    for (const item of film.links || []) {
      if (item?.label && /^https:\/\//i.test(item.url)) link(item.label, item.url);
    }
    if (/^\d+$/.test(film.tmdbId) && !links.querySelector('[href*="themoviedb.org/"]')) {
      link('TMDB', 'https://www.themoviedb.org/' + (film.tmdbType === 'tv' || (!film.tmdbType && film.kind === 'series') ? 'tv' : 'movie') + '/' + film.tmdbId);
    }
    const attribution=find('[data-poster-credit]');
    const credits=[...new Set(Object.values(film.visual?.posters||{}).map(p=>p.credit).filter(Boolean))];
    attribution.textContent=credits.join(' · ');
    attribution.hidden=!credits.length;
    const credit = find('.film-credit');
    if (credit) {
      credit.hidden = !film.previewPoster && !film.tmdbCredit;
      const logo = credit.querySelector('img');
      if (!credit.hidden && !logo.hasAttribute('src')) logo.src = logo.dataset.src;
    }
  }

  // A critically damped cursor retains its velocity across clicks and reversals.
  function tick(now) {
    const dt = Math.max(0, Math.min(.05, (now - lastTime) / 1000));
    lastTime = now;
    const k = 14, decay = Math.exp(-k * dt);
    const offset = position - current, impulse = speed + k * offset;
    if (!drag) {
      position = clamp(current + (offset + impulse * dt) * decay);
      speed = (speed - k * impulse * dt) * decay;
    }
    const approach = (v, end) => Math.abs(v - end) < .002 ? end : mix(v, end, 1 - Math.exp(-dt * 11));
    opening = approach(opening, +inspect);
    turn = approach(turn, +flipped);
    mode = approach(mode, +shelf);
    if (Math.abs(position - current) < .001 && !drag) { position = current; speed = 0; }
    frame = ((!drag && position !== current) || opening !== +inspect || mode !== +shelf || turn !== +flipped)
      ? requestAnimationFrame(tick) : 0;
    draw();
  }

  function move() {
    if (reduced.matches) {
      cancelAnimationFrame(frame);
      frame = speed = 0;
      if (!drag) position = current;
      opening = +inspect;
      turn = +flipped;
      mode = +shelf;
      draw();
    } else if (!frame && active && !document.hidden) {
      lastTime = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }

  function select(index) {
    const next = clamp(index);
    if (inspect || next === current) return;
    const onFilm = rack.contains(document.activeElement), onYear = ruler.contains(document.activeElement);
    current = next;
    warmBack(420);
    renderText();

    if (!drag) updateWindow();
    if (onFilm && !drag) models.get(current)?.el.focus({preventScroll:true});
    if (onYear) years.focus(films[current].year);
    move();
  }

  let reader, reading;
  async function journal(film) {
    reading?.destroy();
    reading = null;
    if (!film?.journal) return;
    try {
      reader ||= import('/journal/reader.js');
      const module = await reader;
      if (inspect && film === films[current] && !reading) {
        reading = module.attach(root, film, () => expand(false));
        if (route.hash.startsWith('#fj-') && linked === current) {
          const hash = route.hash;
          route.hash = '';
          await reading.ready;
          if (inspect && film === films[current]) reading?.jump(hash);
        }
      }
    } catch {
      reader = null;
      const fallback = document.createElement('a');
      fallback.href = film.journal;
      fallback.textContent = '阅读影视杂志';
      if (inspect && film === films[current]) find('.film-links').append(fallback);
    }
  }

  function expand(value) {
    if (value && !models.has(current)) {
      position = current;
      speed = 0;
      updateWindow();
    }
    if (value) detailIndex = current;
    inspect = value;
    flipped = false;
    find('[data-film-action="flip"]').setAttribute('aria-pressed','false');
    root.toggleAttribute('data-inspect', value);
    detail.inert = !value;
    find('.disc-caption').inert = ruler.inert = find('.disc-modes').inert = value;
    root.querySelectorAll('[data-film-action="details"]').forEach(b => b.setAttribute('aria-expanded', value));
    if (value) {
      const model = models.get(current);
      if (model?.failed) {
        model.failed = false;
        model.url = null;
        texture(model, current, 0);
      }
      warmBack();
      showFacts();
    }
    journal(value && films[current]);
    (value ? find('[data-film-action="close"]') : models.get(current).el).focus({preventScroll:true});
    move();
  }

  renderText();
  draw();
  const initial = [...models.values()].filter(m => m.pending);
  let count = 0;
  progress(0, initial.length);
  await Promise.all(initial.map(async m => { await m.pending; progress(++count, initial.length); }));

  rack.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    suppress = false;
    const target = event.target.closest('.film-object') || rack;
    target.setPointerCapture(event.pointerId);
    drag = {id:event.pointerId, x:event.clientX, y:event.clientY, origin:position, last:event.timeStamp, prev:event.clientX};
  });
  rack.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!suppress && Math.hypot(dx, dy) < 6) return;
    suppress = true;
    drag.axis ||= Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
    if (inspect || drag.axis !== 'x') return;
    rack.classList.add('is-dragging');
    const distance = dragDistance(width);
    position = clamp(drag.origin - dx / distance);
    speed = Math.max(-6, Math.min(6, (drag.prev - event.clientX) * 1000 / Math.max(1, event.timeStamp - drag.last) / distance));
    drag.last = event.timeStamp;
    drag.prev = event.clientX;
    if (Math.round(position) !== current) select(Math.round(position));
    move();
  });
  function release(event) {
    if (event && event.pointerId !== drag?.id) return;
    if (!drag) return;
    const moved = drag.axis === 'x' && !inspect;
    if (!event || event.type !== 'pointerup' || event.timeStamp - drag.last > 90 || reduced.matches) speed = 0;
    drag = null;
    rack.classList.remove('is-dragging');
    if (moved) select(Math.round(position + speed * .095));
    move();
  }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) rack.addEventListener(type, release);
  window.addEventListener('blur', () => release());
  root.addEventListener('wheel', event => {
    if (event.ctrlKey || event.metaKey || inspect || drag) return;
    const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY);
    if (!horizontal && !event.target.closest('.film-object')) return;
    event.preventDefault();
    const step = wheelStep(event, horizontal ? event.deltaX : event.deltaY);
    if (step) select(current + step);
  }, {passive:false});
  // After a fling Chrome can omit the first tap. Handle a short tap once,
  // before a synthetic click can hit a different button behind the detail.
  let tap;
  root.addEventListener('touchstart', event => {
    const button = event.target.closest('.film-stage button');
    const point = event.touches[0];
    tap = event.touches.length === 1 && button
      ? {button, x:point.clientX, y:point.clientY, time:event.timeStamp} : null;
  }, {passive:true});
  root.addEventListener('touchcancel', () => { tap = null; });
  root.addEventListener('touchend', event => {
    const start = tap;
    tap = null;
    const point = event.changedTouches[0];
    if (!start || !event.cancelable || event.timeStamp - start.time > 600 ||
        Math.hypot(point.clientX - start.x, point.clientY - start.y) >= 6 ||
        (suppress && rack.contains(start.button))) return;
    event.preventDefault();
    start.button.click();
  }, {passive:false});
  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const {film, filmAction, mode} = button.dataset;
    if (film !== undefined) {
      if (suppress && event.detail) return;
      if (+film === current) expand(!inspect);
      else select(+film);
    } else if (mode) {
      shelf = mode === 'shelf';
      root.dataset.view = mode;
      root.querySelectorAll('[data-mode]').forEach(el => el.setAttribute('aria-pressed', el.dataset.mode === mode));
      years.update(films[current].year, shelf);
      move();
    } else if (filmAction === 'previous') select(current - 1);
    else if (filmAction === 'next') select(current + 1);
    else if (filmAction === 'details') expand(true);
    else if (filmAction === 'close') expand(false);
    else if (filmAction === 'flip') {
      if (!flipped) warmBack();
      flipped = !flipped;
      button.setAttribute('aria-pressed', flipped);
      move();
    }
  });
  document.addEventListener('keydown', event => {
    if (document.querySelector('.fj-viewer[open]') || root.inert || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || drag) return;
    if (event.target !== document.body && !root.contains(event.target) && !event.target.closest('.collection-switch')) return;
    if (event.key === 'Escape' && inspect) expand(false);
    else if (!inspect && ['ArrowLeft','ArrowRight'].includes(event.key)) select(current + (event.key === 'ArrowRight' ? 1 : -1));
    else if (event.key === 'Enter' && event.target === document.body) expand(!inspect);
    else return;
    event.preventDefault();
  });

  const theme = document.querySelector('#themeToggle');
  if (theme) {
    const copy = theme.cloneNode(true);
    copy.removeAttribute('id');
    copy.setAttribute('aria-label','切换主题');
    copy.addEventListener('click', () => theme.click());
    find('.disc-bar').append(copy);
  }
  new ResizeObserver(() => {
    width = rack.clientWidth;
    height = rack.clientHeight;
    renderText();
    draw();
  }).observe(rack);
  function visibility() {
    if (!active || document.hidden) {
      release();
      cancelAnimationFrame(frame);
      frame = 0;
    } else move();
  }
  root.addEventListener('collectionenter', () => warmBack(350));
  if (linked >= 0) root.addEventListener('collectionenter', () => expand(true), {once:true});
  root.addEventListener('collectionshow', () => { active = true; visibility(); });
  root.addEventListener('collectionleave', () => { active = false; visibility(); });
  reduced.addEventListener('change', move);
  document.addEventListener('visibilitychange', visibility);
}
