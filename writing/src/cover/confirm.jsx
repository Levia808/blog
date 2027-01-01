import React, { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  X,
  Trash2,
  LogOut,
  LayoutTemplate,
  History,
  TriangleAlert,
  Save,
  CloudUpload,
} from 'lucide'
import { Icon } from '../icon.jsx'

const icons = {
  clear: Trash2,
  leave: LogOut,
  template: LayoutTemplate,
  restore: History,
  overwrite: TriangleAlert,
  save: Save,
  submit: CloudUpload,
}

// Keep the outgoing card mounted while a different button takes over.
export function useConfirm() {
  const [cards, setCards] = useState([])
  const current = cards.find((c) => !c.closing)
  const pending = useRef(null)
  function dismiss(value) {
    const card = pending.current
    if (!card) return
    pending.current = null
    card.resolve(value)
    setCards((list) => list.map((c) => (c === card ? { ...c, closing: true } : c)))
    if (!card.message) card.source?.focus({ preventScroll: true })
  }
  function ask(options, source) {
    const previous = pending.current
    dismiss(null)
    if (
      previous &&
      previous.source === source &&
      previous.kind === options.kind &&
      !previous.message &&
      !options.message
    )
      return Promise.resolve(null)
    return new Promise((resolve) => {
      const card = { ...options, source, resolve }
      pending.current = card
      setCards((list) => [...list.filter((c) => c.source !== source), card])
    })
  }
  useLayoutEffect(
    () => () => {
      pending.current?.resolve(null)
      pending.current = null
    },
    [],
  )
  const modal = current?.message ? null : current
  const overlay = (
    <>
      {modal && <div className="cv-shade" onClick={() => dismiss(null)} />}
      {cards.map((card) => (
        <Card
          key={card.source?.dataset.cvOrigin || card.kind}
          card={card}
          dismiss={dismiss}
          done={() => setCards((list) => list.filter((c) => c !== card))}
        />
      ))}
    </>
  )
  function notifySaving(source, work) {
    ask({ kind: 'save', message: '正在保存到本机…' }, source)
    const ticket = pending.current
    work.then((saved) => {
      if (pending.current === ticket)
        ask({ kind: 'save', message: saved ? '封面已存本机' : '未能保存，请重试' }, source)
    })
  }
  return { ask, modal, overlay, dismiss, notifySaving }
}

function Card({ card, dismiss, done }) {
  const shell = useRef(),
    content = useRef(),
    input = useRef(),
    safe = useRef()
  const [error, showError] = useState(false)
  const { source, kind, closing, message } = card
  const [name, setName] = useState(card.value || '')
  const motion = useRef({ progress: 0 })
  useLayoutEffect(() => {
    const node = shell.current,
      body = content.current
    const m = motion.current
    const reduce = matchMedia('(prefers-reduced-motion:reduce)')
    let frame
    const from = m.progress,
      to = closing ? 0 : 1
    const previous = m.rect
    const duration = reduce.matches ? 0 : closing ? 310 * from : previous ? 320 : 485
    const start = performance.now()
    let box, anchor
    function measure() {
      box = body.getBoundingClientRect()
      anchor = source?.getBoundingClientRect()
      if (!anchor?.width) anchor = new DOMRect(innerWidth / 2 - 22, innerHeight / 2 - 22, 44, 44)
    }
    function paint(t = 1) {
      const p = m.progress,
        mix = (a, b) => a + (b - a) * p
      const a = previous || anchor,
        b = closing ? anchor : box
      const w = a.width + (b.width - a.width) * t,
        h = a.height + (b.height - a.height) * t
      const left = a.left + (b.left - a.left) * t,
        top = a.top + (b.top - a.top) * t
      const x = left + w / 2,
        y = top + h / 2
      m.rect = { left, top, width: w, height: h }
      Object.assign(node.style, {
        width: w + 'px',
        height: h + 'px',
        borderRadius: mix(11, message ? 14 : 25) + 'px',
        transform: 'translate3d(' + x + 'px,' + y + 'px,0) translate(-50%,-50%)',
      })
      const scale = Math.min(w / (box.width || 1), h / (box.height || 1), 1)
      Object.assign(body.firstElementChild.style, {
        transform:
          'translate3d(' +
          (x - box.left - box.width / 2) +
          'px,' +
          (y - box.top - box.height / 2) +
          'px,0) scale(' +
          scale +
          ')',
        opacity: Math.min(1, Math.max(0, (p - 0.15) * 1.75)),
        pointerEvents: p > 0.6 && !closing ? 'auto' : 'none',
      })
    }
    function tick(now) {
      const t = duration ? Math.min(1, Math.max(0, (now - start) / duration)) : 1
      m.progress = from + (to - from) * (1 - (1 - t) ** 4)
      paint(1 - (1 - t) ** 4)
      if (t < 1) frame = requestAnimationFrame(tick)
      else if (closing) done()
    }
    function resize() {
      const old = box
      measure()
      if (
        m.progress === 1 &&
        !closing &&
        (old.width !== box.width || old.height !== box.height || old.x !== box.x || old.y !== box.y)
      )
        paint()
    }
    measure()
    tick(start)
    const ro = new ResizeObserver(resize)
    ro.observe(body)
    window.addEventListener('resize', resize)
    source?.classList.add('cv-away')
    return () => {
      source?.classList.remove('cv-away')
      cancelAnimationFrame(frame)
      ro.disconnect()
      window.removeEventListener('resize', resize)
    }
  }, [closing, source, kind, message])
  useLayoutEffect(() => {
    if (closing) return
    if (message) {
      const escape = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopImmediatePropagation()
          dismiss(null)
        }
      }
      window.addEventListener('keydown', escape, true)
      const timer = setTimeout(() => dismiss(null), 3000)
      return () => {
        clearTimeout(timer)
        window.removeEventListener('keydown', escape, true)
      }
    }
    const focus = input.current || safe.current
    focus.focus({ preventScroll: true })
    input.current?.select()
    const key = (e) => {
      if (e.isComposing) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        dismiss(null)
      }
      if (e.key === 'Tab') {
        const items = [...content.current.querySelectorAll('button,input')]
        const next = items.indexOf(document.activeElement) + (e.shiftKey ? -1 : 1)
        e.preventDefault()
        items[(next + items.length) % items.length].focus()
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [closing, card])
  function submit(e) {
    e.preventDefault()
    if (closing || e.nativeEvent.isComposing) return
    if (card.input && !name.trim()) {
      showError(true)
      input.current.focus()
      return
    }
    dismiss(card.input ? name.trim() : true)
  }
  return (
    <div
      className="cv-flight"
      inert={closing}
      data-out={closing || undefined}
      data-notice={!!message}
    >
      <div className="cv-glass" ref={shell} aria-hidden="true" />
      <div className="cv-target" ref={content}>
        {message ? (
          <div className="cv-notice" role="status">
            <Icon glyph={Check} />
            {message}
            <button type="button" aria-label="关闭提示" onClick={() => dismiss(null)}>
              <Icon glyph={X} />
            </button>
          </div>
        ) : (
          <form
            className="cv-confirm"
            role="dialog"
            aria-modal="true"
            aria-label={card.title}
            data-danger={!!card.danger}
            onSubmit={submit}
          >
            <button
              className="cv-confirm-close"
              type="button"
              aria-label="关闭弹窗"
              onClick={() => dismiss(null)}
            >
              <Icon glyph={X} />
            </button>
            <div className="cv-symbol">
              <Icon glyph={icons[kind] || Check} />
            </div>
            <h2>{card.title}</h2>
            {card.detail.map((line) => (
              <p key={line}>{line}</p>
            ))}
            {card.input && (
              <label>
                模板名称
                <input
                  ref={input}
                  maxLength={45}
                  value={name}
                  placeholder="输入名称"
                  aria-invalid={error}
                  onChange={(e) => {
                    setName(e.target.value)
                    showError(false)
                  }}
                />
              </label>
            )}
            {error && <small role="alert">请填写模板名称</small>}
            <div className="cv-confirm-actions">
              <button ref={safe} type="button" onClick={() => dismiss(card.back ? 'back' : null)}>
                {card.cancel || '取消'}
              </button>
              <button type="submit">{card.accept}</button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}

export function useArticleConfirm(dark) {
  const { ask, modal, overlay, dismiss } = useConfirm()
  const ref = useRef()
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (modal) {
      el.showModal()
      el.querySelector('.cv-confirm-actions button')?.focus()
    } else el.close()
  }, [modal])
  const prompt = createPortal(
    <dialog
      ref={ref}
      className="cv-clear-host"
      data-scheme={dark ? 'dark' : 'light'}
      onCancel={(e) => {
        e.preventDefault()
        dismiss(null)
      }}
    >
      {overlay}
    </dialog>,
    document.body,
  )
  return { ask, prompt, dismiss }
}

export function ClearDesign({ onClear, dark }) {
  const { ask, prompt } = useArticleConfirm(dark)
  return (
    <>
      <button
        onClick={async (e) => {
          if (
            await ask(
              {
                kind: 'clear',
                title: '清除封面设计？',
                detail: ['将移除这张封面的所有图层和排版。', '原图和文章正文会保留。'],
                danger: true,
                accept: '清除设计',
              },
              e.currentTarget,
            )
          )
            onClear()
        }}
      >
        清除设计
      </button>
      {prompt}
    </>
  )
}
