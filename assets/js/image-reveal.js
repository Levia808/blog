(() => {
  if (!('IntersectionObserver' in window) || !('ResizeObserver' in window)) return;

  const selector = 'img:is(#main *, .glightbox-container *)';
  const staticImages = '[data-image-reveal="off"], [contenteditable], [class*="avatar" i], [id*="avatar" i], .note-identity';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const visible = new WeakSet();
  const revealed = new WeakMap();
  const palettes = new Map();
  const layers = new Map();
  const timing = {hold: 520, refine: 1300, fade: 165, refresh: 125, scatter: .21};
  const mosaic = {first: 48, last: 2, steps: 6};
  let frame = 0;

  function coverPalette(image) {
    return (image.dataset.imagePalette || '').match(/#[a-f\d]{6}\b/gi) || [];
  }

  function dominantColors(image) {
    const sample = document.createElement('canvas');
    sample.width = sample.height = 48;
    const context = sample.getContext('2d');
    context.drawImage(image, 0, 0, sample.width, sample.height);
    const {data} = context.getImageData(0, 0, sample.width, sample.height);
    const groups = new Map();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
      if (!groups.has(key)) groups.set(key, {count: 0, r: 0, g: 0, b: 0});
      const group = groups.get(key);
      group.count++;
      group.r += r;
      group.g += g;
      group.b += b;
    }
    return [...groups.values()].sort((a, b) => b.count - a.count).slice(0, 4)
      .map(({count, r, g, b}) => `rgb(${r / count}, ${g / count}, ${b / count})`);
  }

  async function imagePalette(image, source) {
    try {
      return dominantColors(image);
    } catch {
      // The original img may have loaded without CORS permission for pixel reads.
      if (!/^https?:/.test(source) || !window.createImageBitmap || !AbortSignal.timeout) return [];
      try {
        const response = await fetch(source, {
          signal: AbortSignal.timeout(350), referrerPolicy: image.referrerPolicy,
          credentials: image.crossOrigin === 'use-credentials' ? 'include' : 'same-origin'
        });
        if (!response.ok) return [];
        const bitmap = await createImageBitmap(await response.blob(), {resizeWidth: 48, resizeHeight: 48});
        try { return dominantColors(bitmap); }
        finally { bitmap.close(); }
      } catch {
        return [];
      }
    }
  }

  function ease(value) {
    return value * value * (3 - 2 * value);
  }

  function paint(layer, texture, alpha = 1) {
    const {context, width, height} = layer;
    context.globalAlpha = alpha;
    context.imageSmoothingEnabled = false;
    context.drawImage(texture, 0, 0, width, height);
    context.globalAlpha = 1;
  }

  function refreshNoise(layer, amount) {
    const {noise, palette} = layer;
    const context = noise.getContext('2d');
    for (let y = 0; y < noise.height; y++) {
      for (let x = 0; x < noise.width; x++) {
        if (amount === 1 || Math.random() < amount) {
          context.fillStyle = palette[Math.floor(Math.random() * palette.length)];
          context.fillRect(x, y, 1, 1);
        }
      }
    }
    paint(layer, noise);
  }

  function imageBounds(image, layer, {objectFit, objectPosition}) {
    const {width, height} = layer;
    const nativeWidth = image.naturalWidth, nativeHeight = image.naturalHeight;
    const contain = Math.min(width / nativeWidth, height / nativeHeight);
    const ratios = {contain, cover: Math.max(width / nativeWidth, height / nativeHeight),
      none: 1, 'scale-down': Math.min(1, contain)};
    const ratio = ratios[objectFit];
    const w = ratio === undefined ? width : nativeWidth * ratio;
    const h = ratio === undefined ? height : nativeHeight * ratio;
    const [x, y] = objectPosition.split(' ');
    const offset = (value, gap) => value?.endsWith('%') ? gap * parseFloat(value) / 100 : parseFloat(value) || 0;
    return [offset(x, width - w), offset(y, height - h), w, h];
  }

  function sample(image, layer, step) {
    const {width, height, noise, samples} = layer;
    const last = Math.max(1, Math.round(width / mosaic.last));
    const columns = Math.round(noise.width * (last / noise.width) ** (step / mosaic.steps));
    const buffer = samples[step % 2];
    if (buffer.width === columns) return buffer;
    buffer.width = columns;
    buffer.height = Math.max(1, Math.round(columns * height / width));
    const context = buffer.getContext('2d', {alpha: false});
    context.scale(buffer.width / width, buffer.height / height);
    context.fillStyle = layer.background;
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, ...layer.bounds);
    return buffer;
  }

  function stop(image) {
    const layer = layers.get(image);
    if (!layer) return;
    layer.canvas.remove();
    layers.delete(image);
    resize.unobserve(image);
  }

  function place(image, layer) {
    const {canvas, context} = layer;
    const width = image.offsetWidth, height = image.offsetHeight;
    if (width < 48 || height < 48 || !image.offsetParent || image.offsetParent !== canvas.offsetParent) return false;

    const left = `${image.offsetLeft}px`, top = `${image.offsetTop}px`;
    if (canvas.style.left !== left) canvas.style.left = left;
    if (canvas.style.top !== top) canvas.style.top = top;
    const style = getComputedStyle(image);
    if (style.visibility !== 'visible') return false;
    if (canvas.style.transform !== style.transform) canvas.style.transform = style.transform;
    if (canvas.style.filter !== style.filter) canvas.style.filter = style.filter;
    if (layer.ready && (layer.width !== width || layer.height !== height)) {
      layer.bounds = imageBounds(image, {width, height}, style);
    }
    if (layer.width === width && layer.height === height) return true;

    Object.assign(canvas.style, {
      width: `${width}px`, height: `${height}px`, borderRadius: style.borderRadius,
      transformOrigin: style.transformOrigin, zIndex: style.zIndex
    });
    const density = Math.min(devicePixelRatio || 1, 2, 1600 / Math.max(width, height));
    canvas.width = Math.ceil(width * density);
    canvas.height = Math.ceil(height * density);
    context.setTransform(density, 0, 0, density, 0, 0);
    layer.noise.width = Math.max(1, Math.round(width / mosaic.first));
    layer.noise.height = Math.max(1, Math.round(height / mosaic.first));
    layer.samples.forEach(buffer => { buffer.width = 0; });
    Object.assign(layer, {width, height});
    refreshNoise(layer, 1);
    return true;
  }

  function advance(image, layer, now) {
    if (!layer.ready || now - layer.created < timing.hold) {
      if (now - layer.updated >= timing.refresh) {
        refreshNoise(layer, timing.scatter);
        layer.updated = now;
      }
      return true;
    }
    layer.start ??= now;
    const elapsed = now - layer.start;
    if (elapsed < timing.refine) {
      const position = elapsed / timing.refine * (mosaic.steps + 1);
      const step = Math.min(mosaic.steps, Math.floor(position));
      paint(layer, step === 0 ? layer.noise : sample(image, layer, step - 1));
      paint(layer, sample(image, layer, step), ease(Math.min(1, position - step)));
      return true;
    }
    const finish = Math.min(1, (elapsed - timing.refine) / timing.fade);
    if (finish === 1) return false;
    paint(layer, sample(image, layer, mosaic.steps));
    layer.canvas.style.opacity = 1 - ease(finish);
    return true;
  }

  function animate(now) {
    frame = 0;
    for (const [image, layer] of layers) {
      if (!image.isConnected || !place(image, layer) || !advance(image, layer, now)) stop(image);
      else if (!frame) frame = requestAnimationFrame(animate);
    }
  }

  function show(image) {
    if (!visible.has(image) || !image.isConnected) return;
    const ready = image.complete && image.naturalWidth > 0;
    if (reduced.matches || document.hidden || (image.complete && !ready)) {
      if (ready) revealed.set(image, image.currentSrc);
      stop(image);
      return;
    }
    const anchor = image.closest('picture') || image;
    let layer = layers.get(image);
    if (layer && layer.canvas.parentElement !== anchor.parentElement) {
      stop(image);
      layer = undefined;
    }
    if (!layer) {
      if (ready && revealed.get(image) === image.currentSrc) return;
      if (image.offsetWidth < 48 || image.offsetHeight < 48) return;
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (!context) return;
      canvas.className = 'image-reveal';
      canvas.setAttribute('aria-hidden', 'true');
      // Keep the cover in the image's stacking context, including open dialogs.
      anchor.after(canvas);
      const root = document.documentElement;
      const dark = root.dataset.theme === 'dark';
      const colors = palettes.get(image.currentSrc || image.src) || coverPalette(image);
      const neutral = dark ? ['#252525', '#2f2f2f', '#3a3a3a', '#454545'] : ['#c1c1c1', '#cfcfcf', '#dcdcdc', '#eaeaea'];
      const now = performance.now();
      layer = {
        canvas, context, colors, palette: colors.length ? colors : neutral,
        noise: document.createElement('canvas'), samples: [document.createElement('canvas'), document.createElement('canvas')],
        background: getComputedStyle(root).getPropertyValue('--swiss-bg').trim() || neutral[0],
        created: now, updated: now
      };
      layers.set(image, layer);
      if (!place(image, layer)) return stop(image);
      resize.observe(image);
      if (!frame) frame = requestAnimationFrame(animate);
    }
    if (ready && !layer.decoding) {
      const source = image.currentSrc;
      layer.decoding = true;
      image.decode().then(async () => {
        if (layers.get(image) !== layer) return;
        if (image.currentSrc !== source) return stop(image);
        const palette = layer.colors.length ? layer.colors : await imagePalette(image, source);
        if (layers.get(image) !== layer) return;
        if (image.currentSrc !== source) return stop(image);
        if (palette.length) {
          layer.palette = palette;
          if (!source.startsWith('blob:') && !source.startsWith('data:')) {
            if (palettes.size >= 64) palettes.delete(palettes.keys().next().value);
            palettes.set(source, palette);
          }
          if (!layer.colors.length) refreshNoise(layer, 1);
        }
        layer.bounds = imageBounds(image, layer, getComputedStyle(image));
        layer.ready = true;
        revealed.set(image, source);
      }, () => {
        if (layers.get(image) === layer) stop(image);
      });
    }
  }

  const resize = new ResizeObserver(entries => {
    for (const {target} of entries) {
      const layer = layers.get(target);
      if (!layer) continue;
      if (!place(target, layer)) stop(target);
    }
  });
  const viewport = new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      if (isIntersecting) {
        visible.add(target);
        show(target);
      } else {
        visible.delete(target);
        stop(target);
      }
    }
  });

  function watch(image) {
    if (!image.matches(selector) || image.closest(staticImages)) return;
    if (image.hasAttribute('src') || image.hasAttribute('srcset') || image.currentSrc || image.closest('picture')) {
      viewport.observe(image);
      show(image);
    }
  }

  function scan(node, visit) {
    if (!(node instanceof Element)) return;
    if (node instanceof HTMLImageElement) visit(node);
    else node.querySelectorAll('img').forEach(visit);
  }

  document.addEventListener('load', event => {
    if (event.target instanceof HTMLImageElement) watch(event.target);
  }, true);
  document.addEventListener('error', event => stop(event.target), true);
  document.addEventListener('transitionend', event => {
    const layer = layers.get(event.target);
    if (layer && event.propertyName === 'transform') place(event.target, layer);
  }, true);
  new MutationObserver(changes => {
    for (const change of changes) {
      if (change.type === 'attributes') {
        const image = change.target instanceof HTMLImageElement
          ? change.target : change.target.closest('picture')?.querySelector('img');
        if (image) {
          stop(image);
          watch(image);
        }
      } else {
        change.removedNodes.forEach(node => scan(node, image => {
          if (image.isConnected) return;
          viewport.unobserve(image);
          visible.delete(image);
          stop(image);
        }));
        change.addedNodes.forEach(node => scan(node, watch));
      }
    }
  }).observe(document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'srcset']});

  function clearLayers() {
    cancelAnimationFrame(frame);
    frame = 0;
    for (const image of layers.keys()) stop(image);
  }
  reduced.addEventListener('change', () => { if (reduced.matches) clearLayers(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearLayers(); });
  scan(document.body, watch);
})();
