import React, { useLayoutEffect, useRef, useState } from 'react'
import { paint, scramble } from '../../../static/js/cover-render.js'

let home
export async function homeLayout(refresh = false) {
  if (refresh || !home)
    home = fetch('/', { cache: 'no-store', signal: AbortSignal.timeout(5000) })
      .then(async (r) => {
        if (!r.ok) throw Error()
        const doc = new DOMParser().parseFromString(await r.text(), 'text/html')
        const list = doc.querySelector('.blog-section > :is(.card-list,.grid-3)')
        if (!list) throw Error()
        const style = list.classList.contains('card-list--fullscreen')
          ? 'fullscreen'
          : list.classList.contains('card-list--feature')
            ? 'feature'
            : list.classList.contains('grid-3')
              ? 'grid'
              : 'horizontal'
        const css = [...doc.querySelectorAll('link[rel=stylesheet]')]
          .map((a) => new URL(a.getAttribute('href'), location.origin))
          .filter(
            (u) =>
              u.origin === location.origin && /^\/(fonts|vendor\/pinned|css\/bundle)/.test(u.pathname),
          )
          .map((u) => u.href)
        return { style, css: [...new Set(css)] }
      })
      .catch(() => ({ style: GLOBAL_CARD, css: [], estimate: true }))
  return home
}
export function Frame({
  view,
  design,
  fields,
  layout,
  onMeasure,
  mode = 'edit',
  replay = 0,
  sceneRef,
  overflow = false,
}) {
  const ref = useRef()
  const [scene, ready] = useState(null)
  const [W, H] = view
  useLayoutEffect(() => {
    const doc = ref.current.contentDocument
    doc.body.className = 'home-page'
    doc.documentElement.lang = 'zh-cn'
    doc.documentElement.dataset.theme = document.querySelector('.wa')?.dataset.scheme || 'dark'
    doc.body.innerHTML =
      '<main id="main" class="site-main"><section class="container blog-home"><section class="blog-section"><div><article data-cover-v1 data-image-reveal="off" class="post-card-fullscreen"><a class="pcf-link"><div class="cv-scene"></div></a></article></div></section></section></main>'
    const list = doc.querySelector('.blog-section > div')
    list.className = layout.style === 'grid' ? 'grid-3' : 'card-list card-list--' + layout.style
    const reset = doc.createElement('style')
    reset.textContent =
      'html,body{margin:0!important;overflow:hidden!important}body.home-page main.site-main, .container.blog-home,.blog-section {padding:0!important;margin-block:0!important;transform:none!important}' +
      (layout.estimate
        ? '*{box-sizing:border-box}.post-card-fullscreen{border:1px solid}.pcf-link{min-height:100svh}@media(max-width:768px){.pcf-link{min-height:min(68vw,320px)}}'
        : '')
    doc.head.append(reset)
    const links = [...layout.css, '/css/cover-v1.css'].map((url) => {
      const link = doc.createElement('link')
      link.rel = 'stylesheet'
      link.href = url
      doc.head.append(link)
      return link
    })
    const root = doc.querySelector('.cv-scene')
    ready(root)
    return () => {
      for (const link of links) link.remove()
      reset.remove()
    }
  }, [layout])
  useLayoutEffect(() => {
    if (!scene) return
    if (sceneRef) sceneRef.current = scene
    const card = scene.closest('article')
    scene.parentElement.classList.toggle('cv-focus', mode === 'focus')
    const measure = () => {
      const box = scene.getBoundingClientRect()
      if (box.width && box.height) onMeasure?.(box, scene)
    }
    const render = () => {
      card.classList.remove('is-card-active')
      const layers = paint(scene, design, fields, true)
      scene.dataset.mode = mode
      if (mode === 'edit') for (const m of scene.querySelectorAll('img')) proxy(m)
      else
        for (const c of scene.querySelectorAll('canvas')) {
          c.parentElement.querySelector('img').style.opacity = ''
          c.remove()
        }
      scene.style.overflow = overflow ? 'visible' : 'hidden'
      scene.parentElement.style.overflow = overflow ? 'visible' : 'hidden'
      card.style.overflow = overflow ? 'visible' : 'hidden'
      measure()
      if (mode === 'enter') {
        void card.offsetWidth
        card.classList.add('is-card-active')
      }
      return ['enter', 'hover', 'focus'].includes(mode)
        ? scramble(scene, layers, mode === 'enter')
        : null
    }
    let stop = render()
    const ro = new ResizeObserver((entries) => {
      if (entries.some((e) => e.target === scene)) {
        stop?.()
        stop = render()
      } else measure()
    })
    ro.observe(scene)
    for (const el of scene.children) ro.observe(el)
    return () => {
      stop?.()
      ro.disconnect()
    }
  }, [scene, W, H, design, fields, mode, replay, overflow])
  return (
    <iframe
      title="封面画板"
      ref={ref}
      width={W}
      height={H}
      tabIndex={-1}
      style={{
        display: 'block',
        border: 0,
        pointerEvents: 'none',
        width: W,
        height: H,
        maxWidth: 'none',
      }}
    />
  )
}

// Draw from the original once, retaining its oriented intrinsic dimensions for crop math.
function proxy(m) {
  const build = () => {
    if (
      !m.isConnected ||
      m.closest('.cv-scene')?.dataset.mode !== 'edit' ||
      !m.complete ||
      Math.max(m.naturalWidth, m.naturalHeight) <= 2048
    )
      return
    let canvas = m.parentElement.querySelector('canvas')
    if (canvas?.dataset.src === m.src) return
    if (!canvas) {
      canvas = m.ownerDocument.createElement('canvas')
      m.after(canvas)
    }
    const ratio = 1600 / Math.max(m.naturalWidth, m.naturalHeight)
    canvas.width = Math.max(1, Math.round(m.naturalWidth * ratio))
    canvas.height = Math.max(1, Math.round(m.naturalHeight * ratio))
    canvas.getContext('2d').drawImage(m, 0, 0, canvas.width, canvas.height)
    canvas.dataset.src = m.src
    canvas.style.cssText = m.style.cssText
    canvas.style.opacity = '1'
    m.style.opacity = '0'
  }
  if (m.complete) build()
  else if (!m.proxyPending) {
    m.proxyPending = true
    m.addEventListener(
      'load',
      () => {
        m.proxyPending = false
        build()
      },
      { once: true },
    )
  }
}
