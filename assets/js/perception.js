(() => {
  'use strict';

  const root = document.querySelector('.disc-archive');
  const find = selector => root.querySelector(selector);
  const action = name => find('[data-action="' + name + '"]');
  const albums = JSON.parse(find('#disc-data').textContent);
  const scene = find('.disc-scene');
  const stage = find('.disc-stage');
  const ruler = find('.disc-ruler');
  const pointer = find('.disc-pointer');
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
  const duration = album => album.tracks.every(t => t.seconds > 0) ? ' · ' + time(album.tracks.reduce((sum, t) => sum + t.seconds, 0)) : '';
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
    img.addEventListener('error', () => { img.hidden = true; });
    scene.append(el);

    return { el, body, img };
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
    [2.12, 1.05, 33, -68, 24, .88]
  ];

  function pose(d) {
    if (shelf) return [d * .335, 0, 0, 90 + d * 5.3, 0, 1 - Math.min(.22, Math.abs(d) * .032)];
    const k = Math.min(wave.length - 1, Math.max(0, d + 4));
    const start = wave[Math.floor(k)];
    const end = wave[Math.ceil(k)];
    return start.map((v, n) => v + (end[n] - v) * (k % 1));
  }

  function loadCover(i, priority) {
    const {img} = models[i];
    if (img.hasAttribute('src')) return;
    img.fetchPriority = priority;
    img.decoding = 'async';
    img.src = albums[i].cover;
  }

  function orient(body, rx, ry, rz) {
    body.style.transform = 'perspective(1720px) rotateZ(' + rz + 'deg) rotateX(' + rx + 'deg) rotateY(' + ry + 'deg)';
    body.style.setProperty('--shine', (132 + ry * .65 + rz * .4) + 'deg');
  }

  function layout(position = current) {
    const w = stage.clientWidth, h = stage.clientHeight;
    const phone = mobile.matches;
    const height = phone ? Math.min(w * .5, (h - 220) * .44, h * .30) : Math.min(h * .43, w * .33);
    const cy = phone ? (h - 210) * .49 + 19 : h * .398;
    const size = Math.min(w * (open ? .418 : .73), h * (open ? .435 : .493));
    const center = inspect ? h * (phone ? .44 : .49) : shelf ? h * (phone ? .385 : .475) : cy;

    models.forEach(({el, body}, i) => {
      const d = i - position;
      const active = i === current;
      let [x, y, rx, ry, rz, scale] = pose(d);
      const unit = shelf ? height * 1.18 : height;
      x *= unit;
      y *= unit;
      scale *= unit / 400;
      const visible = shelf ? Math.abs(d) < 7 : d >= -4 && d <= 6;
      // Leave one case of overscan for the next notch on narrow screens.
      if (visible && !root.hasAttribute('data-loading') && Math.abs(x) < w / 2 + unit) {
        loadCover(i, Math.abs(d) <= 2 ? 'high' : 'low');
      }
      if (inspect && active) {
        x = open ? size * .47 : 0;
        y = 0;
        rx = pitch;
        ry = yaw;
        rz = 0;
        scale = size / 400;
      } else if (inspect) {
        x += Math.sign(d) * w;
      }
      el.toggleAttribute('data-visible', visible || active);
      el.style.opacity = inspect && !active ? 0 : Math.min(1, Math.max(.2, (shelf ? 5.5 : 4.6) - Math.abs(d)));
      el.style.zIndex = inspect && active ? 100 : shelf ? 40 - Math.round(Math.abs(d)) : albums.length - i;
      el.style.transform = 'translate3d(' + x + 'px,' + (y + center - h / 2) + 'px,0) scale(' + scale + ')';
      orient(body, rx, ry, rz);
    });

    const anchor = w / 2 + (inspect ? size * .41 : shelf ? 0 : height * .37);
    const rise = inspect ? size * (phone ? .54 : .38) : shelf ? height * .47 : height * .64;
    if (phone) {
      const spine = shelf && !inspect;
      pointer.style.left = (spine ? w / 2 - Math.min(w * .097, 54) : anchor - 66) + 'px';
      pointer.style.top = Math.max(60, center - rise - (spine ? 5 : 32)) + 'px';
    } else {
      pointer.style.left = Math.min(w - 200, anchor + 72) + 'px';
      pointer.style.top = Math.max(64, center - rise) + 'px';
    }
    const year = albums[Math.round(position)].year;
    years.forEach((tick, y) => {
      const d = y - year;
      const x = shelf ? 1.2 * d * d : 64 * d;
      const yOffset = shelf ? d * 56 : -.4 * d * d;
      tick.style.transform = 'translate(' + x + 'px,' + yOffset + 'px) rotate(' + (shelf ? -2.4 : -.72) * d + 'deg)';
      if (year === y) tick.setAttribute('aria-current', 'true');
      else tick.removeAttribute('aria-current');
      tick.tabIndex = y === albums[current].year ? 0 : -1;
    });
    const length = albums[current].title.length;
    const factor = length > 22 ? .72 : length > 17 ? .86 : 1;
    find('.disc-info').style.setProperty('--title-size', Math.min(94, w * (phone ? .091 : .052) * factor, h * .094) + 'px');
  }

  function render() {
    const album = albums[current];
    root.dataset.view = shelf ? 'shelf' : 'wave';
    root.toggleAttribute('data-inspect', inspect);
    root.toggleAttribute('data-open', open);
    root.toggleAttribute('data-rotated', !!(yaw || pitch));
    find('.disc-tools').hidden = !inspect;
    action('lid').textContent = open ? '合盖' : '开盖';
    action('lid').setAttribute('aria-pressed', open);
    root.querySelectorAll('[data-mode]').forEach(button => button.setAttribute('aria-pressed', button.dataset.mode === root.dataset.view));
    pointer.querySelector('span').textContent = inspect ? '拖动旋转 360°' : album.caption || album.artist;
    pointer.querySelector('small').textContent = inspect ? '轻点开盖' : album.year + (album.kind === 'single' ? ' · SINGLE' : ' · 120 MM CD');
    const meta = [pad(current + 1) + ' / ' + pad(albums.length), album.artist, code(current), (album.kind === 'single' ? '单曲' : '选曲 ' + album.tracks.length) + duration(album)];
    Array.from(find('.disc-meta').children).forEach((child, i) => child.textContent = meta[i]);
    action('inspect').textContent = album.title;
    action('inspect').title = album.title;
    find('.disc-note').textContent = album.note;
    models.forEach(({el}, i) => {
      const active = i === current;
      if (active) el.setAttribute('aria-current', 'true');
      else el.removeAttribute('aria-current');
      el.tabIndex = active ? 0 : -1;
      el.inert = inspect && !active;
      const verb = active ? (inspect ? action('lid').textContent : '查看') : '选择';
      el.setAttribute('aria-label', verb + ' · ' + albums[i].title);
    });
    layout();
  }

  function select(i) {
    const focus = document.activeElement?.classList.contains('jewel');
    const onYear = ruler.contains(document.activeElement);
    current = clamp(i);
    render();
    if (focus) models[current].el.focus({preventScroll:true});
    if (onYear) years.get(albums[current].year).focus({preventScroll:true});
  }

  function setInspection(value, album = current) {
    current = album;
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
    suppressClick = false;
    // Keep the release on the original case even if it rotates out from under the pointer.
    const target = event.target.closest('.jewel') || scene;
    target.setPointerCapture(event.pointerId);
    drag = {id: event.pointerId, x: event.clientX, y: event.clientY, yaw, pitch, position: current};
  });

  scene.addEventListener('pointermove', event => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!suppressClick) {
      if (Math.hypot(dx, dy) < 6) return;
      suppressClick = true;
      if (inspect || event.pointerType !== 'mouse') scene.classList.add('is-dragging');
    }
    if (inspect) {
      yaw = drag.yaw + dx * .65;
      pitch = Math.max(-85, Math.min(85, drag.pitch - dy * .5));
      root.toggleAttribute('data-rotated', !!(yaw || pitch));
      orient(models[current].body, pitch, yaw, 0);
    } else if (event.pointerType !== 'mouse') {
      drag.position = clamp(current - dx / Math.min(145, stage.clientWidth / 4));
      layout(drag.position);
    }
  });

  function endDrag(event) {
    if (!drag || drag.id !== event.pointerId) return;
    const position = drag.position;
    drag = null;
    scene.classList.remove('is-dragging');
    if (suppressClick && !inspect && event.pointerType !== 'mouse') {
      select(event.type === 'pointerup' ? Math.round(position) : current);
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
    finishLoading();
    select(current + Math.sign(delta));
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
    root.removeAttribute('data-loading');
    scene.inert = false;
    layout();
    setTimeout(() => { loader.hidden = true; }, reduced.matches ? 0 : 280);
  }

  // Only the three preloaded covers belong on the critical path.
  const first = [current, current - 1, current + 1].filter(i => models[i]);
  let loaded = 0;
  const covers = first.map(async i => {
    loadCover(i, 'high');
    try {
      await models[i].img.decode();
    } catch {
      models[i].img.hidden = true;
    }
    loaded++;
    loader.querySelector('strong').textContent = pad(loaded) + ' / ' + pad(first.length);
  });
  render();
  new ResizeObserver(() => layout()).observe(stage);
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const ready = Promise.all(covers).then(() => {
    for (const i of [current - 2, current + 2]) {
      if (models[i]) loadCover(i, 'auto');
    }
  });
  Promise.all([ready, wait(reduced.matches ? 0 : 700)]).then(finishLoading);
  setTimeout(finishLoading, 3500);
})();
