import React, { useLayoutEffect, useRef } from 'react'
import { Glyph, Tool } from './tools.jsx'
import { types, sources } from '../../../static/js/cover-model.js'

export default function LayerMenu({
  anchor,
  dismiss,
  selected,
  layers,
  patch,
  duplicate,
  remove,
  order,
  group,
  align,
  editText,
  compose,
  crop,
  properties,
}) {
  const ref = useRef()
  useLayoutEffect(() => {
    const el = ref.current
    const { x, y, trigger } = anchor
    const { computePosition, flip, shift, offset } = window.BlogFloating
    const point = { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) }
    let active = true
    computePosition(point, el, {
      strategy: 'fixed',
      placement: 'bottom-start',
      middleware: [offset(3), flip({ padding: 8 }), shift({ padding: 8, crossAxis: true })],
    }).then(({ x, y }) => {
      if (!active) return
      Object.assign(el.style, { left: x + 'px', top: y + 'px', visibility: 'visible' })
      el.querySelector('button:enabled')?.focus({ preventScroll: true })
    })
    const close = () => dismiss(null)
    const outside = (e) => {
      if (!el.contains(e.target)) close()
    }
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('scroll', outside, true)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    return () => {
      active = false
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('scroll', outside, true)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
      if (el.contains(document.activeElement)) trigger?.focus({ preventScroll: true })
    }
  }, [anchor, dismiss])
  function navigate(e) {
    const keys = ['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft', 'Home', 'End', 'Tab', 'Escape']
    if (!keys.includes(e.key)) return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape' || e.key === 'Tab') return dismiss(null)
    const items = [...ref.current.querySelectorAll('button:enabled')]
    const delta = ['ArrowDown', 'ArrowRight'].includes(e.key) ? 1 : -1
    const i =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? items.length - 1
          : (items.indexOf(document.activeElement) + delta + items.length) % items.length
    items[i]?.focus()
  }
  const single = selected.length === 1 ? selected[0] : null
  const background = single?.id === 'background'
  const locked = selected.some((l) => l.locked)
  const hidden = selected.some((l) => l.hidden)
  const editable = !locked && !selected.some((l) => l.id === 'background')
  const title = single
    ? single.name || sources[single.source] || types[single.type]
    : '已选 ' + selected.length + ' 个图层'
  const toggle = (key, value) =>
    patch(Object.fromEntries(selected.map((l) => [l.id, { [key]: value }])))
  const action = (name, run, icon = name, shortcut) => (
    <button
      className={run === remove ? 'cv-remove' : undefined}
      aria-label={name}
      role="menuitem"
      tabIndex={-1}
      onClick={run}
    >
      <Glyph name={icon} />
      {name}
      {shortcut && <kbd>{shortcut}</kbd>}
    </button>
  )
  return (
    <div
      className="cv-context"
      ref={ref}
      role="menu"
      aria-label="图层快捷操作"
      onKeyDown={navigate}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        if (e.target.closest('button:enabled')) dismiss(null)
      }}
    >
      <strong>{title}</strong>
      {editable && single && (
        <div className="cv-row">
          {['置顶', '上移', '下移', '置底'].map((name, i) => (
            <Tool
              key={name}
              role="menuitem"
              tabIndex={-1}
              name={name}
              disabled={layers.indexOf(single) === (i < 2 ? layers.length - 1 : 1)}
              onClick={() => order(single.id, [150, 1, -1, -150][i])}
            />
          ))}
        </div>
      )}
      {editable &&
        single?.type === 'text' &&
        ['title', 'custom'].includes(single.source) &&
        action(single.source === 'title' ? '编辑标题断行' : '编辑文字', editText, '编辑')}
      {(editable || background) &&
        single?.type === 'image' &&
        !hidden &&
        action(compose ? '结束构图' : '进入构图', crop)}
      {editable &&
        single?.type === 'image' &&
        action('水平翻转', () => toggle('flipx', !single.flipx))}
      {editable &&
        single?.type === 'image' &&
        action('垂直翻转', () => toggle('flipy', !single.flipy))}
      {single && action('图层属性', properties, '属性')}
      {editable && !hidden && (
        <div className="cv-row">
          {['左', '中线', '右', '上', '居中', '下'].map((name, i) => (
            <Tool
              key={name}
              role="menuitem"
              tabIndex={-1}
              name={name}
              title={['左对齐', '水平居中', '右对齐', '顶部对齐', '垂直居中', '底部对齐'][i]}
              onClick={() => align(i < 3 ? 'x' : 'y', (i % 3) / 2, !!single)}
            />
          ))}
        </div>
      )}
      {editable &&
        !single &&
        !selected.every((l) => l.group && l.group === selected[0].group) &&
        action('组合', () => group(true))}
      {editable && selected.some((l) => l.group) && action('解组', () => group(false))}
      {editable &&
        action('复制图层', duplicate, '复制', /Mac/.test(navigator.platform) ? '⌘ D' : 'Ctrl D')}
      <hr />
      {action(hidden ? '显示' : '隐藏', () => toggle('hidden', !hidden))}
      {!background && action(locked ? '解锁' : '锁定', () => toggle('locked', !locked))}
      {editable && action('删除图层', remove, '删除', 'Del')}
    </div>
  )
}
