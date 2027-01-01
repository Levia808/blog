export function download(blob, name) {
  const a = document.createElement('a')
  a.download = name
  a.href = URL.createObjectURL(blob)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
export function inspect(scene, layers) {
  const messages = new Set(),
    box = scene.getBoundingClientRect()
  const rects = []
  for (const l of layers) {
    if (l.hidden) continue
    const el = scene.querySelector('[data-layer="' + l.id + '"]')
    if (!el) continue
    const r = el.getBoundingClientRect()
    if (
      r.left < box.left - 0.1 ||
      r.top < box.top - 0.1 ||
      r.right > box.right + 0.1 ||
      r.bottom > box.bottom + 0.1
    )
      messages.add((l.name || l.id) + '越界')
    if (l.type === 'text') {
      if (
        (l.h && el.scrollHeight > el.clientHeight + 1) ||
        (l.w && el.scrollWidth > el.clientWidth + 1) ||
        (l.legacy && el.firstChild.scrollHeight > el.firstChild.clientHeight + 1)
      )
        messages.add((l.name || l.id) + '裁字')
      if (
        rects.some((b) => b.right > r.left && b.left < r.right && b.bottom > r.top && b.top < r.bottom)
      )
        messages.add('文字框重叠')
      rects.push(r)
      const span = el.querySelector('span:last-child')
      if (span?.firstChild?.length > 1) {
        const range = scene.ownerDocument.createRange(),
          node = span.firstChild
        range.setStart(node, node.length - 2)
        range.setEnd(node, node.length)
        if (range.getClientRects().length > 1) messages.add('可能有孤字')
      }
    }
  }
  if ([...scene.ownerDocument.fonts].some((f) => f.status === 'error' && f.family.startsWith('cv-')))
    messages.add('字体加载失败')
  if ([...scene.querySelectorAll('img')].some((i) => i.complete && !i.naturalWidth))
    messages.add('图片加载失败')
  if (scene.querySelector('video')?.error) messages.add('视频失败，使用静态图')
  return [...messages].join(' · ')
}
export async function proof(scene, fmt, say) {
  const proxies = [...scene.querySelectorAll('canvas')]

  try {
    say('正在核对字体与素材…')
    await scene.ownerDocument.fonts.ready
    const images = [...scene.querySelectorAll('img')]
    for (const img of images) {
      if (new URL(img.src).origin !== location.origin) throw Error('跨域图片，请改用同源素材')
      await img.decode()
    }
    if ([...scene.ownerDocument.fonts].some((f) => f.status === 'error' && f.family.startsWith('cv-')))
      throw Error('字体加载失败')
    const video = scene.querySelector('video')
    if (video && (!video.videoWidth || new URL(video.src).origin !== location.origin))
      throw Error('视频帧不可读取')
    const { toCanvas } = await import('html-to-image')
    if (
      [...scene.querySelectorAll('.cv-layer,span')].some((el) => el.style.fontFamily.startsWith('cv-'))
    )
      throw Error('自定义字体无法可靠嵌入，请用浏览器截图')
    for (const c of proxies) c.previousElementSibling.style.opacity = '1'
    const canvas = await toCanvas(scene, {
      pixelRatio: 1,
      backgroundColor: '#242421',
      filter: (node) => node.nodeName !== 'CANVAS',
      preferredFontFormat: 'woff2',
    })
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/' + fmt, 0.96))
    if (!blob) throw Error('无法生成图像')
    download(blob, 'cover-' + canvas.width + 'x' + canvas.height + '-静帧.' + fmt)
    say('已导出 ' + canvas.width + ' × ' + canvas.height + ' 静帧')
  } catch (e) {
    say('校样失败 · ' + e.message)
  } finally {
    for (const c of proxies) if (c.previousElementSibling) c.previousElementSibling.style.opacity = '0'
  }
}

// Sample the composited background at glyph boxes, without including text ink.
export async function contrast(scene, say) {
  try {
    if (scene.querySelector('video')) throw Error('动态画面')
    for (const m of scene.querySelectorAll('img')) {
      if (new URL(m.src).origin !== location.origin) throw Error('跨域素材')
      await m.decode()
    }
    await scene.ownerDocument.fonts.ready
    const { toCanvas } = await import('html-to-image')
    const canvas = await toCanvas(scene, {
      pixelRatio: 1,
      backgroundColor: '#242421',
      skipFonts: true,
      filter: (node) => !node.classList?.contains('cv-content'),
    })
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const base = scene.getBoundingClientRect()
    const luminance = (rgb) =>
      rgb.slice(0, 3).reduce((total, v, i) => {
        const n = v / 255
        return (
          total + [0.2126, 0.7152, 0.0722][i] * (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
        )
      }, 0)
    const weak = []
    const color = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    let min = Infinity
    for (const el of scene.children) {
      if (el.hidden) continue
      for (const span of el.querySelectorAll('span')) {
        const css = scene.ownerDocument.defaultView.getComputedStyle(span)
        color.clearRect(0, 0, 1, 1)
        color.fillStyle = css.color
        color.fillRect(0, 0, 1, 1)
        const rgb = color.getImageData(0, 0, 1, 1).data
        const alpha = (rgb[3] / 255) * Number(el.style.opacity || 1)
        const limit = parseFloat(css.fontSize) >= (+css.fontWeight >= 700 ? 18.67 : 24) ? 3 : 4.5
        const range = scene.ownerDocument.createRange()
        const node = span.firstChild
        if (!node) continue
        for (let i = 0; i < node.length; i += Math.max(1, Math.floor(node.length / 200))) {
          range.setStart(node, i)
          range.setEnd(node, i + 1)
          const r = range.getBoundingClientRect(),
            x = r.x - base.x + r.width / 2,
            y = r.y - base.y + r.height / 2
          if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) continue
          const bg = Array.from(ctx.getImageData(x, y, 1, 1).data)
          const a = luminance(bg),
            b = luminance(bg.map((v, k) => v * (1 - alpha) + rgb[k] * alpha))
          const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
          min = Math.min(min, ratio)
          if (ratio < limit && !weak.includes(el.dataset.layer)) weak.push(el.dataset.layer)
        }
      }
    }
    if (!isFinite(min)) throw Error('没有可见文字')
    say('采样最低 ' + min.toFixed(2) + '∶1' + (weak.length ? ' · 对比偏弱 ' + weak.join('、') : ''))
  } catch (e) {
    say('无法检测对比度 · ' + e.message)
  }
}
