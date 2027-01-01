import { guidePositions } from './guides.js'
import React, { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Glyph } from './tools.jsx'
import Moveable from 'moveable'
import Selecto from 'selecto'
import { clamp, crop } from '../../../static/js/cover-model.js'
import { Frame } from './frame.jsx'

export default function Canvas(props) {
  const {
    view,
    design,
    fields,
    layout,
    sceneRef,
    box,
    measure,
    selection,
    select,
    layers,
    patch,
    mode,
    zoom,
    setZoom,
    pan,
    setPan,
    replay,
  } = props
  const stage = useRef(),
    plane = useRef(),
    current = useRef(),
    control = useRef(),
    moving = useRef(null)
  const [[sw, sh], resize] = useState([1, 1])
  const scale = zoom || clamp(Math.min((sw - 56) / box.width, (sh - 56) / box.height), 0.1, 4)
  const w = box.width * scale,
    h = box.height * scale
  const { compose, item, guides = { selected: [], lines: [] }, guide, pt } = props
  const editing = mode === 'edit'
  const edit = editing && !compose
  const positions = { x: guidePositions(guides, 'x'), y: guidePositions(guides, 'y') }
  const snap = (n, axis) => {
    const marks = [0, n / 2, n, ...positions[axis].map((p) => n * p)]
    if (guides.margin) marks.push(guides.safe * scale, n - guides.safe * scale)
    return [...new Set(marks)]
  }
  function point(e) {
    const r = plane.current.getBoundingClientRect()
    return [(e.clientX - r.left) / w, (e.clientY - r.top) / h]
  }
  function drag(e, move, finish) {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    el.onpointermove = move
    el.onlostpointercapture = () => {
      el.onpointermove = null
      props.end?.()
      finish?.()
    }
  }
  // The pointer owns the gesture, even if the selection changes on the first frame.
  // Keep the document and history untouched until release.
  function translate(e, layer) {
    if (!e.isPrimary || e.button !== 0 || moving.current) return
    e.stopPropagation()
    if (e.shiftKey) {
      select(
        selection.includes(layer.id)
          ? selection.filter((i) => i !== layer.id)
          : [...selection, layer.id],
      )
      return
    }
    if (!selection.includes(layer.id)) flushSync(() => select([layer.id]))
    const p = current.current,
      root = plane.current
    const nodes = [...root.querySelectorAll('.cv-proxy')].map((proxy) => {
      const id = proxy.dataset.id
      const el = sceneRef.current.querySelector('[data-layer="' + id + '"]')
      return { proxy, el, l: layers.find((v) => v.id === id), box: proxy.getBoundingClientRect() }
    })
    const targets = nodes.filter((n) => p.selection.includes(n.l.id))
    if (!targets.length) return
    const area = root.getBoundingClientRect()
    const lines = ['x', 'y'].map((axis) => {
      const lo = axis === 'x' ? 'left' : 'top',
        hi = axis === 'x' ? 'right' : 'bottom'
      const edges = (a, b) => [a, (a + b) / 2, b]
      const from = edges(
        Math.min(...targets.map((n) => n.box[lo])),
        Math.max(...targets.map((n) => n.box[hi])),
      )
      const to = [
        ...snap(axis === 'x' ? w : h, axis).map((v) => area[lo] + v),
        ...nodes.filter((n) => !targets.includes(n)).flatMap((n) => edges(n.box[lo], n.box[hi])),
      ]
      return from.flatMap((a) => to.map((b) => ({ delta: b - a, line: b - area[lo] })))
    })
    const handles = control.current?.getControlBoxElement()
    const startX = e.clientX,
      startY = e.clientY,
      proxy = e.currentTarget
    const hints = [...root.querySelectorAll('.cv-snap')]
    let dx = 0,
      dy = 0
    // A preview or undo can detach the captured node before pointerup.
    const cancel = () => stop({ pointerId: e.pointerId, type: 'pointercancel' })
    moving.current = { proxy, cancel }
    window.addEventListener('blur', cancel)
    const snapDelta = (delta, i, alt) => {
      const hit =
        guides.magnet &&
        !alt &&
        lines[i].reduce(
          (best, v) => (Math.abs(v.delta - delta) < Math.abs(best.delta - delta) ? v : best),
          { delta: Infinity },
        )
      const active = hit && Math.abs(hit.delta - delta) <= 3 && delta !== 0
      hints[i].hidden = !active
      if (!active) return delta
      hints[i].style[i ? 'top' : 'left'] = hit.line + 'px'
      return hit.delta
    }
    function move(m) {
      if (m.pointerId !== e.pointerId) return
      dx = snapDelta(m.clientX - startX, 0, m.altKey)
      dy = snapDelta(m.clientY - startY, 1, m.altKey)
      const offset = dx + 'px ' + dy + 'px'
      for (const n of targets) {
        n.proxy.style.translate = offset
        n.el.style.translate = dx / scale + 'px ' + dy / scale + 'px'
      }
      if (handles) handles.style.translate = offset
    }
    function stop(m) {
      if (m.pointerId !== e.pointerId) return
      if (m.type === 'pointerup') move(m)
      proxy.onpointermove =
        proxy.onpointerup =
        proxy.onlostpointercapture =
        proxy.onpointercancel =
          null
      window.removeEventListener('blur', cancel)
      moving.current = null
      for (const n of targets) {
        n.proxy.style.translate = ''
        n.el.style.translate = ''
      }
      if (handles) handles.style.translate = ''
      for (const hint of hints) hint.hidden = true
      if (m.type !== 'pointercancel' && (dx || dy)) {
        const edits = Object.fromEntries(
          targets.map(({ l }) => [
            l.id,
            { x: clamp(l.x + dx / w, -4, 5), y: clamp(l.y + dy / h, -4, 5) },
          ]),
        )
        flushSync(() => p.patch(edits))
      }
      control.current?.updateRect()
    }
    proxy.setPointerCapture(e.pointerId)
    proxy.onpointermove = move
    proxy.onpointerup = proxy.onpointercancel = proxy.onlostpointercapture = stop
  }
  function adjust(e, zoom) {
    if (!zoom && e.button !== 0) return
    const l = item
    const el = sceneRef.current?.querySelector('[data-layer="' + l.id + '"]')
    const m = el?.querySelector('img')
    if (!m?.naturalWidth) return
    const { width: W, height: H } = box.rects[l.id]
    const geom = crop(l, W, H, m.naturalWidth, m.naturalHeight)
    const angle = ((l.tilt || 0) * Math.PI) / 180,
      c = Math.cos(angle),
      s = Math.sin(angle)
    const [x, y] = point(e)
    const dx = x * box.width - (l.x * box.width - (l.ax || 0) * W) - geom.x - geom.w / 2,
      dy = y * box.height - (l.y * box.height - (l.ay || 0) * H) - geom.y - geom.h / 2
    const fx = clamp(0.5 + ((dx * c + dy * s) / geom.w) * (l.flipx ? -1 : 1), 0, 1)
    const fy = clamp(0.5 + ((-dx * s + dy * c) / geom.h) * (l.flipy ? -1 : 1), 0, 1)
    const tx = (dx + geom.x + geom.w / 2) / W,
      ty = (dy + geom.y + geom.h / 2) / H
    const fit = l.fit === 'contain' ? 'free' : l.fit || 'cover'
    let result
    const apply = (mx, my, z) => {
      result = {
        fit,
        fx,
        fy,
        tx: clamp(tx + mx / W / scale, -3, 4),
        ty: clamp(ty + my / H / scale, -3, 4),
        zoom: z,
      }
      if (zoom) patch({ [l.id]: result }, 'crop')
      else {
        m.fitCover?.({ ...l, ...result })
        const marker = plane.current?.querySelector('.cv-crop span')
        if (marker) {
          marker.style.left = (l.x - (l.ax || 0) * l.w) * w + result.tx * W * scale + 'px'
          marker.style.top = (l.y - (l.ay || 0) * l.h) * h + result.ty * H * scale + 'px'
        }
      }
    }
    if (zoom)
      apply(
        0,
        0,
        clamp((l.zoom || 1) * Math.exp(-e.deltaY * 0.0015), fit === 'cover' ? 1 : 0.05, 30),
      )
    else
      drag(
        e,
        (m) => apply(m.clientX - e.clientX, m.clientY - e.clientY, l.zoom || 1),
        () => {
          if (result) patch({ [l.id]: result })
        },
      )
  }

  current.current = { ...props, scale, w, h }
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([item]) =>
      resize([item.contentRect.width, item.contentRect.height]),
    )
    ro.observe(stage.current)
    return () => ro.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (!edit) return
    const parent = plane.current
    const move = (control.current = new Moveable(parent, {
      container: parent,
      draggable: false,
      passDragArea: true,
      resizable: true,
      checkResizableError: false,
      rotatable: true,
      origin: false,
      snappable: false,
      snapDirections: {
        top: true,
        left: true,
        bottom: true,
        right: true,
        center: true,
        middle: true,
      },
      elementSnapDirections: {
        top: true,
        left: true,
        bottom: true,
        right: true,
        center: true,
        middle: true,
      },
      snapThreshold: 3,
      throttleRotate: 0,
      throttleResize: 0,
      hideDefaultLines: false,
    }))
    const marquee = new Selecto({
      container: stage.current,
      dragContainer: parent,
      selectableTargets: ['.cv-proxy'],
      selectByClick: true,
      selectFromInside: false,
      hitRate: 0,
      toggleContinueSelect: 'shift',
      keyContainer: window,
    })
    marquee
      .on('dragStart', (e) => {
        if (
          e.inputEvent.target.closest('.cv-guide-handle') ||
          move.isMoveableElement(e.inputEvent.target) ||
          e.inputEvent.target.closest('.cv-proxy') ||
          current.current.space.current
        )
          e.stop()
      })
      .on('selectEnd', (e) => current.current.select(e.selected.map((t) => t.dataset.id)))
    let start
    const begin = (e) => {
      const p = current.current
      start = p
      move.snappable = !!p.guides.magnet && !e.inputEvent?.altKey
      const item = p.layers.find((l) => l.id === p.selection[0])
      move.keepRatio = !!item?.ratio || !!e.inputEvent?.shiftKey
    }
    function update(e, kind) {
      if (!start) return
      const { layers, w, h, patch } = start,
        edits = {}
      for (const part of e.events || [e]) {
        const id = part.target.dataset.id,
          l = layers.find((l) => l.id === id)
        if (!l || l.locked) continue
        const [dx, dy] = (part.drag || part).beforeDist || [0, 0]
        const next = { x: l.x + dx / w, y: l.y + dy / h }
        if (kind === 'rotate') {
          next.angle = ((l.angle || 0) + part.beforeDist) % 360
          if (!e.events) {
            next.x = l.x
            next.y = l.y
          }
        }
        if (kind === 'resize') {
          const dw = part.dist[0],
            dh = part.dist[1]
          next.w = clamp(part.width / w, 0.001, 5)
          next.h = clamp(part.height / h, 0.001, 5)
          next.x += (dw * (l.ax ?? 0)) / w
          next.y += (dh * (l.ay ?? 0)) / h
          if (l.type === 'text' && !l.h && !part.direction[1]) next.h = 0
          if (l.type === 'text' && move.keepRatio) {
            const factor = part.width / (part.width - dw)
            for (const k of ['size', 'tracking', 'word', 'paragraph', 'min', 'max'])
              if (l[k]) next[k] = l[k] * factor
          }
        }
        edits[id] = next
      }
      patch(edits, 'gesture')
    }
    for (const kind of ['resize', 'rotate'])
      for (const suffix of ['', 'Group']) {
        move
          .on(kind + suffix + 'Start', begin)
          .on(kind + suffix, (e) => update(e, kind))
          .on(kind + suffix + 'End', () => {
            current.current.end()
            start = null
          })
      }
    const wheel = (e) => {
      e.preventDefault()
      if (moving.current || move.isDragging()) return
      const p = current.current,
        s = clamp(p.scale * Math.exp(-e.deltaY * 0.0015), 0.1, 4),
        r = stage.current.getBoundingClientRect()
      const d = s / p.scale
      p.setPan([
        p.pan[0] * d + (e.clientX - r.left - r.width / 2) * (1 - d),
        p.pan[1] * d + (e.clientY - r.top - r.height / 2) * (1 - d),
      ])
      p.setZoom(s)
    }
    stage.current.addEventListener('wheel', wheel, { passive: false })
    const host = stage.current
    return () => {
      moving.current?.cancel()
      host.removeEventListener('wheel', wheel)
      move.destroy()
      marquee.destroy()
      control.current = null
    }
  }, [edit])
  useLayoutEffect(() => {
    const move = control.current
    if (!move) return
    if (moving.current && !moving.current.proxy.isConnected) moving.current.cancel()
    const proxies = [...plane.current.querySelectorAll('.cv-proxy')]
    const targets = proxies.filter((el) => selection.includes(el.dataset.id))
    if (!move.isDragging() && !moving.current) {
      const previous = move.getTargets()
      const changed =
        previous.length !== targets.length || targets.some((t, i) => previous[i] !== t)
      move.setState({
        snappable: !!guides.magnet,
        target: targets.length === 1 ? targets[0] : targets,
        elementGuidelines: proxies.filter((el) => !targets.includes(el)),
        verticalGuidelines: snap(w, 'x'),
        horizontalGuidelines: snap(h, 'y'),
      })
      // Moveable batches property setters. Flush before measuring a different target.
      if (changed) move.forceUpdate()
      move.updateRect()
    }
  }, [selection, box, mode, w, h, pan, edit, guides, layers])
  return (
    <div
      className="cv-stage"
      ref={stage}
      tabIndex={0}
      onWheel={(e) => {
        if (editing && compose && item) adjust(e, true)
      }}
      onPointerMove={(e) => {
        if (!pt?.current) return
        const [x, y] = point(e)
        pt.current.textContent =
          'X ' +
          Math.round(x * box.width) +
          '  Y ' +
          Math.round(y * box.height) +
          (item
            ? '  Δ ' +
              Math.round((x - item.x) * box.width) +
              ' / ' +
              Math.round((y - item.y) * box.height)
            : '')
      }}
      onPointerDownCapture={(e) => {
        if (!editing || e.button === 2) return
        stage.current.focus({ preventScroll: true })
        if (!props.space.current && e.button !== 1) return
        e.stopPropagation()
        const el = stage.current
        el.setPointerCapture(e.pointerId)
        el.onpointermove = (m) =>
          setPan([pan[0] + m.clientX - e.clientX, pan[1] + m.clientY - e.clientY])
        el.onlostpointercapture = () => {
          el.onpointermove = null
        }
      }}
    >
      <div
        className="cv-plane"
        ref={plane}
        onDoubleClick={(e) => {
          if (!editing) return
          const id = e.target.closest('[data-id]')?.dataset.id
          const layer = layers.find((l) => l.id === id)
          if (layer?.type === 'text') {
            select([id])
            props.editText()
          } else if (!layer || layer.type === 'image') {
            select([layer?.type === 'image' ? id : 'background'])
            props.setCompose(!compose)
          }
        }}
        style={{ width: w, height: h, left: (sw - w) / 2 + pan[0], top: (sh - h) / 2 + pan[1] }}
      >
        <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}>
          <div
            style={{
              transformOrigin: '0 0',
              transform:
                'translate(' +
                -box.left * scale +
                'px,' +
                -box.top * scale +
                'px) scale(' +
                scale +
                ')',
            }}
          >
            <Frame
              {...{ view, design, fields, layout, sceneRef, mode, replay }}
              onMeasure={measure}
            />
          </div>
        </div>
        {edit &&
          layers
            .filter(
              (l) =>
                (!l.locked || selection.includes(l.id)) &&
                !l.hidden &&
                (l.type === 'text' ||
                  l.type === 'image' ||
                  l.w < 1 ||
                  l.h < 1 ||
                  selection.includes(l.id)),
            )
            .map((l) => {
              const r = box.rects[l.id] || {}
              return (
                <div
                  key={l.id}
                  className={l.locked ? 'cv-locked-outline' : 'cv-proxy'}
                  data-active={selection.includes(l.id)}
                  data-id={l.id}
                  style={{
                    width: l.w ? w * l.w : (r.width || 0) * scale,
                    height: l.h ? h * l.h : (r.height || 0) * scale,
                    left: l.x * w,
                    top: l.y * h,
                    transformOrigin: (l.ax || 0) * 100 + '% ' + (l.ay || 0) * 100 + '%',
                    transform:
                      'translate(' +
                      -(l.ax || 0) * 100 +
                      '%,' +
                      -(l.ay || 0) * 100 +
                      '%) rotate(' +
                      (l.angle || 0) +
                      'deg)',
                  }}
                  onPointerDown={l.locked ? undefined : (e) => translate(e, l)}
                />
              )
            })}
        {editing && (
          <div className="cv-aids">
            <i className="cv-snap" hidden />
            <i className="cv-snap hor" hidden />
            {positions.x.map((p) => (
              <i key={'x' + p} style={{ left: p * 100 + '%' }} />
            ))}
            {positions.y.map((p) => (
              <i key={'y' + p} className="hor" style={{ top: p * 100 + '%' }} />
            ))}
            {guides.margin && <div className="cv-safe" style={{ inset: guides.safe * scale }} />}
            {guides.avoid && (
              <>
                <small style={{ top: 0, width: '100%', height: 72 * scale }}>导航 · 估算</small>
                <small style={{ bottom: 0, right: 0, width: 240 * scale, height: 68 * scale }}>
                  播放器
                </small>
                <small style={{ top: '38%', right: 0, width: 200 * scale, height: 180 * scale }}>
                  便利贴
                </small>
              </>
            )}
            {guides.ruler &&
              ['x', 'y'].map((axis) => (
                <div
                  key={axis}
                  className={'cv-guide-handle cv-ruler ' + axis}
                  style={{
                    backgroundSize:
                      axis === 'x' ? 100 * scale + 'px 100%' : '100% ' + 100 * scale + 'px',
                  }}
                  onPointerDown={(e) =>
                    drag(e, (m) => {
                      const p = point(m)[axis === 'x' ? 0 : 1]
                      guide({ ...guides, lines: [...guides.lines, { axis, p: clamp(p, 0, 1) }] })
                    })
                  }
                >
                  {Array.from(
                    { length: Math.floor((axis === 'x' ? box.width : box.height) / 100) },
                    (_, i) => (
                      <span key={i} style={{ [axis === 'x' ? 'left' : 'top']: i * 100 * scale }}>
                        {i * 100}
                      </span>
                    ),
                  )}
                </div>
              ))}
            {compose && item && (
              <div className="cv-crop" onPointerDown={(e) => adjust(e, false)}>
                <span
                  style={{
                    left: (item.x + ((item.tx ?? 0.5) - (item.ax ?? 0)) * item.w) * w,
                    top: (item.y + ((item.ty ?? 0.5) - (item.ay ?? 0)) * item.h) * h,
                  }}
                >
                  <Glyph name="中心线" />
                </span>
              </div>
            )}
            {item?.stops &&
              [1, 2].map((i) => (
                <button
                  key={i}
                  className="cv-guide-handle cv-stop"
                  aria-label={'渐变点 ' + i}
                  style={{
                    left: (item.x + (item['x' + i] - (item.ax || 0)) * item.w) * w,
                    top: (item.y + (item['y' + i] - (item.ay || 0)) * item.h) * h,
                  }}
                  onPointerDown={(e) =>
                    drag(e, (m) => {
                      const [x, y] = point(m)
                      patch(
                        {
                          [item.id]: {
                            ['x' + i]: clamp((x - item.x) / item.w + (item.ax || 0), -2, 3),
                            ['y' + i]: clamp((y - item.y) / item.h + (item.ay || 0), -2, 3),
                          },
                        },
                        'gradient',
                      )
                    })
                  }
                >
                  {i}
                </button>
              ))}
          </div>
        )}
      </div>
      <output>
        {box.width.toFixed(1)} × {box.height.toFixed(1)} px　{Math.round(scale * 100)}%
      </output>
    </div>
  )
}
