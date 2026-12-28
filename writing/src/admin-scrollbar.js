// Keep the browser's scrolling mechanics. Paint one handle for the area
// being scrolled, including the document on phones and native dialogs.
export function mountScrollbar() {
  const root = document.documentElement
  const bar = document.createElement('div')
  bar.className = 'desk-scrollbar'
  bar.setAttribute('aria-hidden', 'true')
  let target, drag, fade, frame
  function hide() {
    clearTimeout(fade)
    bar.classList.remove('shown')
  }
  function fadeLater() {
    clearTimeout(fade)
    if (!drag) fade = setTimeout(hide, 850)
  }
  function paint() {
    frame = 0
    if (!target?.isConnected || target.scrollHeight <= target.clientHeight || !target.clientHeight) {
      hide()
      return
    }
    // A closing dialog can still scroll while its exit transition keeps it rendered.
    // Never reparent its last pending frame into the underlying page.
    const modal = target.closest('dialog')
    if (modal && !modal.open) return hide()
    const viewport = target === document.scrollingElement
    const rect = viewport ? { top: 0, right: root.clientWidth } : target.getBoundingClientRect()
    if (bar.parentNode !== (modal || document.body)) (modal || document.body).append(bar)
    const height = target.clientHeight
    const track = height - 12
    if (track < 20) return hide()
    const size = Math.min(track, Math.max(30, (track * height) / target.scrollHeight))
    const y = ((track - size) * target.scrollTop) / (target.scrollHeight - height)
    bar.style.height = size + 'px'
    bar.style.transform = 'translate3d(' + (rect.right - 15) + 'px,' + (rect.top + 6 + y) + 'px,0)'
    bar.classList.add('shown')
    fadeLater()
  }
  function show(el) {
    if (drag && el !== target) return
    target = el
    if (!frame) frame = requestAnimationFrame(paint)
  }
  document.addEventListener(
    'scroll',
    (event) => show(event.target === document ? document.scrollingElement : event.target),
    true,
  )
  // Discover a handle on approach, even before the first wheel event.
  document.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType !== 'mouse' || drag || event.target === bar) return
      for (let node = event.target; node; node = node.parentElement) {
        if (node.clientHeight < 32 || node.scrollHeight <= node.clientHeight) continue
        const gap =
          (node === document.scrollingElement ? root.clientWidth : node.getBoundingClientRect().right) -
          event.clientX
        if (gap >= 0 && gap < 16 && /auto|scroll/.test(getComputedStyle(node).overflowY)) {
          show(node)
          break
        }
      }
    },
    { passive: true },
  )
  bar.onpointerenter = () => clearTimeout(fade)
  bar.onpointerleave = fadeLater
  bar.onpointerdown = (event) => {
    if (event.button !== 0) return
    event.preventDefault()
    clearTimeout(fade)
    bar.setPointerCapture(event.pointerId)
    const distance = target.clientHeight - 12 - parseFloat(bar.style.height)
    if (distance <= 0) return
    drag = {
      y: event.clientY,
      top: target.scrollTop,
      scale: (target.scrollHeight - target.clientHeight) / distance,
    }
    bar.classList.add('dragging')
  }
  bar.onpointermove = (event) => {
    if (drag) target.scrollTop = drag.top + (event.clientY - drag.y) * drag.scale
  }
  bar.onlostpointercapture = () => {
    drag = null
    bar.classList.remove('dragging')
    fadeLater()
  }
  bar.addEventListener(
    'wheel',
    (event) => {
      if (event.ctrlKey) return
      event.preventDefault()
      target.scrollTop +=
        event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? target.clientHeight : 1)
    },
    { passive: false },
  )
  window.addEventListener('resize', hide)
  document.addEventListener('close', hide, true)
  root.classList.add('desk-scroll')
}
