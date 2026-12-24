// The toolbar persists while only the active scene owns a settings panel.
function sceneToolbar(main, controls, apple, resetView) {
  const tools = controls.querySelector('.scene-tools');
  const settings = tools.querySelector('[data-tool="settings"]');
  const full = tools.querySelector('[data-tool="full"]');
  const playback = tools.querySelector('[data-tool="pause"]');
  const panel = main.querySelector('#scene-panel');
  const spin = panel.querySelector('#apple-spin');
  const speed = panel.querySelector('#apple-speed');
  const status = controls.querySelector('[role="status"]');
  const root = document.documentElement;
  let frame, open = false;
  const dock = [tools, controls.querySelector('.scene-switch')];
  const isMuseum = () => frame?.parentElement?.id === 'museum-scene';
  // The museum paints rain and snow on the glass behind the real, accessible buttons.
  function syncWeather() {
    if (!isMuseum()) return;
    const bounds = frame.getBoundingClientRect();
    // The glass rests on the shared baseline, even when the buttons slide back in.
    const top = controls.getBoundingClientRect().top - bounds.top;
    const surfaces = controls.inert ? [] : dock.map(element => {
      const box = element.getBoundingClientRect();
      return [box.x - bounds.x, top, box.width, box.height];
    });
    send({ type: 'scene-ui:surfaces', surfaces });
  }
  const glassObserver = new ResizeObserver(syncWeather);

  function setSpin() {
    apple.autoRotate = spin.checked;
    speed.disabled = !spin.checked;
    apple.rotationPerSecond = speed.value + 'deg';
    speed.nextElementSibling.textContent = speed.value + '°/s';
  }
  spin.onchange = speed.oninput = setSpin;
  apple.addEventListener('dblclick', () => action('reset'));
  function send(message) {
    frame?.contentWindow?.postMessage(message, '*');
  }
  function setPlayback(paused) {
    playback.inert = typeof paused !== 'boolean';
    if (playback.inert) return;
    const subject = isMuseum() ? '自动环绕' : frame.parentElement.id === 'hill-scene' ? '昼夜循环' : '场景动态';
    const label = (paused ? (isMuseum() ? '开启' : '播放') : '暂停') + subject;
    playback.toggleAttribute('data-paused', paused);
    playback.setAttribute('aria-label', label);
    playback.title = label + ' (空格)';
  }
  function sync(focus = false) {
    const expanded = document.fullscreenElement === main;
    full.setAttribute('aria-pressed', String(expanded));
    full.setAttribute('aria-label', expanded ? '退出全屏' : '全屏');
    full.title = full.getAttribute('aria-label') + ' (F)';
    settings.setAttribute('aria-expanded', String(open));
    panel.inert = !open || !!frame;
    panel.toggleAttribute('data-full', expanded);
    if (frame) {
      if (focus && open) frame.focus({ preventScroll: true });
      send({ type: 'scene-ui:state', dark: root.dataset.theme === 'dark', full: expanded, open, focus });
      syncWeather();
    } else if (focus && open) {
      requestAnimationFrame(() => {
        if (open && !panel.inert) panel.querySelector('.panel-close').focus({ preventScroll: true });
      });
    }
  }
  function close(restoreFocus = false) {
    if (!open) return;
    open = false;
    sync();
    if (restoreFocus) settings.focus({ preventScroll: true });
  }
  function action(command, keyboard = false) {
    if (tools.inert) return;
    if (isMuseum() && (command === 'photo' || controls.hasAttribute('data-photo'))) {
      if (command === 'photo' || command === 'close') send('scene-ui:photo');
      return;
    }
    if (command === 'hide') {
      close();
      controls.inert = !controls.inert;
      syncWeather();
      if (!controls.inert && keyboard) settings.focus({ preventScroll: true });
      return;
    }
    if (controls.inert) {
      controls.inert = false;
      syncWeather();
    }
    if (command === 'outside' || command === 'close') {
      close(command === 'close');
    } else if (command === 'settings') {
      open = !open;
      sync(keyboard);
      if (!open) settings.focus({ preventScroll: true });
    } else if (command === 'reset') {
      close();
      if (frame) send('scene-ui:reset');
      else {
        spin.checked = false;
        setSpin();
        apple.resetTurntableRotation?.();
        resetView();
      }
    } else if (command === 'pause') {
      if (frame) send('scene-ui:pause');
      else spin.click();
    } else if (command === 'full' && !full.hidden) {
      close();
      const request = document.fullscreenElement ? document.exitFullscreen() : main.requestFullscreen();
      request.catch(() => { status.textContent = '当前浏览器无法进入全屏'; });
    }
  }

  full.hidden = !document.fullscreenEnabled;
  document.addEventListener('fullscreenchange', () => sync());
  new MutationObserver(() => sync()).observe(root, { attributeFilter: ['data-theme'] });
  panel.querySelector('.panel-close').onclick = () => action('close');
  panel.querySelector('.panel-hide').onclick = () => action('hide');
  tools.addEventListener('click', event => {
    const button = event.target.closest('[data-tool]');
    if (button) action(button.dataset.tool, event.detail === 0);
  });
  document.addEventListener('pointerdown', event => {
    if (!tools.contains(event.target) && !panel.contains(event.target)) action('outside');
  }, true);
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
    if (event.target !== document.body && !main.contains(event.target)) return;
    if (event.target.closest('input,select,textarea,[contenteditable]') && event.key !== 'Escape') return;
    if (event.key === ' ' && event.target.closest('button')) return;
    const command = { s: 'settings', r: 'reset', home: 'reset', f: 'full', h: 'hide', escape: 'close', ' ': 'pause', p: isMuseum() && 'photo' }[event.key.toLowerCase()];
    if (command) {
      event.preventDefault();
      action(command, true);
    }
  });
  window.addEventListener('message', event => {
    if (!frame || event.source !== frame.contentWindow) return;
    if (isMuseum() && event.data?.type === 'scene-ui:photo') {
      close();
      controls.inert = event.data.active === true;
      controls.toggleAttribute('data-photo', controls.inert);
      syncWeather();
    }
    if (isMuseum() && event.data === 'museum:glass') controls.setAttribute('data-weather', '');
    if (event.data?.type === 'scene-ui:playback') setPlayback(event.data.paused);
    if (typeof event.data === 'string' && event.data.startsWith('scene-ui:')) action(event.data.slice(9), true);
  });

  return {
    dismiss() {
      close();
      glassObserver.disconnect();
      controls.removeAttribute('data-weather');
      controls.removeAttribute('data-photo');
      tools.inert = true;
      controls.inert = false;
      frame = null;
    },
    show(activeFrame) {
      frame = activeFrame;
      if (isMuseum()) [frame, ...dock].forEach(element => glassObserver.observe(element));
      if (!frame) setPlayback(null);
      tools.inert = false;
      sync();
    }
  };
}
