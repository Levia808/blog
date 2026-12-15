// Only imported from the film editor and its Hugo Server proof.
const { paperConfig, mediaUrl } = window.PerceptionFilmsData;

export function paperEditor(root, { changed, preview }) {
  const get = (selector) => root.querySelector(selector);
  const controls = [...root.querySelectorAll('[data-paper-field]')];
  const status = get('[data-paper-status]');
  const rights = get('[data-paper-rights]');
  const options = get('[data-paper-options]');
  const retry = get('[data-paper-retry]');
  const [original, print] = root.querySelectorAll('.paper-compare img');
  let film,
    source,
    config,
    timer,
    version = 0,
    objectUrl,
    request;

  function cancel(release = true) {
    clearTimeout(timer);
    request?.abort();
    if (release && objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
    return ++version;
  }

  function refresh() {
    const enabled = config.enabled && config.intensity > 0;
    const ticket = cancel(!enabled || (rights && !film.posterDerivatives));
    options.disabled = !config.enabled;
    if (rights) rights.checked = film.posterDerivatives === true;
    for (const input of controls) {
      const value = config[input.dataset.paperField];
      if (input.type === 'checkbox') input.checked = value;
      else input.value = value;
      if (input.type === 'range') input.previousElementSibling.value = Number(value).toFixed(2);
    }
    retry.hidden = true;
    get('.paper-compare').hidden = !source;
    if (!source) {
      original.removeAttribute('src');
      print.removeAttribute('src');
      status.textContent = '上传封面后即可对照查看。';
      return;
    }
    if (original.getAttribute('src') !== source) original.src = source;
    if (!objectUrl) print.src = source;
    if (!enabled) {
      status.textContent = '使用原图。';
      return;
    }
    if (rights && !rights.checked) {
      status.textContent = '确认许可后可生成封套。未确认时使用原图。';
      return;
    }
    if (!film.id) {
      status.textContent = '填写影片 ID 后即可预览。';
      return;
    }
    const saved = film.collectionPoster;
    if (saved?.source === source && saved.thumb && mediaUrl(saved.thumb, window.BLOG_PAGES_MEDIA_ORIGIN)) {
      print.src = saved.thumb;
      status.textContent = '已保存的封套。';
      retry.hidden = false;
      print.decode().catch(() => {
        if (ticket !== version) return;
        print.src = source;
        status.textContent = '已保存的贴图无法读取，暂用原图。';
      });
      return;
    }
    status.textContent = '正在准备预览…';
    timer = setTimeout(async () => {
      request = new AbortController();
      try {
        const blob = await preview(film, config, source, request.signal);
        if (ticket !== version) return;
        const image = new Image();
        image.src = URL.createObjectURL(blob);
        try {
          await image.decode();
          if (ticket !== version) return;
          if (objectUrl) URL.revokeObjectURL(objectUrl);
          objectUrl = image.src;
          print.src = objectUrl;
          status.textContent = '低分辨率预览。保存时生成两档贴图。';
        } finally {
          if (image.src !== objectUrl) URL.revokeObjectURL(image.src);
        }
      } catch (error) {
        if (ticket !== version) return;
        print.src = source;
        status.textContent = '预览失败，暂用原图。' + error.message;
        retry.hidden = false;
      }
    }, 320);
  }

  async function show(item, image) {
    const ticket = cancel();
    if (!item) return;
    film = item;
    source = image;
    options.disabled = true;
    const next = await paperConfig(film.id, film.visual?.paperWear);
    if (ticket !== version) return;
    config = next;
    refresh();
  }

  function edit(next) {
    config = next;
    film.visual.paperWear = { ...config };
    // New films can get their final slug only when the catalog is saved.
    if (!film.id && /^[a-f0-9]{64}$/.test(config.seed)) delete film.visual.paperWear.seed;
    delete film.collectionPoster;
    changed(film);
    refresh();
  }
  for (const input of controls)
    input.addEventListener('input', async () => {
      const key = input.dataset.paperField;
      if (key === 'preset') {
        const current = version;
        const next = await paperConfig(film.id, {
          preset: input.value,
          seed: config.seed,
          protectCenter: config.protectCenter,
        });
        if (current === version) edit(next);
      } else {
        const value = input.type === 'checkbox' ? input.checked : Number(input.value);
        if (key === 'intensity' && value > 0 && config.preset === 'pristine') {
          const current = version;
          const next = await paperConfig(film.id, {
            preset: 'light',
            seed: config.seed,
            protectCenter: config.protectCenter,
            intensity: value,
          });
          if (current === version) edit(next);
        } else edit({ ...config, [key]: value });
      }
    });
  rights?.addEventListener('change', () => {
    film.posterDerivatives = rights.checked;
    edit(config);
  });
  retry.onclick = () => edit(config);
  get('[data-paper-reset]').onclick = async () => {
    const current = version;
    const next = await paperConfig(film.id);
    if (current === version) edit(next);
  };
  get('[data-paper-random]').onclick = () => edit({ ...config, seed: crypto.randomUUID() });
  return { show, cancel };
}

async function render(film, settings, blob, preview, signal) {
  const token = (await window.Auth?.session())?.access_token;
  if (!token) throw Error('请重新登录后台。');
  const image = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(Error('海报读取失败。'));
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.readAsDataURL(blob);
  });
  const response = await fetch('/api/journal/paper', {
    method: 'POST',
    cache: 'no-store',
    signal,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ id: film.id, settings, image, preview, allowed: film.posterDerivatives === true }),
  });
  if (!response.ok || (!preview && !response.headers.get('Content-Type')?.includes('application/json')))
    throw Error((await response.json().catch(() => null))?.error || '封套服务不可用，请检查连接后重试。');
  return preview ? response.blob() : response.json();
}

async function sourceBlob(url, signal) {
  if (!url.startsWith('blob:') && !mediaUrl(url, window.BLOG_PAGES_MEDIA_ORIGIN))
    throw Error('需要博客媒体库原图。');
  const res = await fetch(url, { signal, credentials: 'omit', redirect: 'error' });
  if (!res.ok) throw Error('原图读取失败，状态码 ' + res.status + '。');
  return res.blob();
}

export function filmPaper(root, changed, imageBlob) {
  const modified = new WeakSet();
  let lastUrl, small;
  const editor = paperEditor(root, {
    changed: (film) => {
      modified.add(film);
      changed();
    },
    async preview(film, config, url, signal) {
      if (lastUrl !== url) {
        const blob = await imageBlob(await sourceBlob(url, signal), false, true);
        if (signal.aborted) throw signal.reason;
        lastUrl = url;
        small = blob;
      }
      return render(film, config, small, true, signal);
    },
  });

  async function prepare(film, cover, storage, batch) {
    if (!cover && !modified.has(film)) return;
    if (film.posterDerivatives !== true || (!cover && !film.cover)) return;
    const settings = await paperConfig(film.id, film.visual.paperWear);
    film.visual.paperWear = settings;
    if (!settings.enabled || !settings.intensity) return;
    const signal = AbortSignal.timeout(45000);
    const blob = cover?.file || (await sourceBlob(film.cover, signal));
    const result = await render(film, settings, blob, false, signal);
    const poster = {
      source: cover ? storage.getPublicUrl(cover.path).data.publicUrl : film.cover,
      sourceHash: result.sourceHash,
      configHash: result.configHash,
    };
    for (const key of ['full', 'thumb']) {
      const { name, data } = result.images[key];
      const path = 'perception-films/' + film.id + '/' + name;
      const file = new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, {
        type: 'image/webp',
      });
      batch.push({ path, file, options: { upsert: false } });
      poster[key] = storage.getPublicUrl(path).data.publicUrl;
    }
    return poster;
  }
  return { ...editor, prepare, complete: (film) => modified.delete(film) };
}
