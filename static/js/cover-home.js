import { paint, scramble } from './cover-render.js'
import { validateDesign } from './cover-model.js'
for (const card of document.querySelectorAll('article[data-cover-v1]')) {
  const design = JSON.parse(card.dataset.coverV1)
  if (!validateDesign(design)) continue
  const scene = card.querySelector('.cv-scene'),
    fields = JSON.parse(card.dataset.fields)
  const bar = card.querySelector('.pcf-video-bar')
  const reduced = matchMedia('(prefers-reduced-motion:reduce)')
  let layers,
    stop,
    playing = false,
    video
  function playback() {
    if (!video) return
    if (!playing || reduced.matches || video.parentElement.hidden) {
      video.pause()
      return
    }
    if (video.getAttribute('src') !== video.dataset.src) video.src = video.dataset.src
    video.play().catch(() => {})
  }
  const update = () => {
    stop?.()
    layers = paint(scene, design, fields)
    card.querySelector('.cv-fallback')?.remove()
    const next = scene.querySelector('video')
    if (bar) bar.hidden = !next
    if (video !== next) video?.pause()
    video = next
    if (video && bar) {
      video.ontimeupdate = () => {
        if (video.duration)
          bar.firstElementChild.style.width = (video.currentTime / video.duration) * 100 + '%'
      }
    }
    playback()
  }
  update()
  const resize = new ResizeObserver((entries) => {
    if (entries.some((e) => e.target === scene)) update()
    for (const m of scene.querySelectorAll('img,video')) m.fitCover?.()
  })
  resize.observe(scene)
  for (const el of scene.children) resize.observe(el)
  window.addEventListener('resize', update)
  if (bar) {
    new IntersectionObserver(([entry]) => {
      playing = entry.isIntersecting
      playback()
    }).observe(scene)
    reduced.addEventListener('change', playback)
  }
  const animate = (enter) => {
    stop?.()
    stop = scramble(scene, layers, enter)
  }
  for (const e of ['pointerenter', 'focusin']) card.addEventListener(e, () => animate(false))
  for (const e of ['pointerleave', 'focusout']) card.addEventListener(e, () => stop?.())
  new MutationObserver(() => {
    if (card.classList.contains('is-card-active')) animate(true)
  }).observe(card, { attributes: true, attributeFilter: ['class'] })
}
