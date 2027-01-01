import { cleanTitle, fontOK, color, clamp, choices } from '../../../static/js/cover-model.js'
export function fieldsFor(data, cover = data.cover) {
  return {
    title: cleanTitle(data.title),
    description:
      data.description ||
      data.body
        ?.replace(/<[^>]*>|&#x20;|[#*_]/g, '')
        .trim()
        .slice(0, 120) ||
      '',
    date: String(data.date || '')
      .slice(0, 10)
      .replaceAll('-', ' · '),
    time: Math.max(1, Math.ceil((data.body?.length || 0) / 500)) + ' min',
    categories: data.categories?.join(' · '),
    tags: data.tags?.join(' · '),
    author: String(data.author || "Levia's blog"),
    image: cover?.image || data.background || '',
    video: cover?.video || '',
  }
}
export function original(data) {
  const font = data.entry_title_font === 'custom' ? data.entry_title_font_file : data.entry_title_font
  const scale = clamp((data.entry_title_size || 100) / 100, 0.25, 4)
  const [align, v] = (
    /^(left|right|center)-(bottom|center)$/.test(data.entry_align) ? data.entry_align : 'left-bottom'
  ).split('-')
  const ax = { left: 0, center: 0.5, right: 1 }[align] ?? 0
  const pos = { ax, ay: 1, x: 0.045 + 0.91 * ax, align }
  const y = v === 'center' ? 0.55 : 0.85
  const hidden = data.entry_hide_title
  const title = {
    id: 'heading',
    name: hidden ? '标题引文' : '主标题',
    type: 'text',
    source: 'title',
    ...pos,
    y,
    w: 0.58,
    font: fontOK(font) ? font : 'display',
    color: color(data.entry_title_color) ? data.entry_title_color : '#ffffff',
    opacity: (data.entry_title_opacity ?? 100) / 100,
    weight: hidden ? 500 : 900,
    leading: 1.1,
    fluid: !hidden,
    min: 34 * scale,
    max: 60 * scale,
    size: hidden ? 20 : 5 * scale,
    legacy: true,
    effect: Object.hasOwn(choices.effect, data.entry_title_effect) ? data.entry_title_effect : 'none',
    scramble: data.entry_scramble ?? true,
  }
  return {
    version: 1,
    enabled: true,
    layers: [
      {
        id: 'background',
        name: '背景',
        type: 'image',
        x: 0,
        y: 0,
        w: 1,
        h: 1,
        locked: true,
        fit: 'cover',
        zoom: 1,
        fx: 0.5,
        fy: 0.5,
        fill: '#222222',
      },
      {
        id: 'veil',
        name: '暗部渐变',
        type: 'linear',
        x: 0,
        y: 0,
        w: 1,
        h: 1,
        x1: 0,
        y1: 0.5,
        x2: 1,
        y2: 0.5,
        stops: [
          { at: 0, color: '#121212ad' },
          { at: 1, color: '#12121233' },
        ],
      },
      title,
      {
        id: 'date',
        name: '日期',
        type: 'text',
        source: 'date',
        ...pos,
        y: y - 0.13,
        w: 0.13,
        size: 12,
        font: 'mono',
        tracking: 1.5,
        color: '#f8f8f8c2',
      },
      {
        id: 'quote',
        name: '摘要',
        type: 'text',
        source: 'description',
        ...pos,
        y: y + 0.08,
        w: 0.4,
        size: 15,
        leading: 1.7,
        font: 'sans',
        quote: 2,
        italic: true,
        indent: 14,
        color: '#f8f8f8e6',
      },
      {
        id: 'time',
        name: '阅读时长',
        type: 'text',
        source: 'time',
        ...pos,
        y: y - 0.13,
        x: pos.x + (ax > 0.5 ? -0.14 : 0.14),
        size: 12,
        font: 'mono',
        color: '#f8f8f8c2',
      },
      ...(data.tags?.length
        ? [
            {
              id: 'tags',
              name: '标签',
              type: 'text',
              source: 'tags',
              ...pos,
              y: y + 0.125,
              size: 11,
              font: 'mono',
              color: '#ffffff',
            },
          ]
        : []),
    ],
    overrides: {
      mobile: {
        heading: {
          w: 0.89,
          size: hidden ? 20 : 34 * scale,
          fluid: false,
          color: '#ffffff',
          opacity: 1,
          y: 0.69,
        },
        date: { y: 0.24, w: 0.6 },
        time: { y: 0.24, x: 0.7 },
        quote: { w: 0.88, size: 12, y: 0.93 },
        veil: {
          x1: 0.5,
          y1: 1,
          x2: 0.5,
          y2: 0,
          stops: [
            { at: 0, color: '#121212e6' },
            { at: 1, color: '#12121261' },
          ],
        },
      },
    },
  }
}
export function change(d, key, patches) {
  const overrides = { ...d.overrides },
    values = { ...overrides[key] }
  const layers = d.layers.map((l) => {
    if (!patches[l.id]) return l
    const base = { ...l },
      part = { ...values[l.id] }
    for (const [k, v] of Object.entries(patches[l.id])) {
      const obj =
        key === 'base' || ['name', 'group', 'locked', 'source', 'text', 'runs'].includes(k) ? base : part
      if (v === undefined) delete obj[k]
      else obj[k] = v
    }
    if (Object.keys(part).length) values[l.id] = part
    else delete values[l.id]
    return base
  })
  if (key !== 'base') overrides[key] = values
  return { ...d, layers, overrides }
}

export const uid = () => 'l' + crypto.randomUUID().slice(0, 12)
export function element(type, source = 'custom', text = '新文字') {
  const l = { id: uid(), name: '', type, x: 0.25, y: 0.35, w: 0.5, h: 0.3, opacity: 1 }
  if (type === 'text')
    return { ...l, h: 0, source, text, size: 32, weight: 500, color: '#ffffff', font: 'song' }
  if (type === 'image') return { ...l, src: '', fit: 'contain' }
  if (type === 'linear' || type === 'radial')
    return {
      ...l,
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      x1: 0.25,
      y1: 0.82,
      x2: 0.76,
      y2: 0.82,
      stops: [
        { at: 0, color: '#000000b8' },
        { at: 1, color: '#00000000' },
      ],
    }
  return {
    ...l,
    ...(type === 'solid' ? { x: 0, y: 0, w: 1, h: 1, opacity: 0.4 } : {}),
    fill: type === 'solid' ? '#000000' : '#ffffff',
    h: type === 'line' ? 0.002 : type === 'solid' ? 1 : 0.3,
  }
}
export function magazine(data) {
  const d = original(data)
  const [bg, , title, date, quote] = d.layers
  const grass = {
    ...element('radial'),
    id: 'veil',
    name: '草地局部压暗',
    x1: 0.12,
    y1: 0.89,
    x2: 0.52,
    y2: 0.89,
    stops: [
      { at: 0, color: '#050903cf' },
      { at: 1, color: '#05090300' },
    ],
  }
  const words = cleanTitle(data.title).replaceAll('\n', '')
  return {
    ...d,
    layers: [
      bg,
      grass,
      {
        ...title,
        ax: 0,
        align: 'left',
        x: 0.058,
        y: 0.787,
        w: 0.53,
        fluid: true,
        size: 5.6,
        min: 36,
        max: 90,
        font: 'song',
        weight: 700,
        leading: 1.08,
        legacy: false,
        breaks:
          words === '我还是仍然有许多话想说' ? '我还是\n仍然有许多\n话想说' : cleanTitle(data.title),
      },
      { ...quote, ax: 0, x: 0.06, y: 0.867, w: 0.54, align: 'left', size: 17, italic: false },
      { ...date, ax: 0, x: 0.06, y: 0.929, align: 'left' },
    ],
    overrides: {
      mobile: {
        heading: { size: 28, fluid: false, y: 0.68, w: 0.86 },
        date: { y: 0.94, size: 10, w: 0.7 },
        quote: { size: 11, y: 0.83, w: 0.87 },
        background: { fx: 0.35 },
        veil: { x2: 0.82 },
      },
    },
  }
}
export function template(d) {
  return JSON.parse(
    JSON.stringify(d, (k, v) =>
      ['text', 'runs', 'breaks', 'src', 'video', 'name'].includes(k) ? undefined : v,
    ),
  )
}
export function prune(d, layers) {
  const ids = new Set(layers.map((l) => l.id))
  return {
    ...d,
    layers,
    overrides: Object.fromEntries(
      Object.entries(d.overrides).map(([key, values]) => [
        key,
        Object.fromEntries(Object.entries(values).filter(([id]) => ids.has(id))),
      ]),
    ),
  }
}

// Measure the existing theme's flex layout at the thumbnail's full viewport.
// Only the independent working copy receives the resulting coordinates.
export function importLegacy(data, scene) {
  const d = original(data)
  if (!scene?.clientWidth) return d
  const doc = scene.ownerDocument
  const card = doc.createElement('article')
  const heading = d.layers[2],
    fields = fieldsFor(data)
  card.className =
    'post-card-fullscreen is-card-active pcf-align-' +
    (data.entry_align || 'left-bottom') +
    ' pcf-font-' +
    (heading.font.startsWith('/') ? 'custom' : heading.font)
  card.style.cssText =
    'visibility:hidden;position:absolute;left:0;top:0;width:' +
    scene.closest('article').offsetWidth +
    'px'
  card.innerHTML =
    '<a class="pcf-link"><div class="pcf-inner"><div class="pcf-date mono"><span></span> · <span></span></div><h2></h2><p class="pcf-quote"></p></div></a>'
  const link = card.firstChild,
    inner = link.firstChild,
    date = inner.firstChild,
    title = inner.children[1],
    quote = inner.lastChild
  date.firstChild.textContent = fields.date
  date.lastChild.textContent = fields.time
  title.className = data.entry_hide_title ? 'pcf-quote' : 'pcf-title'
  title.style.setProperty('--pcf-title-scale', (data.entry_title_size || 100) / 100)
  if (data.entry_hide_title)
    title.style.cssText = 'border:0;padding:0;font-size:20px;font-style:normal;font-weight:500'
  title.style.whiteSpace = 'pre-line'
  title.textContent = fields.title
  quote.textContent = fields.description
  if (fields.tags) {
    const tags = doc.createElement('div')
    tags.className = 'pcf-tags'
    for (const item of data.tags) {
      const t = doc.createElement('span')
      t.className = 'pcf-tag'
      t.textContent = item
      tags.append(t)
    }
    inner.append(tags)
  }
  scene.closest('article').parentElement.append(card)
  try {
    const box = link.getBoundingClientRect()
    if (!box.width || !box.height) return d
    const nodes = {
      heading: title,
      date: date.firstChild,
      time: date.lastChild,
      quote,
      tags: inner.lastChild,
    }
    for (const l of d.layers) {
      const node = nodes[l.id]
      if (!node) continue
      const rect = node.getBoundingClientRect()
      l.x = (rect.left - box.left + rect.width * l.ax) / box.width
      l.y = (rect.bottom - box.top) / box.height
      l.w = Math.min(1, (rect.width + 2) / box.width)
      if (l.id === 'date' || l.id === 'time') {
        l.size = 11
        l.w = 0
      }
    }
    return d
  } finally {
    card.remove()
  }
}
