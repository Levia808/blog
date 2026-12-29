(() => {
  if (!('IntersectionObserver' in window) || !('ResizeObserver' in window)) return;

  const selector = 'img:is(#main *, .glightbox-container *)';
  const staticImages = '[data-image-reveal="off"], [contenteditable], [class*="avatar" i], [id*="avatar" i], .note-identity';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const visible = new WeakSet();
  const revealed = new WeakMap();
  const layers = new Map();
  let frame = 0;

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
      .map(({count, r, g, b}) => [r / count, g / count, b / count]);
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

  function paint(layer, progress) {
    const {context, cells, size, width, height, neutral, palette} = layer;
    const blend = Math.min(1, Math.max(0, progress * 7));
    const colors = neutral.map((gray, index) => {
      const color = palette?.[index % palette.length] ?? [gray, gray, gray];
      return `rgb(${color.map(channel => Math.round(gray + (channel - gray) * blend)).join(' ')})`;
    });
    context.clearRect(0, 0, width, height);
    for (const {x, y, order, color} of cells) {
      const t = Math.max(0, Math.min(1, (progress - order * .6) / .4));
      if (t === 1) continue;
      const alpha = 1 - t * t * (3 - 2 * t);
      const edge = size * (.2 + .8 * alpha);
      context.globalAlpha = alpha;
      context.fillStyle = colors[color];
      context.fillRect(x - edge / 2, y - edge / 2, edge, edge);
    }
    context.globalAlpha = 1;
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

    canvas.style.left = `${image.offsetLeft}px`;
    canvas.style.top = `${image.offsetTop}px`;
    const style = getComputedStyle(image);
    if (style.visibility !== 'visible') return false;
    canvas.style.transform = style.transform;
    if (layer.width === width && layer.height === height) return true;

    Object.assign(canvas.style, {
      width: `${width}px`, height: `${height}px`, borderRadius: style.borderRadius,
      transformOrigin: style.transformOrigin, zIndex: style.zIndex
    });
    const density = Math.min(devicePixelRatio || 1, 2, 1600 / Math.max(width, height));
    canvas.width = Math.ceil(width * density);
    canvas.height = Math.ceil(height * density);
    context.setTransform(density, 0, 0, density, 0, 0);
    const size = Math.max(16, Math.ceil(Math.sqrt(width * height / 1800)));
    const cells = [];
    for (let y = size / 2; y < height + size / 2; y += size) {
      for (let x = size / 2; x < width + size / 2; x += size) {
        cells.push({x, y, order: Math.random(), color: Math.floor(Math.random() * 4)});
      }
    }
    Object.assign(layer, {width, height, size, cells});
    return true;
  }

  function animate(now) {
    frame = 0;
    for (const [image, layer] of layers) {
      if (layer.start === undefined) continue;
      const progress = (now - layer.start) / 680;
      if (!image.isConnected || progress >= 1 || !place(image, layer)) stop(image);
      else {
        paint(layer, progress);
        if (!frame) frame = requestAnimationFrame(animate);
      }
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
      const dark = document.documentElement.dataset.theme === 'dark';
      layer = {canvas, context, neutral: dark ? [37, 47, 58, 69] : [193, 207, 220, 234]};
      layers.set(image, layer);
      if (!place(image, layer)) return stop(image);
      resize.observe(image);
      paint(layer, 0);
    }
    if (ready && !layer.decoding) {
      const source = image.currentSrc;
      layer.decoding = true;
      image.decode().then(async () => {
        if (layers.get(image) !== layer) return;
        if (image.currentSrc !== source) return stop(image);
        const palette = await imagePalette(image, source);
        if (layers.get(image) !== layer) return;
        if (image.currentSrc !== source) return stop(image);
        layer.palette = palette.length ? palette : undefined;
        revealed.set(image, source);
        layer.start = performance.now();
        if (!frame) frame = requestAnimationFrame(animate);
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
      else if (layer.start === undefined) paint(layer, 0);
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
