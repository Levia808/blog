// Reuse a single local renderer. No network or per-frame round trips to the page.
let flightWorker, flightId = 0;
function createFlightWorker() {
  const src = URL.createObjectURL(new Blob(['(', flightRenderer.toString(), ')()'], { type: 'text/javascript' }));
  try { return new Worker(src); }
  finally { URL.revokeObjectURL(src); }
}

function startSwallow(layer, reduced, departing) {
  const id = ++flightId;
  let canvas = document.createElement('canvas');
  layer.append(canvas);
  let update, worker, ready = false, stopped = false;
  function sync() {
    if (stopped) return;
    const w = layer.clientWidth, h = layer.clientHeight;
    const density = Math.min(2, Math.max(1, devicePixelRatio), Math.sqrt(2200000 / (w * h)));
    update({ w, h, density, ready, hidden: document.hidden, reduced: reduced.matches, dark: document.documentElement.dataset.theme === 'dark' });
  }
  function fallback() {
    if (stopped) return;
    worker?.terminate();
    flightWorker = null;
    worker = null;
    const replacement = document.createElement('canvas');
    canvas.replaceWith(replacement);
    canvas = replacement;
    update = flightRenderer()(canvas, departing);
    sync();
  }
  if (canvas.transferControlToOffscreen && window.Worker && !reduced.matches) {
    try {
      worker = flightWorker ??= createFlightWorker();
      worker.onmessage = ({ data }) => {
        if (!stopped && data.id === id) departing(data.duration);
      };
      worker.onerror = fallback;
      const surface = canvas.transferControlToOffscreen();
      worker.postMessage({ surface, id }, [surface]);
      update = data => worker.postMessage(data);
    } catch { fallback(); }
  } else {
    update = flightRenderer()(canvas, departing);
  }
  const resize = new ResizeObserver(sync);
  resize.observe(layer);
  const theme = new MutationObserver(sync);
  theme.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  reduced.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  sync();
  return {
    ready() { ready = true; sync(); },
    stop() {
      stopped = true;
      resize.disconnect();
      theme.disconnect();
      reduced.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
      update(null);
      if (worker) worker.onmessage = worker.onerror = null;
      canvas.remove();
    }
  };
}
