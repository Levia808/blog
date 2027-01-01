import { crop, families, resource, textFor, resolve, device, cleanTitle } from './cover-model.js'
const px = (n) => n + 'px',
  pct = (n) => n * 100 + '%'
const style = (el, values) => Object.assign(el.style, values)
function child(parent, tag, cls) {
  const el = parent.ownerDocument.createElement(tag)
  el.className = cls
  parent.append(el)
  return el
}
export function fontName(font, doc) {
  if (!font || Object.hasOwn(families, font)) return families[font || 'display']
  const name = 'cv-' + Array.from(font, (c) => c.codePointAt(0).toString(16)).join('-')
  if (![...doc.fonts].some((f) => f.family === name)) {
    const face = new doc.defaultView.FontFace(name, 'url(' + JSON.stringify(font) + ')')
    doc.fonts.add(face)
    face.load().catch(() => {})
  }
  return name + ', Georgia, serif'
}
function write(el, l, fields) {
  const doc = el.ownerDocument
  const value = textFor(l, fields)
  const lines = child(el, 'div', 'cv-content')
  const runs = l.runs?.map((r) => r.text).join('') === value ? l.runs : [{ text: value }]
  let line = child(lines, 'div', '')
  for (const r of runs) {
    r.text.split('\n').forEach((part, i) => {
      if (i) {
        line = child(lines, 'div', '')
        line.style.marginBlockStart = px(l.paragraph ?? 0)
      }
      if (!part) return
      const span = child(line, 'span', '')
      span.textContent = part
      if (r.font) span.style.fontFamily = fontName(r.font, doc)
      if (r.weight) span.style.fontWeight = r.weight
      if (r.size) span.style.fontSize = px(r.size)
      if (r.color) span.style.color = r.color
      if (r.baseline) span.style.verticalAlign = px(r.baseline)
    })
  }
  lines.style.setProperty('--cv-motion', 'cv-' + (l.effect || 'none'))
  lines.style.setProperty('--cv-duration', (l.duration ?? 0.8) + 's')
  lines.style.setProperty('--cv-delay', (l.delay ?? 0) + 's')
  if (l.legacy)
    style(lines, {
      display: '-webkit-box',
      webkitBoxOrient: 'vertical',
      webkitLineClamp: '5',
      overflow: 'hidden',
    })
  style(el, {
    // CJK fonts can paint outside their line box. Only clip fixed-height frames.
    overflow: l.h || l.legacy ? 'hidden' : 'visible',
    fontFamily: fontName(l.font, doc),
    fontSize: l.fluid
      ? 'clamp(' + px(l.min ?? 16) + ',' + l.size + 'cqw,' + px(l.max ?? 120) + ')'
      : px(l.size ?? 32),
    fontWeight: l.weight ?? 400,
    lineHeight: l.leading ?? 1.2,
    fontStyle: l.italic ? 'italic' : 'normal',
    color: l.color ?? '#ffffff',
    letterSpacing: px(l.tracking ?? 0),
    wordSpacing: px(l.word ?? 0),
    textIndent: px(l.indent ?? 0),
    textAlign: l.align ?? 'left',
    justifyContent: l.valign ?? 'start',
    writingMode: l.vertical ? 'vertical-rl' : 'horizontal-tb',
    lineBreak: !l.wrap || l.wrap === 'strict' ? 'strict' : 'auto',
    background: l.fill ?? 'transparent',
    textDecoration: l.underline ? 'underline' : 'none',
    padding: px(l.padding ?? 0),
    borderInlineStart: px(l.quote ?? 0) + ' solid ' + (l.ink ?? 'currentColor'),
    webkitTextStroke: px(l.stroke ?? 0) + ' ' + (l.ink ?? '#000'),
    textShadow: l.shadow ? '0 2px ' + px(l.shadow) + ' ' + (l.shade ?? '#000') : 'none',
  })
  if (l.wrap === 'nowrap') lines.style.whiteSpace = 'pre'
  if (l.wrap === 'anywhere') lines.style.overflowWrap = 'anywhere'
}
function image(el, l, src, video, edit) {
  const tag = video ? 'video' : 'img'
  let m = el.querySelector(tag)
  if (!src || !resource(src, edit)) {
    m?.remove()
    if (!video) el.querySelector('canvas')?.remove()
    return
  }
  if (!m) {
    m = child(el, tag, video ? 'pcf-video' : '')
    if (video) {
      m.loop = true
      m.muted = true
      m.playsInline = true
      m.preload = edit ? 'metadata' : 'none'
    } else {
      m.alt = ''
      m.loading = edit ? 'eager' : 'lazy'
      m.decoding = 'async'
    }
  }
  function fit(params = l) {
    const I = m.naturalWidth || m.videoWidth,
      J = m.naturalHeight || m.videoHeight
    if (!I || !J) return
    const { width, height } = el.ownerDocument.defaultView.getComputedStyle(el)
    const { w, h, x, y } = crop(params, parseFloat(width), parseFloat(height), I, J)
    style(m, {
      width: px(w),
      height: px(h),
      left: px(x),
      top: px(y),
      transform:
        'rotate(' + (l.tilt ?? 0) + 'deg) scale(' + (l.flipx ? -1 : 1) + ',' + (l.flipy ? -1 : 1) + ')',
      visibility: 'visible',
    })
    if (edit && !video) {
      const proxy = el.querySelector('canvas')
      if (proxy) {
        proxy.style.cssText = m.style.cssText
        proxy.style.opacity = '1'
      }
    }
  }
  m.onload = m.onloadedmetadata = () => fit()
  m.fitCover = fit
  m.onloadeddata = () => {
    fit()
    m.dataset.frame = '1'
  }
  m.onerror = () => {
    m.style.visibility = 'hidden'
    delete m.dataset.frame
  }
  if (m.dataset.src !== src) {
    if (!video) {
      el.querySelector('canvas')?.remove()
      m.style.opacity = ''
    }
    m.dataset.src = src
    delete m.dataset.frame
    m.style.visibility = 'hidden'
    if (!video || edit || m.hasAttribute('src')) m.src = src
  } else fit()
}
export function paint(scene, design, fields, edit = false) {
  const doc = scene.ownerDocument
  const layers = resolve(design, device(doc.defaultView.innerWidth))
  const ids = new Set(layers.map((l) => l.id))
  for (const el of [...scene.children]) if (!ids.has(el.dataset.layer)) el.remove()
  layers.forEach((l, i) => {
    let el = scene.querySelector('[data-layer="' + l.id + '"]')
    if (!el) {
      el = child(scene, 'div', 'cv-layer')
      el.dataset.layer = l.id
    }
    if (scene.children[i] !== el) scene.insertBefore(el, scene.children[i])
    el.hidden = !!l.hidden
    el.removeAttribute('style')
    const anchor = pct(l.ax ?? 0) + ' ' + pct(l.ay ?? 0)
    style(el, {
      left: pct(l.x),
      top: pct(l.y),
      width: l.w ? pct(l.w) : 'max-content',
      height: l.h ? pct(l.h) : 'auto',
      opacity: l.opacity ?? 1,
      transformOrigin: anchor,
      transform:
        'translate(' +
        pct(-(l.ax ?? 0)) +
        ',' +
        pct(-(l.ay ?? 0)) +
        ') rotate(' +
        (l.angle ?? 0) +
        'deg)',
    })
    if (l.type !== 'image' || el.querySelector('.cv-content')) el.replaceChildren()
    if (l.type === 'text') write(el, l, { ...fields, title: cleanTitle(fields.title) })
    else if (l.type === 'image') {
      const bg = l.id === 'background'
      el.style.background = l.fill ?? 'transparent'
      el.style.filter =
        'brightness(' +
        (l.brightness ?? 1) +
        ') contrast(' +
        (l.contrast ?? 1) +
        ') saturate(' +
        (l.saturate ?? 1) +
        ') grayscale(' +
        (l.gray ?? 0) +
        ') hue-rotate(' +
        (l.hue ?? 0) +
        'deg) blur(' +
        px(l.blur ?? 0) +
        ')'
      image(el, l, l.src ?? (bg ? fields.image : ''), false, edit)
      if (bg)
        image(el, { ...l, fx: l.vfx ?? 0.5, fy: l.vfy ?? 0.5 }, l.video ?? fields.video, true, edit)
    } else if (l.stops && ['linear', 'radial'].includes(l.type)) {
      const W = el.offsetWidth,
        H = el.offsetHeight
      const x = (l.x1 ?? 0.5) * W,
        y = (l.y1 ?? 0) * H,
        dx = (l.x2 ?? 0.5) * W - x,
        dy = (l.y2 ?? 1) * H - y,
        len = Math.max(0.01, Math.hypot(dx, dy))
      const offset = (x * dx + y * dy - Math.min(0, W * dx) - Math.min(0, H * dy)) / len
      const radial = l.type === 'radial'
      const stops = [...l.stops]
        .sort((a, b) => a.at - b.at)
        .map((s) => s.color + ' ' + (radial ? pct(s.at) : px(offset + s.at * len)))
      el.style.background =
        (radial
          ? 'radial-gradient(circle ' + px(len) + ' at ' + px(x) + ' ' + px(y)
          : 'linear-gradient(' + Math.atan2(dx, -dy) + 'rad') +
        ',' +
        stops.join(',') +
        ')'
    } else el.style.background = l.fill ?? '#000000'
  })
  return layers
}
export function scramble(scene, layers, enter = false) {
  if (scene.ownerDocument.defaultView.matchMedia('(prefers-reduced-motion:reduce)').matches) return
  const stops = []
  for (const l of layers) {
    if (l.type !== 'text' || !(enter ? l.effect === 'shuffle' : l.scramble)) continue
    const nodes = [...scene.querySelectorAll('[data-layer="' + l.id + '"] span')].map((el) => [
      el,
      Array.from(el.textContent),
    ])
    const start = performance.now() + (enter ? (l.delay ?? 0) : 0) * 1000
    const reset = () => {
      clearInterval(timer)
      for (const [el, chars] of nodes) el.textContent = chars.join('')
    }
    const timer = setInterval(() => {
      const t = (performance.now() - start) / ((l.duration ?? 0.65) * 1000)
      if (t >= 1 || !scene.isConnected) return reset()
      if (t >= 0)
        for (const [el, chars] of nodes)
          el.textContent = chars
            .map((c, i) =>
              i < chars.length * t || /\s/.test(c)
                ? c
                : String.fromCharCode(0x30a1 + Math.floor(Math.random() * 84)),
            )
            .join('')
    }, 42)
    stops.push(reset)
  }
  return () => stops.forEach((f) => f())
}
