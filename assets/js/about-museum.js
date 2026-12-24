// The original dock owns all controls except the blog's previous/next buttons.
(() => {
  const root = document.documentElement;
  const send = message => parent.postMessage(message, '*');
  let ready = false;
  window.museumFullscreen = false;

  function positionSwitcher() {
    const dock = document.querySelector('.dock');
    if (!dock || dock.inert) {
      send({type: 'museum:dock', hidden: true});
      return;
    }
    const tools = dock.querySelector('.scene-tools');
    const glass = dock.querySelector('.museum-switch');
    const { bottom, height } = getComputedStyle(tools);
    Object.assign(glass.style, { bottom, height });
    const rect = glass.getBoundingClientRect();
    send({
      type: 'museum:dock',
      right: innerWidth - rect.right, bottom: parseFloat(bottom),
      width: rect.width, height: rect.height,
      open: !!dock.querySelector('.popup[data-open=true]')
    });
  }

  // React mounts the dock only after the first WebGL frame succeeds.
  window.syncMuseum = () => {
    if (document.querySelector('.loading button')) {
      send('about-scene:error');
      return;
    }
    if (!ready && document.querySelector('.dock')) {
      ready = true;
      delete window.museumMaps;
      send('about-scene:ready');
    }
    if (ready) positionSwitcher();
  };
  window.addEventListener('resize', positionSwitcher);
  window.addEventListener('message', event => {
    if (event.source !== parent) return;
    const data = event.data;
    if (data?.type === 'scene-ui:state') {
      root.dataset.theme = data.dark ? 'dark' : 'light';
      root.toggleAttribute('data-full', data.full);
      window.museumFullscreen = data.full;
      document.dispatchEvent(new Event('fullscreenchange'));
      positionSwitcher();
    }
    if (data?.type === 'museum:key') {
      document.dispatchEvent(new KeyboardEvent('keydown', {key: data.key}));
    }
  });
})();
