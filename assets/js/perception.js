(() => {
  'use strict';

  const root = document.querySelector('.disc-archive');
  const find = selector => root.querySelector(selector);
  const action = name => find('[data-action="' + name + '"]');
  const albums = JSON.parse(find('#disc-data').textContent);
  const scene = find('.disc-scene');
  const stage = find('.disc-stage');
  const ruler = find('.disc-ruler');
  const titleButton = action('inspect');
  const noteElement = find('.disc-note');
  const sheet = find('.disc-sheet');
  const linerCover = find('.liner-cover img');
  const audio = find('audio');
  const status = find('.liner-player p');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const mobile = matchMedia('(max-width: 768px) and (min-height: 541px)');
  const loader = find('.disc-loading');
  const pad = n => String(n).padStart(2, '0');
  const time = s => Math.floor(s / 60) + ':' + pad(s % 60);
  const code = i => 'LV–' + String(i + 1).padStart(3, '0');
  const clamp = n => Math.max(0, Math.min(n, albums.length - 1));
  const text = (parent, tag, value) => {
    const el = document.createElement(tag);
    el.textContent = value;
    parent.append(el);
    return el;
  };

  let current = clamp(Number(root.dataset.start));
  let shelf = false;
  let inspect = false;
  let open = false;
  let yaw = 0;
  let pitch = 0;
  let drag = null;
  let dragFrame = 0;
  let width = stage.clientWidth, stageHeight = stage.clientHeight;
  let rulerYear, rulerShelf;
  let firstVisible = 0, lastVisible = -1;
  let caseHeight, size, center;
  let playRequest = 0;

  // The paper strip wraps from the front across the spine.
  const stock = ['#d1b99c', '#274b41', '#ded6b1', '#264c6c', '#191a1f', '#d4cfbd', '#814045', '#e6dec4', '#546679', '#dad5d3', '#5d4145', '#18191d', '#bd7c4b', '#e3e1da'];
  const models = albums.map((album, i) => {
    const el = find('#disc-case').content.firstElementChild.cloneNode(true);
    el.dataset.album = i;
    el.style.setProperty('--stock', stock[i % stock.length]);
    el.style.setProperty('--print', [1, 3, 4, 6, 8, 10, 11].includes(i) ? '#f4f4f4' : '#161618');
    const body = el.firstElementChild;
    const spine = body.querySelector('.jewel-spine');
    spine.firstElementChild.textContent = album.artist;
    spine.lastElementChild.textContent = album.title;
    const band = body.querySelector('.jewel-band');
    band.append(...Array.from(spine.children, node => node.cloneNode(true)));
    const back = band.cloneNode(true);
    back.classList.add('jewel-band-back');
    band.after(back);
    const img = body.querySelector('img');
    scene.append(el);

    return { el, body, img, disc: body.querySelector('.jewel-disc'), lid: body.querySelector('.jewel-lid') };
  });

  const years = new Map();
  const dates = albums.map(album => album.year);
  for (let y = Math.min(...dates) - 16; y <= Math.max(...dates) + 16; y++) {
    const tick = text(ruler, 'button', y);
    const choices = albums.flatMap((a, i) => a.year === y ? [i] : []);
    tick.disabled = !choices.length;
    tick.tabIndex = -1;
    if (choices.length) {
      tick.title = choices.map(i => albums[i].title).join(' / ');
      tick.addEventListener('click', () => select(choices[(choices.indexOf(current) + 1) % choices.length]));
    }
    years.set(y, tick);
  }

  // Key poses in case-height units: x, y, pitch, yaw, roll, scale.
  const wave = [
    [-2.96, -.82, -15, -81, 41, 1.09],
    [-2.27, -.59, -7, -79, 36, 1.07],
    [-1.58, -.36, 1, -76, 31, 1.05],
    [-.97, -.17, 13, -71, 28, 1.02],
    [-.45, -.02, 23, -66, 19, 1],
    [0, 0, 36, -48, 0, 1],
    [.38, .39, 25, -51, -24, .98],
    [.77, .61, 18, -54, -37, .95],
    [1.12, .71, 21, -62, -25, .93],
    [1.46, .8, 26, -61, -8, .91],
    [1.78, .88, 28, -65, 13, .89],
    [2.12, 1.05, 33, -68, 24, .88],
    [2.46, 1.22, 38, -71, 32, .87]
  ];

  function pose(d) {
    if (shelf) return [d * .335, 0, 0, 90 + d * 5.3, 0, 1 - Math.min(.22, Math.abs(d) * .032)];
    const k = Math.min(wave.length - 1, Math.max(0, d + 5));
    if (Number.isInteger(k)) return wave[k];
    const start = wave[Math.floor(k)];
    const end = wave[Math.ceil(k)];
    return start.map((v, n) => v + (end[n] - v) * (k % 1));
  }

  const place = (x, y, scale) => 'translate3d(' + x + 'px,' + y + 'px,0) scale(' + scale + ')';
  const rotate = (rx, ry, rz) => 'perspective(1720px) rotateZ(' + rz + 'deg) rotateX(' + rx + 'deg) rotateY(' + ry + 'deg)';

  // Only these surfaces use the light angle. Small changes can wait while
  // browsing, but inspection and the resting pose always use the exact angle.
  let scrollTimer;
  function reflect(model, ry, rz, moving = false) {
    const degrees = 132 + ry * .65 + rz * .4;
    if (model.shine === degrees || (moving && Math.abs(model.shine - degrees) < 10)) return;
    model.shine = degrees;
    model.lid.style.setProperty('--shine', degrees + 'deg');
    model.disc.style.setProperty('--shine', degrees + 'deg');
  }

  function settleLight() {
    scrollTimer = 0;
    if (inspect) return;
    for (let i = firstVisible; i <= lastVisible; i++) {
      if (!models[i].el.hasAttribute('data-visible')) continue;
      const [, , , ry, rz] = pose(i - current);
      reflect(models[i], ry, rz);
    }
  }

  function positionDetail() {
    reflect(models[current], yaw, 0);
    models[current].body.style.transform = place(open ? size * .47 : 0, center - stageHeight / 2, size / 400)
      + ' ' + rotate(pitch, yaw, 0);
  }

  const arrivals = [];
  function finishEntrance() {
    for (const animation of arrivals) animation.cancel();
    arrivals.length = 0;
  }

  function enterCases(width, height, baseline) {
    // Follow the same curve as browsing, starting just beyond the right edge.
    const edge = Math.max(width / (2 * height) + .7, wave.at(-1)[0] + .15);
    const path = [[edge, 1.1, 30, -72, 30, .86], ...wave.slice().reverse()];
    const cases = models.filter(({el, body}) => {
      if (!el.hasAttribute('data-visible')) return false;
      const bounds = body.getBoundingClientRect();
      return bounds.right > 0 && bounds.left < width;
    });
    cases.forEach(({el, body}, order) => {
      const stop = pose(Number(el.dataset.album) - current)[0];
      const distance = edge - stop;
      const timing = {
        delay: 70 + order * 110, duration: 470 + Math.min(490, distance * 105),
        easing: 'cubic-bezier(.22,.55,.26,1)', fill: 'backwards'
      };
      const frames = path.filter(([x]) => x >= stop).map(([x, y, rx, ry, rz, scale]) => ({
        offset: (edge - x) / distance,
        transform: place(x * height, y * height + baseline, scale * height / 400) + ' ' + rotate(rx, ry, rz)
      }));
      arrivals.push(body.animate(frames, timing));
      if (el.hasAttribute('aria-current')) {
        const reveal = {delay: timing.delay + timing.duration * .78, duration: 210, fill: 'backwards'};
        arrivals.push(find('.disc-caption').animate({opacity:[0, 1]}, reveal));
      }
    });
    if (arrivals.length) arrivals.at(-1).onfinish = () => { arrivals.length = 0; };
  }

  // Keep one extra case on either side ready for the next swipe.
  function positionCases(position) {
    const unit = caseHeight * (shelf ? 1.18 : 1);
    const left = shelf ? 7 : 5;
    const start = clamp(Math.floor(position) - left);
    const end = clamp(Math.ceil(position) + 7);
    for (let i = firstVisible; i <= lastVisible; i++) {
      if (i < start || i > end) models[i].el.removeAttribute('data-visible');
    }
    for (let i = start; i <= end; i++) {
      const {el, body} = models[i];
      const d = i - position;
      const detail = inspect && i === current;
      const fade = (shelf ? 5.5 : 4.6) - Math.abs(d);
      const edge = Math.min(d + left, 7 - d);
      const opacity = inspect && !detail ? 0 : Math.max(0, Math.min(1, edge, Math.max(.2, fade)));
      el.toggleAttribute('data-visible', opacity > 0);
      el.style.opacity = opacity;
      const depth = shelf ? Math.round(Math.abs(d)) : i;
      el.style.zIndex = detail ? albums.length + 1 : albums.length - depth;
      if (detail) {
        positionDetail();
        continue;
      }
      const [x, y, rx, ry, rz, scale] = pose(d);
      if (opacity > 0) reflect(models[i], ry, rz, !!(drag || scrollTimer));
      const offset = inspect ? Math.sign(d) * width : 0;
      body.style.transform = place(x * unit + offset, y * unit + center - stageHeight / 2, scale * unit / 400)
        + ' ' + rotate(rx, ry, rz);
    }
    firstVisible = start;
    lastVisible = end;
  }

  function layout(entering = false) {
    finishEntrance();
    const w = width, h = stageHeight;
    const phone = mobile.matches;
    const height = phone ? Math.min(w * .5, (h - 220) * .44, h * .30) : Math.min(h * .43, w * .33);
    const cy = phone ? (h - 210) * .49 + 19 : h * .398;
    caseHeight = height;
    size = Math.min(w * (open ? .418 : .73), h * (open ? .435 : .493));
    center = inspect ? h * (phone ? .44 : .49) : shelf ? h * (phone ? .385 : .475) : cy;
    positionCases(drag?.position ?? current);
    const year = albums[current].year;
    if (year !== rulerYear || shelf !== rulerShelf) {
      rulerYear = year;
      rulerShelf = shelf;
      years.forEach((tick, y) => {
        const d = y - year;
        const x = shelf ? 1.2 * d * d : 64 * d;
        const yOffset = shelf ? d * 56 : -.4 * d * d;
        tick.style.transform = 'translate(' + x + 'px,' + yOffset + 'px) rotate(' + (shelf ? -2.4 : -.72) * d + 'deg)';
        if (year === y) tick.setAttribute('aria-current', 'true');
        else tick.removeAttribute('aria-current');
        tick.tabIndex = y === albums[current].year ? 0 : -1;
      });
    }
    const length = albums[current].title.length;
    const factor = length > 22 ? .72 : length > 17 ? .86 : 1;
    find('.disc-info').style.setProperty('--title-size', Math.min(94, w * (phone ? .091 : .052) * factor, h * .094) + 'px');
    if (entering && height > 0) enterCases(w, height, cy - h / 2);
  }

  function render() {
    root.dataset.view = shelf ? 'shelf' : 'wave';
    root.toggleAttribute('data-inspect', inspect);
    root.toggleAttribute('data-open', open);
    root.toggleAttribute('data-rotated', !!(yaw || pitch));
    find('.disc-tools').hidden = !inspect;
    action('lid').textContent = open ? '合盖' : '开盖';
    action('lid').setAttribute('aria-pressed', open);
    root.querySelectorAll('[data-mode]').forEach(button => button.setAttribute('aria-pressed', button.dataset.mode === root.dataset.view));
    models.forEach((_, i) => updateCase(i));
    updateCaption();
    layout();
  }

  function updateCase(i) {
    const {el} = models[i];
    const active = i === current;
    if (active) el.setAttribute('aria-current', 'true');
    else el.removeAttribute('aria-current');
    el.tabIndex = active ? 0 : -1;
    el.inert = inspect && !active;
    const verb = active ? (inspect ? action('lid').textContent : '查看') : '选择';
    el.setAttribute('aria-label', verb + ' · ' + albums[i].title);
  }

  let outgoing, focusIn, noteMotion, noteTarget = '';
  let noteSequence = 0;
  function clearTitleMotion() {
    outgoing?.remove();
    outgoing = null;
    focusIn?.cancel();
    focusIn = null;
  }

  function changeTitle(title) {
    if (titleButton.textContent === title) return;
    // While both titles are defocused, retarget the incoming text in place.
    if (titleButton.textContent && !outgoing && !reduced.matches && titleButton.animate) {
      const style = getComputedStyle(titleButton);
      const old = document.createElement('span');
      old.className = 'disc-title-out';
      old.setAttribute('aria-hidden', 'true');
      old.textContent = titleButton.textContent;
      old.style.fontSize = style.fontSize;
      old.style.letterSpacing = style.letterSpacing;
      old.style.width = style.width;
      const start = {filter: style.filter, opacity: style.opacity};
      outgoing = old;
      titleButton.after(old);
      const fade = old.animate([
        start,
        {filter: 'blur(.095em)', opacity: Math.min(.84, +start.opacity), offset: .52},
        {filter: 'blur(.18em)', opacity: 0}
      ], {duration: 260, easing: 'cubic-bezier(.42,0,.65,1)', fill: 'forwards'});
      fade.onfinish = () => {
        old.remove();
        if (outgoing === old) outgoing = null;
      };
      focusIn?.cancel();
      focusIn = titleButton.animate([
        {filter: 'blur(.18em)', opacity: 0},
        {filter: 'blur(.085em)', opacity: .85, offset: .38},
        {filter: 'blur(0)', opacity: 1}
      ], {delay: 108, duration: 387, easing: 'cubic-bezier(.32,0,.2,1)', fill: 'backwards'});
    }
    titleButton.textContent = title;
    titleButton.title = title;
  }

  function changeNote(note) {
    if (note === noteTarget && note === noteElement.textContent) return;
    noteTarget = note;
    const sequence = ++noteSequence;
    noteMotion?.cancel();
    noteMotion = null;
    if (reduced.matches || !noteElement.animate || !noteElement.textContent || !noteElement.offsetWidth) {
      noteElement.textContent = note;
      return;
    }
    const fade = noteElement.animate([
      {filter:'blur(0)', opacity:1},
      {filter:'blur(.06em)', opacity:.78, offset:.48},
      {filter:'blur(.16em)', opacity:0}
    ], {duration:180, easing:'cubic-bezier(.42,0,.65,1)', fill:'forwards'});
    noteMotion = fade;
    fade.onfinish = () => {
      if (sequence !== noteSequence) return;
      fade.cancel();
      noteElement.textContent = note;
      const reveal = noteElement.animate([
        {filter:'blur(.14em)', opacity:0},
        {filter:'blur(.07em)', opacity:.82, offset:.36},
        {filter:'blur(0)', opacity:1}
      ], {duration:360, easing:'cubic-bezier(.32,0,.2,1)'});
      noteMotion = reveal;
      reveal.onfinish = () => {
        reveal.cancel();
        if (sequence === noteSequence) noteMotion = null;
      };
    };
  }

  function clearNoteMotion() {
    noteSequence++;
    noteMotion?.cancel();
    noteMotion = null;
    noteElement.textContent = noteTarget;
  }

  function updateCaption() {
    const album = albums[current];
    changeTitle(album.title);
    changeNote(album.note);
  }

  function select(i) {
    if (clamp(i) === current) return;
    const previous = current;
    const focus = document.activeElement?.classList.contains('jewel');
    const onYear = ruler.contains(document.activeElement);
    current = clamp(i);
    updateCase(previous);
    updateCase(current);
    updateCaption();
    layout();
    if (focus) models[current].el.focus({preventScroll:true});
    if (onYear) years.get(albums[current].year).focus({preventScroll:true});
  }

  function setInspection(value) {
    clearTitleMotion();
    inspect = value;
    open = false;
    yaw = pitch = 0;
    render();
    models[current].el.focus({preventScroll:true});
  }

  function stopPreview() {
    playRequest++;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    audio.hidden = true;
    status.textContent = '';
  }

  linerCover.addEventListener('error', () => { linerCover.parentElement.hidden = true; });

  function populateLiner() {
    const album = albums[current];
    linerCover.parentElement.hidden = false;
    linerCover.src = album.cover;
    find('#liner-title').textContent = album.title;
    find('.liner-byline').textContent = album.artist + ' · ' + album.year + ' · ' + code(current);
    find('#disc-sheet-title').textContent = album.kind === 'single' ? '单曲' : '专辑与曲目';
    find('.liner-note').textContent = album.detail || album.note;
    const link = find('.liner-album');
    link.hidden = !album.id;
    if (album.id) link.href = 'https://music.163.com/album?id=' + album.id;
    const list = find('.liner-list ol');
    list.replaceChildren();
    album.tracks.forEach((track, i) => {
      const li = text(list, 'li', '');
      const play = text(li, 'button', '');
      play.setAttribute('aria-label', '试听 ' + track.name);
      text(play, 'span', pad(i + 1));
      play.append(find('#disc-play').content.cloneNode(true));
      const title = text(play, 'span', '');
      text(title, 'b', track.name);
      text(title, 'small', track.artist);
      text(li, 'span', track.seconds ? time(track.seconds) : '—');
      play.addEventListener('click', () => preview(track));
      if (track.id.startsWith('library:')) {
        text(li, 'small', '音乐库');
        return;
      }
      const link = text(li, 'a', '原曲');
      link.href = 'https://music.163.com/song?id=' + track.id;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.setAttribute('aria-label', '在网易云音乐打开 ' + track.name);
    });
  }

  // The archive can use a different playlist from the site's floating player.
  let playlistRequest;
  async function findSource(id) {
    const cfg = window.__FLOAT_PLAYER_CONFIG || {};
    if (id.startsWith('library:')) {
      const response = await fetch(cfg.libraryUrl || '/published-music.json', {cache:'no-store', signal:AbortSignal.timeout(10000)});
      if (!response.ok) return;
      return (await response.json()).find(track => track.id === id);
    }
    const playlist = root.dataset.playlist;
    if (!playlist || !cfg.proxyBase) return;
    if (!playlistRequest) {
      const url = new URL('/api/netease/playlist', cfg.proxyBase);
      url.search = new URLSearchParams({id:playlist, limit:200, level:cfg.level || 'higher'});
      playlistRequest = fetch(url, {credentials:'omit', signal:AbortSignal.timeout(65000)})
        .then(response => {
          if (!response.ok) throw new Error('Playlist unavailable');
          return response.json();
        }).catch(error => { playlistRequest = null; throw error; });
      setTimeout(() => { playlistRequest = null; }, 5 * 60 * 1000);
    }
    return (await playlistRequest).tracks.find(track => String(track.id) === id);
  }

  function unavailable() {
    status.textContent = status.dataset.library === 'true' ? '这首歌暂时无法播放。' : '暂时无法试听，可通过「原曲」前往网易云音乐。';
    audio.hidden = true;
  }

  async function preview(track) {
    const token = ++playRequest;
    audio.pause();
    audio.hidden = true;
    status.dataset.library = track.id.startsWith('library:');
    status.textContent = '正在加载 ' + track.name + '…';
    try {
      const source = await findSource(track.id);
      if (token !== playRequest) return;
      if (!source || !/^https:\/\//i.test(source.url)) return unavailable();
      const other = window.FloatPlayer?.audio;
      if (other) {
        other.addEventListener('play', pausePreview);
        if (!other.paused) other.pause();
      }
      audio.src = source.url;
      audio.hidden = false;
      status.textContent = track.name + ' · ' + track.artist;
      await audio.play();
    } catch (error) {
      if (token !== playRequest) return;
      if (error.name === 'NotAllowedError') status.textContent = '请点击播放器开始试听。';
      else unavailable();
    }
  }

  function pausePreview() { audio.pause(); }
  audio.addEventListener('play', () => {
    const player = window.FloatPlayer?.audio;
    if (player && !player.paused) player.pause();
  });
  audio.addEventListener('error', () => { if (audio.hasAttribute('src')) unavailable(); });

  function toggleLid() {
    open = !open;
    yaw = pitch = 0;
    render();
  }

  function turn(degrees) {
    open = false;
    yaw += degrees;
    pitch = 0;
    render();
  }

  sheet.addEventListener('close', stopPreview);
  stage.addEventListener('focusin', finishEntrance);
  reduced.addEventListener('change', finishEntrance);
  reduced.addEventListener('change', clearTitleMotion);
  reduced.addEventListener('change', clearNoteMotion);
  let suppressClick = false;
  root.addEventListener('click', event => {
    if (event.target === sheet && event.clientY < sheet.getBoundingClientRect().top) sheet.close();
    const button = event.target.closest('button');
    if (!button) return;
    const {mode, action, album} = button.dataset;
    if (mode) {
      shelf = mode === 'shelf';
      render();
    } else if (album !== undefined) {
      if (suppressClick && event.detail && scene.contains(button)) return;
      const next = Number(album);
      if (next !== current) select(next);
      else if (inspect) toggleLid();
      else setInspection(true);
    } else if (action === 'inspect') setInspection(true);
    else if (action === 'back') setInspection(false);
    else if (action === 'flip') turn(180);
    else if (action === 'lid') toggleLid();
    else if (action === 'close') sheet.close();
    else if (action === 'tracks') {
      populateLiner();
      sheet.showModal();
      sheet.scrollTop = 0;
    }
  });

  scene.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary) return;
    finishEntrance();
    if (scrollTimer) {
      clearTimeout(scrollTimer);
      settleLight();
    }
    suppressClick = false;
    // Keep the release on the original case even if it rotates out from under the pointer.
    const target = event.target.closest('.jewel') || scene;
    target.setPointerCapture(event.pointerId);
    drag = {id: event.pointerId, x: event.clientX, y: event.clientY, yaw, pitch, position: current};
  });

  // Keep only the latest input sample for the next display refresh.
  function drawDrag() {
    dragFrame = 0;
    if (inspect) {
      root.toggleAttribute('data-rotated', !!(yaw || pitch));
      positionDetail();
    } else {
      positionCases(drag.position);
    }
  }

  scene.addEventListener('pointermove', event => {
    if (!drag) return;
    if (drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!suppressClick) {
      if (Math.hypot(dx, dy) < 6) return;
      suppressClick = true;
      if (inspect || event.pointerType !== 'mouse') scene.classList.add('is-dragging');
    }
    if (inspect) {
      yaw = drag.yaw + dx * .65;
      pitch = Math.max(-85, Math.min(85, drag.pitch - dy * .5));
    } else if (event.pointerType !== 'mouse') {
      drag.position = clamp(current - dx / Math.min(145, width / 4));
    } else return;
    if (!dragFrame) dragFrame = requestAnimationFrame(drawDrag);
  });

  function endDrag(event) {
    if (!drag || drag.id !== event.pointerId) return;
    if (dragFrame) {
      cancelAnimationFrame(dragFrame);
      dragFrame = 0;
      if (inspect) drawDrag();
    }
    const position = drag.position;
    drag = null;
    scene.classList.remove('is-dragging');
    if (suppressClick && !inspect && event.pointerType !== 'mouse') {
      const next = event.type === 'pointerup' ? Math.round(position) : current;
      if (next === current) positionCases(current);
      else select(next);
    }
  }
  scene.addEventListener('pointerup', endDrag);
  scene.addEventListener('pointercancel', endDrag);
  scene.addEventListener('lostpointercapture', endDrag);

  // Separate mouse notches from small, decaying trackpad deltas.
  let accumulated = 0, lastWheel = -Infinity, lastStep = -Infinity, lastDelta = 0;
  stage.addEventListener('wheel', event => {
    if (inspect || drag || event.ctrlKey || event.metaKey || sheet.open || !event.deltaY ||
        Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    event.preventDefault();
    if (root.hasAttribute('data-loading')) return;
    const delta = event.deltaY;
    const now = event.timeStamp;
    const fresh = now - lastWheel > 155 || lastDelta * delta < 0;
    const notch = event.deltaMode !== 0 || Math.abs(delta) >= 80;
    const tail = now - lastWheel < 45 && Math.abs(delta) < Math.abs(lastDelta);
    lastWheel = now;
    lastDelta = delta;
    if (fresh) {
      accumulated = 0;
      lastStep = -Infinity;
    } else if (now - lastStep < (notch ? 45 : 230) || (tail && !accumulated)) return;
    accumulated += delta;
    if (!notch && Math.abs(accumulated) < 38) return;
    accumulated = 0;
    lastStep = now;
    const next = clamp(current + Math.sign(delta));
    if (next === current) return;
    clearTimeout(scrollTimer);
    scrollTimer = reduced.matches ? 0 : setTimeout(settleLight, 165);
    select(next);
  }, {passive:false});

  document.addEventListener('keydown', event => {
    if (root.hasAttribute('data-loading') || sheet.open || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || drag) return;
    if (event.target !== document.body && !root.contains(event.target)) return;
    if (event.target.closest('audio, input, textarea, [contenteditable]')) return;
    if (event.key === 'Escape' && inspect) setInspection(false);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const step = event.key === 'ArrowLeft' ? -1 : 1;
      if (inspect) turn(step * 30);
      else select(current + step);
    } else if (event.key === 'Enter' && event.target === document.body) {
      if (inspect) toggleLid();
      else setInspection(true);
    } else return;
    event.preventDefault();
  });

  // A fling on the stage can otherwise swallow the next tap on a control.
  stage.addEventListener('touchmove', event => {
    if (event.cancelable && event.touches.length === 1 && scene.contains(event.target)) {
      event.preventDefault();
    }
  }, {passive:false});

  function finishLoading() {
    if (!root.hasAttribute('data-loading')) return;
    clearTimeout(deadline);
    // Keep a stalled request alive so its artwork can replace the stock print.
    for (const {img} of models) {
      if (!img.complete) img.style.background = 'url("' + img.dataset.fallback + '") center / cover';
    }
    root.removeAttribute('data-loading');
    scene.inert = false;
    layout(!reduced.matches && !!scene.animate);
    setTimeout(() => { loader.hidden = true; }, reduced.matches ? 0 : 280);
  }

  render();
  new ResizeObserver(([entry]) => {
    const rect = entry.contentRect;
    if (width === rect.width && stageHeight === rect.height) return;
    width = rect.width;
    stageHeight = rect.height;
    layout();
  }).observe(stage);

  // The blog warms three covers. Prioritize the opening wave on the archive itself.
  const counter = loader.querySelector('strong');
  const target = Math.ceil(models.length * .85);
  const deadline = setTimeout(finishLoading, 6500);
  let loaded = 0, pendingWave = 0, minimumElapsed = reduced.matches;
  function checkReady() {
    if (minimumElapsed && !pendingWave && loaded >= target) finishLoading();
  }
  if (!minimumElapsed) setTimeout(() => {
    minimumElapsed = true;
    checkReady();
  }, 1500);
  models.forEach(async ({el, img}, i) => {
    const inWave = el.hasAttribute('data-visible');
    if (inWave) pendingWave++;
    img.fetchPriority = Math.abs(i - current) <= 2 ? 'high' : inWave ? 'auto' : 'low';
    img.decoding = 'async';
    img.src = albums[i].cover;
    try {
      await img.decode();
    } catch {
      img.src = img.dataset.fallback;
      try { await img.decode(); } catch { img.hidden = true; }
    }
    img.style.removeProperty('background');
    if (inWave) pendingWave--;
    counter.textContent = pad(++loaded) + ' / ' + pad(models.length);
    checkReady();
  });
})();
