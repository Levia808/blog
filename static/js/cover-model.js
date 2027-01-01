// Front matter contract. Geometry is normalized to the link's padding box.
export const sources = {
  title: '标题',
  description: '摘要',
  date: '日期',
  time: '阅读时长',
  categories: '栏目',
  tags: '标签',
  author: '署名',
  custom: '自定义',
}
export const families = {
  display: "'Playfair Display', Georgia, serif",
  grotesk: "'Space Grotesk', sans-serif",
  mono: "'JetBrains Mono', monospace",
  serif: "Georgia, 'Songti SC', serif",
  sans: 'system-ui, sans-serif',
  song: "'Songti SC', 'Noto Serif SC', SimSun, serif",
  kai: "'Kaiti SC', KaiTi, STKaiti, serif",
  black: "'Space Grotesk', sans-serif",
}
export const types = {
  text: '文字',
  image: '图片',
  solid: '纯色',
  linear: '线性渐变',
  radial: '径向渐变',
  rect: '矩形',
  line: '细线',
}
export const clamp = (n, min, max) => Math.min(max, Math.max(min, n))
export const device = (width) => (width <= 768 ? 'mobile' : width <= 980 ? 'tablet' : 'base')
export const cleanTitle = (s) => String(s ?? '').replace(/\||<br\s*\/?>/gi, '\n')
export const color = (s) => typeof s === 'string' && /^#([a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})$/i.test(s)
export function resource(s, pending = false) {
  if (
    typeof s !== 'string' ||
    s.length > 2048 ||
    /[\s"'<>\\\x00-\x1f]|\.svgz?(?:[?#]|$)|__LEVIA_PENDING_MEDIA_/i.test(s)
  )
    return false
  if (!s) return true
  try {
    const url = new URL(s, 'https://local.invalid')
    return (
      (pending && url.protocol === 'blob:' && url.origin === globalThis.location?.origin) ||
      (/^(?:https?:\/\/|\/(?!\/))/.test(s) && !url.username && !url.password)
    )
  } catch {
    return false
  }
}
export const fontOK = (s) =>
  typeof s === 'string' &&
  (Object.hasOwn(families, s) || (resource(s) && /\.(?:ttf|otf|woff2?|eot)(?:\?.*)?$/i.test(s)))
export const ranges = {
  x: [-4, 5],
  y: [-4, 5],
  w: [0, 5],
  h: [0, 5],
  ax: [0, 1],
  ay: [0, 1],
  angle: [-360, 360],
  opacity: [0, 1],
  zoom: [0.05, 30],
  fx: [0, 1],
  fy: [0, 1],
  tx: [-3, 4],
  ty: [-3, 4],
  tilt: [-180, 180],
  vfx: [0, 1],
  vfy: [0, 1],
  brightness: [0, 3],
  contrast: [0, 3],
  saturate: [0, 3],
  gray: [0, 1],
  hue: [-360, 360],
  blur: [0, 80],
  size: [1, 800],
  min: [1, 800],
  max: [1, 800],
  weight: [1, 1000],
  leading: [0.5, 5],
  tracking: [-100, 300],
  word: [-100, 300],
  paragraph: [0, 500],
  indent: [-500, 500],
  padding: [0, 500],
  stroke: [0, 30],
  quote: [0, 50],
  shadow: [0, 100],
  baseline: [-500, 500],
  duration: [0, 30],
  delay: [0, 30],
  x1: [-2, 3],
  x2: [-2, 3],
  y1: [-2, 3],
  y2: [-2, 3],
  at: [0, 1],
}
export const choices = {
  type: types,
  source: sources,
  fit: { cover: '铺满', contain: '完整显示', free: '自由构图' },
  align: { left: '左对齐', center: '居中', right: '右对齐', justify: '两端' },
  valign: { start: '顶部', center: '居中', end: '底部' },
  wrap: { normal: '自然', strict: '严格避头尾', anywhere: '任意断行', nowrap: '不换行' },
  effect: { none: '无', blur: '模糊', reveal: '揭开', shiny: '流光', shuffle: '打乱' },
}
const bool = 'hidden locked flipx flipy italic underline vertical fluid scramble ratio legacy'.split(' ')
const shared = 'name group locked type source text runs'.split(' ')
const id = (s) =>
  typeof s === 'string' &&
  /^[a-z][a-z0-9_-]{0,63}$/.test(s) &&
  !['constructor', 'prototype', 'tostring'].includes(s)
const record = (o) => o && typeof o === 'object' && !Array.isArray(o)
const only = (o, keys) => record(o) && Object.keys(o).every((k) => keys.includes(k))
export function validateDesign(d, pending = false) {
  const valid = (k, v) => {
    if (Object.hasOwn(ranges, k)) return Number.isFinite(v) && v >= ranges[k][0] && v <= ranges[k][1]
    if (Object.hasOwn(choices, k)) return typeof v === 'string' && Object.hasOwn(choices[k], v)
    if (bool.includes(k)) return typeof v === 'boolean'
    if (['color', 'fill', 'ink', 'shade'].includes(k)) return color(v)
    if (['text', 'breaks', 'name'].includes(k))
      return (
        typeof v === 'string' &&
        v.length <= 32000 &&
        !/(?:__LEVIA_PENDING_MEDIA_|blob:https?:|data:\w+\/[^,]*;base64,)/i.test(v)
      )
    if (k === 'font') return fontOK(v)
    if (k === 'src' || k === 'video') return resource(v, pending)
    if (k === 'group' || k === 'id') return id(v)
    if (k === 'stops' || k === 'runs') {
      const stop = k === 'stops'
      return (
        Array.isArray(v) &&
        v.length <= (stop ? 32 : 1000) &&
        (!stop || v.length >= 2) &&
        v.every(
          (item) =>
            only(
              item,
              stop ? ['at', 'color'] : ['text', 'color', 'font', 'weight', 'size', 'baseline'],
            ) &&
            (stop ? item.at != null && !!item.color : typeof item.text === 'string') &&
            Object.entries(item).every(([a, b]) => valid(a, b)),
        )
      )
    }
    return false
  }
  const layer = (o, partial = false) =>
    record(o) &&
    (partial ||
      (id(o.id) && Object.hasOwn(types, o.type) && Number.isFinite(o.x) && Number.isFinite(o.y))) &&
    Object.entries(o).every(([k, v]) => !(partial && (shared.includes(k) || k === 'id')) && valid(k, v))
  if (
    !only(d, ['version', 'enabled', 'layers', 'overrides']) ||
    d.version !== 1 ||
    typeof d.enabled !== 'boolean' ||
    !Array.isArray(d.layers) ||
    !d.layers.length ||
    d.layers.length > 128 ||
    !d.layers.every((l) => layer(l)) ||
    new Set(d.layers.map((l) => l.id)).size !== d.layers.length ||
    d.layers[0].id !== 'background' ||
    d.layers[0].type !== 'image'
  )
    return false
  return (
    only(d.overrides, ['mobile', 'tablet']) &&
    Object.values(d.overrides).every(
      (o) =>
        record(o) &&
        Object.entries(o).every(([k, v]) => d.layers.some((l) => l.id === k) && layer(v, true)),
    )
  )
}
export function resolve(d, key) {
  return d.layers.map((l) => ({ ...l, ...d.overrides[key]?.[l.id] }))
}
export function textFor(l, fields) {
  const s = l.source && l.source !== 'custom' ? (fields[l.source] ?? '') : (l.text ?? '')
  return l.source === 'title' && l.breaks && l.breaks.replaceAll('\n', '') === s.replaceAll('\n', '')
    ? l.breaks
    : s
}
// Project the frame corners onto the rotated image axes. Clamp the centre
// in that basis, then rotate back; a rotated bounding box alone leaves holes.
export function crop(l, W, H, I, J) {
  const a = ((l.tilt ?? 0) * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a)
  const u = Math.abs(c) * W + Math.abs(s) * H,
    v = Math.abs(s) * W + Math.abs(c) * H
  const cover = !l.fit || l.fit === 'cover'
  const k = cover
    ? Math.max(u / I, v / J) * Math.max(1, l.zoom ?? 1)
    : Math.min(W / (Math.abs(c) * I + Math.abs(s) * J), H / (Math.abs(s) * I + Math.abs(c) * J)) *
      (l.zoom ?? 1)
  const w = k * I,
    h = k * J,
    dx = ((l.tx ?? 0.5) - 0.5) * W,
    dy = ((l.ty ?? 0.5) - 0.5) * H
  let x = c * dx + s * dy + (0.5 - (l.fx ?? 0.5)) * w * (l.flipx ? -1 : 1),
    y = -s * dx + c * dy + (0.5 - (l.fy ?? 0.5)) * h * (l.flipy ? -1 : 1)
  if (cover) {
    x = clamp(x, (u - w) / 2, (w - u) / 2)
    y = clamp(y, (v - h) / 2, (h - v) / 2)
  } else if (l.fit === 'contain') {
    x = 0
    y = 0
  }
  return { w, h, x: W / 2 + c * x - s * y - w / 2, y: H / 2 + s * x + c * y - h / 2 }
}
