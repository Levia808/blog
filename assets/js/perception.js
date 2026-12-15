(() => {
  'use strict';

  const root = document.querySelector('.disc-archive');
  if (!root) return;
  const {place, wave, rotate, reduced, mobile, light, dragDistance} = perceptionSpace;
  const pose = d => perceptionSpace.pose(d, shelf);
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
  const {changeTitle, changeNote, clearTitleMotion} = perceptionSpace.lettering(titleButton, noteElement);
  const years = perceptionSpace.yearScale(ruler, albums, () => current, select);
  const wheelStep = perceptionSpace.wheelSteps();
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

  // Only these surfaces use the light angle. Small changes can wait while
  // browsing, but inspection and the resting pose always use the exact angle.
  let scrollTimer;
  function reflect(model, ry, rz, moving = false) {
    const degrees = light(ry, rz);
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
    years.update(albums[current].year, shelf);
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
    if (onYear) years.focus(albums[current].year);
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

  // Switching sections dismisses the modal layer only. Keep the live audio node.
  let suspended = false, sectionClose = false;
  sheet.addEventListener('close', () => {
    if (!sectionClose) stopPreview();
    sectionClose = false;
  });
  root.addEventListener('collectionleave', () => {
    if (drag) endDrag({pointerId:drag.id, pointerType:'touch', type:'pointercancel'});
    if (sheet.open) {
      suspended = sectionClose = true;
      sheet.close();
    }
  });
  root.addEventListener('collectionenter', () => {
    if (suspended) {
      suspended = false;
      sheet.showModal();
    }
  });
  stage.addEventListener('focusin', finishEntrance);
  reduced.addEventListener('change', finishEntrance);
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
      // An upward swipe belongs to collection navigation, even if it drifts.
      drag.axis ||= Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
      if (drag.axis === 'y') return;
      drag.position = clamp(current - dx / dragDistance(width));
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

  stage.addEventListener('wheel', event => {
    if (inspect || drag || event.ctrlKey || event.metaKey || sheet.open || !event.deltaY ||
        Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    if (!event.target.closest?.('.jewel[data-visible]')) return;
    event.preventDefault();
    if (root.hasAttribute('data-loading')) return;
    const step = wheelStep(event, event.deltaY);
    if (!step) return;
    const next = clamp(current + step);
    if (next === current) return;
    clearTimeout(scrollTimer);
    scrollTimer = reduced.matches ? 0 : setTimeout(settleLight, 165);
    select(next);
  }, {passive:false});

  document.addEventListener('keydown', event => {
    if (root.inert || root.hasAttribute('data-loading') || sheet.open || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || drag) return;
    if (event.target !== document.body && !root.contains(event.target) && !event.target.closest('.collection-switch')) return;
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
