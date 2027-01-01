import { guidePresets } from './guides.js'
import { Tool, Glyph } from './tools.jsx'
import React, { useState, useLayoutEffect, useRef, useEffect, useMemo } from 'react'
import {
  resolve,
  device,
  validateDesign,
  resource,
  types,
  sources,
  clamp,
} from '../../../static/js/cover-model.js'
import { original, change, fieldsFor, element, uid, template, magazine, prune } from './design.js'
import { useCopy } from './history.js'
import Canvas from './canvas.jsx'
import LayerMenu from './layer-menu.jsx'
import Inspector, { NumberField } from './inspector.jsx'
import { contrast, proof, download, inspect } from './proof.js'
import { useConfirm } from './confirm.jsx'
import { LogOut, Trash2, LayoutTemplate, Save, Check } from 'lucide'
import { Icon } from '../icon.jsx'

const devices = { 桌面: [1440, 900], 平板: [980, 720], 手机: [390, 844] }
const labels = { base: '基础', tablet: '平板', mobile: '手机' }
const controls = {
  margin: '安全区',
  avoid: '避让估算',
  ruler: '标尺',
}
function Media({ type, source, set, upload, bridge, say }) {
  const video = type === 'video'
  const [draft, input] = useState(null)
  function accept(v) {
    if (resource(v, true)) {
      set(v)
      input(null)
    } else say('请输入 / 开头的本地路径或完整 HTTP(S) 地址')
  }
  return (
    <div>
      <small>{video ? '视频优先 · 静音循环' : '替换素材 · 保留构图'}</small>
      <input
        aria-label={video ? '视频地址' : '图片地址'}
        placeholder={source?.startsWith('blob:') ? '已暂存本地素材' : '媒体地址'}
        value={draft ?? (source?.startsWith('blob:') ? '' : source || '')}
        onChange={(e) => input(e.target.value)}
        onBlur={() => {
          if (draft !== null) accept(draft)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.target.blur()
        }}
      />
      <div className="cv-row">
        <label className="cv-file" title="本地素材">
          <Glyph name="本地" />
          <input
            type="file"
            aria-label={video ? '选择视频' : '选择图片'}
            accept={
              video
                ? 'video/mp4,video/webm,video/quicktime'
                : 'image/jpeg,image/png,image/webp,image/gif,image/avif'
            }
            onChange={async (e) => {
              const file = e.target.files[0]
              e.target.value = ''
              const u = await upload(file, type)
              if (u) accept(u)
            }}
          />
        </label>
        <Tool
          name="服务器媒体"
          caption
          onClick={() =>
            bridge.pick((asset) => {
              if (asset.type !== type) return false
              accept(asset.url)
              return true
            })
          }
        />
        <Tool name="移除" onClick={() => accept('')} />
      </div>
    </div>
  )
}
export default function Studio({ data, bridge, layout, close, fullscreen }) {
  const dialog = useRef(),
    sceneRef = useRef(),
    space = useRef(false),
    pt = useRef()
  const { ask, modal, overlay, dismiss, notifySaving } = useConfirm()
  const dock = useRef()
  const {
    cover,
    selection,
    choose,
    set,
    status,
    say,
    finish,
    end,
    undo: restore,
    save,
    upload,
    session,
  } = useCopy(data, bridge, close, ask)
  function undo(redo = false) {
    setCompose(false)
    restore(redo)
  }
  const [view, setView] = useState([1440, 900]),
    [zoom, setZoom] = useState(0),
    [pan, setPan] = useState([0, 0]),
    [mode, setMode] = useState('edit'),
    [replay, play] = useState(0),
    [peek, show] = useState(false)
  const [drawer, open] = useState(''),
    [compose, setCompose] = useState(false),
    [guides, guide] = useState({ safe: 36, lines: [], selected: [] }),
    [focusText, focus] = useState(0),
    [warnings, warn] = useState(''),
    [raw, showOriginal] = useState(false)
  const [box, setBox] = useState({ width: 1440, height: 900, left: 0, top: 0, rects: {} })
  const design = cover.design,
    key = device(view[0]),
    layers = useMemo(() => resolve(design, key), [design, key]),
    item = layers.find((l) => selection.includes(l.id))
  const fields = useMemo(() => fieldsFor(data, cover), [data, cover])
  const display = useMemo(
    () =>
      raw && item
        ? change(design, key, {
            [item.id]: {
              brightness: 1,
              contrast: 1,
              saturate: 1,
              gray: 0,
              hue: 0,
              blur: 0,
              opacity: 1,
            },
          })
        : design,
    [raw, design, item, key],
  )
  const [menu, setMenu] = useState(null)
  const selected = layers.filter((l) => selection.includes(l.id))
  const others = selected.filter((l) => l.id !== 'background' && !l.locked)
  function editText() {
    focus((n) => n + 1)
    open('right')
  }
  function context(e) {
    if (current !== 'edit') return
    const row = e.target.closest('[data-layer-row]')
    const stage = e.target.closest('.cv-stage')
    if (!row && !stage) return
    e.preventDefault()
    e.stopPropagation()
    const id = row?.dataset.layerRow || e.target.closest('[data-id]')?.dataset.id
    if (id && !selection.includes(id)) select([id])
    if (!id && !selected.length) select(['background'])
    const trigger = row?.querySelector('button') || stage
    const rect = trigger.getBoundingClientRect()
    const keyboard = !e.clientX && !e.clientY && e.button !== 2
    setMenu({
      trigger,
      x: keyboard ? rect.left + 12 : e.clientX,
      y: keyboard ? rect.top + 12 : e.clientY,
    })
  }
  const multiple = others.length > 1
  function select(ids, group = true) {
    const groups = group
      ? layers.filter((l) => ids.includes(l.id) && l.group).map((l) => l.group)
      : []
    choose([
      ...new Set([...ids, ...layers.filter((l) => groups.includes(l.group)).map((l) => l.id)]),
    ])
    setCompose(false)
  }
  function patch(patches, batch) {
    set((c) => ({ ...c, design: change(c.design, key, patches) }), batch)
  }
  function update(next, batch) {
    set((c) => ({ ...c, design: next }), batch)
  }
  function replace(d) {
    if (!validateDesign(d, true)) return say('设计版本或字段无效')
    update(d)
    select([d.layers.find((l) => l.type === 'text')?.id || 'background'])
  }
  function measure(rect, scene) {
    const rects = Object.fromEntries(
      [...scene.children].map((el) => {
        const cs = scene.ownerDocument.defaultView.getComputedStyle(el)
        return [
          el.dataset.layer,
          { width: parseFloat(cs.width) || 0, height: parseFloat(cs.height) || 0 },
        ]
      }),
    )
    const next = { width: rect.width, height: rect.height, left: rect.left, top: rect.top, rects }
    setBox((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
  }
  function deviceView(v) {
    setView(v)
    setZoom(0)
    setPan([0, 0])
    setCompose(false)
    end()
  }
  function add(type, source, text, src) {
    const l = element(type, source, text)
    l.name = sources[source] || types[type]
    if (src) l.src = src
    update({ ...design, layers: [...design.layers, l] })
    select([l.id])
    open('right')
  }
  function remove() {
    if (!others.length) return
    update(
      prune(
        design,
        design.layers.filter((l) => !others.some((s) => s.id === l.id)),
      ),
    )
    select([])
  }
  function duplicate() {
    if (!others.length) return
    const pairs = others.map((l) => [l.id, uid()])
    const copies = pairs.map(([id, newId]) => {
      const l = design.layers.find((l) => l.id === id)
      return {
        ...l,
        id: newId,
        name: (l.name || types[l.type]) + ' 副本',
        group: undefined,
        x: l.x + 0.015,
        y: l.y + 0.015,
      }
    })
    for (const l of copies) delete l.group
    const overrides = structuredClone(design.overrides)
    for (const part of Object.values(overrides))
      for (const [id, newId] of pairs) if (part[id]) part[newId] = { ...part[id] }
    update({ ...design, layers: [...design.layers, ...copies], overrides })
    select(copies.map((l) => l.id))
  }
  function order(id, n) {
    const rows = design.layers.slice(),
      index = rows.findIndex((l) => l.id === id)
    if (index <= 0) return
    rows.splice(clamp(index + n, 1, rows.length - 1), 0, rows.splice(index, 1)[0])
    update({ ...design, layers: rows })
  }
  function group(on) {
    const group = on ? uid() : undefined
    patch(Object.fromEntries(others.map((l) => [l.id, { group }])))
  }
  function align(axis, at, area) {
    const size = axis === 'x' ? 'width' : 'height',
      total = box[size]
    const rows = others
      .map((l) => {
        const r = sceneRef.current
          .querySelector('[data-layer="' + l.id + '"]')
          .getBoundingClientRect()
        return { l, start: r[axis] - box[axis === 'x' ? 'left' : 'top'], length: r[size] }
      })
      .sort((a, b) => a.start - b.start)
    if (!rows.length) return
    const lo = area ? 0 : rows[0].start,
      hi = area ? total : Math.max(...rows.map((r) => r.start + r.length))
    const gap = (hi - lo - rows.reduce((n, r) => n + r.length, 0)) / (rows.length - 1)
    let cursor = lo
    const values = {}
    for (const { l, start, length } of rows) {
      const dest = at === null ? cursor : lo + at * (hi - lo - length)
      values[l.id] = { [axis]: l[axis] + (dest - start) / total }
      cursor += length + gap
    }
    patch(values)
  }
  function split() {
    const el = sceneRef.current.querySelector('[data-layer="' + item.id + '"]')
    const lines = [...el.querySelectorAll('.cv-content > div')]
    if (!lines.length) return
    const rows = lines.map((line) => {
      const r = line.getBoundingClientRect()
      const l = {
        ...item,
        id: uid(),
        name: line.textContent.slice(0, 12) || '空行',
        source: 'custom',
        text: line.textContent,
        x: (r.left - box.left) / box.width,
        y: (r.top - box.top) / box.height,
        ax: 0,
        ay: 0,
        w: r.width / box.width,
        h: 0,
        padding: 0,
        quote: 0,
        paragraph: 0,
      }
      delete l.breaks
      delete l.runs
      delete l.group
      return l
    })
    update(
      prune(
        design,
        design.layers.flatMap((l) => (l.id === item.id ? rows : [l])),
      ),
    )
    select([rows[0].id])
  }
  function putMedia(l, type, url) {
    if (l.id === 'background' && key === 'base')
      set((c) => ({ ...c, [type === 'video' ? 'video' : 'image']: url }))
    else patch({ [l.id]: { [type === 'video' ? 'video' : 'src']: url } })
  }
  async function receive(file) {
    if (!file) return
    const kind = file.type.startsWith('video/') ? 'video' : 'img'
    const url = await upload(file, kind)
    if (!url) return
    if (kind === 'video' || item?.type === 'image')
      putMedia(kind === 'video' ? layers[0] : item, kind, url)
    else add('image', null, null, url)
  }
  useLayoutEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => el.close()
  }, [])
  useEffect(() => {
    const timer = setTimeout(() => {
      if (sceneRef.current) warn(inspect(sceneRef.current, layers))
    }, 550)
    return () => clearTimeout(timer)
  }, [box, layers, mode, fields])
  useEffect(() => {
    const keydown = (e) => {
      if (
        modal ||
        !dialog.current?.open ||
        document.querySelector('.server-media-dialog[open]') ||
        e.isComposing ||
        e.keyCode === 229
      )
        return
      const k = e.key.toLowerCase(),
        mod = e.ctrlKey || e.metaKey
      if (mod && k === 's') {
        e.preventDefault()
        e.stopImmediatePropagation()
        save()
        return
      }
      if (menu) {
        if ((mod && k === 'd') || k === 'delete' || k === 'backspace') {
          e.preventDefault()
          e.stopImmediatePropagation()
          if (others.length === selected.length) {
            if (k === 'd') duplicate()
            else remove()
          }
          setMenu(null)
        }
        return
      }
      if (e.target.closest('input,textarea,select,[contenteditable]')) return
      if (k === 'contextmenu' || (k === 'f10' && e.shiftKey)) return context(e)
      if (mod && k === 'z') undo(e.shiftKey)
      else if (mod && k === 'd') duplicate()
      else if (k === 'delete' || k === 'backspace') remove()
      else if (k === ' ' && !e.target.closest('button')) space.current = true
      else if (k === 'v' && !mod) show(true)
      else if (k.startsWith('arrow')) {
        const step = e.shiftKey ? 10 : 1
        patch(
          Object.fromEntries(
            others.map((l) => [
              l.id,
              {
                x: l.x + (((k === 'arrowright') - (k === 'arrowleft')) * step) / box.width,
                y: l.y + (((k === 'arrowdown') - (k === 'arrowup')) * step) / box.height,
              },
            ]),
          ),
          'arrow',
        )
      } else return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    const up = (e) => {
      if (e.key === ' ') space.current = false
      if (e.key.toLowerCase() === 'v') show(false)
      if (e.key.startsWith('Arrow')) end()
    }
    const blur = () => {
      space.current = false
      show(false)
    }
    window.addEventListener('keydown', keydown, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', keydown, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', blur)
    }
  })
  const [area, target] = useState(false)
  const templateKey = 'cv-template-' + window.writingOwner
  const [templates, presets] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(templateKey) || '{}')
    } catch {
      return {}
    }
  })
  async function saveTemplate(e) {
    const source = e.currentTarget
    let value = ''
    while (session.alive) {
      const name = await ask(
        {
          kind: 'template',
          title: '保存为模板',
          detail: ['仅保留图层样式与排版，不包含文案和媒体。'],
          input: true,
          value,
          accept: '保存模板',
        },
        source,
      )
      if (!name || !session.alive) return
      if (Object.hasOwn(templates, name)) {
        const result = await ask(
          {
            kind: 'overwrite',
            title: '覆盖同名模板？',
            detail: ['将替换「' + name + '」的样式与排版。'],
            danger: true,
            back: true,
            accept: '覆盖模板',
            cancel: '返回修改',
          },
          source,
        )
        if (result === 'back') {
          value = name
          continue
        }
        if (!result || !session.alive) return
      }
      const values = { ...templates, [name]: template(design) }
      try {
        localStorage.setItem(templateKey, JSON.stringify(values))
        presets(values)
        ask({ kind: 'template', message: '模板已保存到本机' }, source)
      } catch {
        say('模板保存失败')
      }
      return
    }
  }
  async function clearLayers(e) {
    const source = e.currentTarget
    if (
      !(await ask(
        {
          kind: 'clear',
          title: '清除封面设计？',
          danger: true,
          detail: ['将重置所有图层和排版，保留原图和正文。', '应用前可以撤销。'],
          accept: '清除设计',
        },
        source,
      ))
    )
      return
    replace(original(data))
    ask({ kind: 'clear', message: '已恢复初始布局，可撤销' }, source)
  }
  function saveLocal(e) {
    if (session.ready && session.alive) notifySaving(e.currentTarget, save())
  }
  async function applyFromDock(e) {
    if (
      await ask(
        {
          kind: 'apply',
          title: '应用封面？',
          detail: [
            fullscreen ? '将当前设计应用到文章。' : '将应用当前设计，并切换到全屏卡片。',
            '文章仍需单独保存或发布。',
          ],
          accept: '确认应用',
          cancel: '再检查一下',
        },
        e.currentTarget,
      )
    )
      finish(true)
  }
  async function leave(e) {
    const source = e?.currentTarget || dock.current.firstElementChild
    if (
      (session.restored || session.past.length || source.closest('.cv-dock')) &&
      !(await ask(
        {
          kind: 'leave',
          title: '退出封面编辑？',
          detail: ['退出将丢弃未应用的修改和本机封面副本。', '文章内容不受影响。'],
          danger: true,
          accept: '放弃修改',
          cancel: '继续编辑',
        },
        source,
      ))
    )
      return
    finish()
  }
  function copyTo(dest) {
    const overrides = { ...design.overrides }
    if (dest === 'base') {
      const base = design.layers.map((l, i) => ({ ...l, ...layers[i] }))
      update({ ...design, layers: base })
    } else {
      overrides[dest] = Object.fromEntries(
        layers.map((l) => [
          l.id,
          Object.fromEntries(
            Object.entries(l).filter(
              ([k]) =>
                !['id', 'name', 'group', 'locked', 'type', 'source', 'text', 'runs'].includes(k),
            ),
          ),
        ]),
      )
      update({ ...design, overrides })
    }
  }
  function cancel() {
    if (mode !== 'edit') {
      setMode('edit')
      return
    }
    if (compose) {
      setCompose(false)
      return
    }
    leave()
  }
  const current = peek ? 'still' : mode

  const media = (l) => (
    <>
      <Media
        type="img"
        source={l.src ?? (l.id === 'background' ? fields.image : '')}
        set={(url) => putMedia(l, 'img', url)}
        {...{ upload, bridge, say }}
      />
      {l.id === 'background' && (
        <Media
          type="video"
          source={l.video ?? fields.video}
          set={(url) => putMedia(l, 'video', url)}
          {...{ upload, bridge, say }}
        />
      )}
    </>
  )
  return (
    <dialog
      ref={dialog}
      aria-label="全屏封面编辑器"
      className="cv-studio"
      onContextMenu={context}
      data-drawer={drawer}
      data-scheme={bridge.dark() ? 'dark' : 'light'}
      onCancel={(e) => {
        e.preventDefault()
        if (modal) dismiss(null)
        else cancel()
      }}
      onBlur={end}
      onDrop={(e) => {
        e.preventDefault()
        if (!modal) receive(e.dataTransfer.files[0])
      }}
      onDragOver={(e) => e.preventDefault()}
      onPaste={(e) => {
        if (!modal && e.clipboardData.files.length) {
          e.preventDefault()
          receive(e.clipboardData.files[0])
        }
      }}
    >
      <header inert={!!modal}>
        <Tool name="返回" onClick={cancel} />
        <strong title={data.title}>{data.title || '未命名文章'}</strong>
        <small role="status">{status}</small>
        <Tool name="撤销" disabled={!session.past.length} onClick={() => undo()} />
        <Tool name="重做" disabled={!session.future.length} onClick={() => undo(true)} />
        <div className="cv-row cv-devices">
          {Object.entries(devices).map(([name, v]) => (
            <Tool
              key={name}
              name={name}
              aria-pressed={String(view) === String(v)}
              onClick={() => deviceView(v)}
            />
          ))}
        </div>
        {['视口宽', '视口高'].map((n, i) => (
          <NumberField
            key={n}
            name={n}
            value={view[i]}
            min={200}
            max={5120}
            onChange={(v) => deviceView(view.map((a, j) => (i === j ? Math.round(v) : a)))}
          />
        ))}
        <Tool name="转向" title="交换宽高" onClick={() => deviceView([...view].reverse())} />
        <Tool
          name={mode === 'edit' ? '预览' : '编辑'}
          aria-pressed={mode !== 'edit'}
          onClick={() => {
            setMode(mode === 'edit' ? 'still' : 'edit')
            open('')
          }}
        />
        <button onClick={leave}>取消</button>
        <button className="cv-primary" onClick={() => finish(true)}>
          {fullscreen ? '应用' : '应用并切换全屏'}
        </button>
      </header>
      <aside inert={!!modal} className="cv-left">
        <div className="cv-row">
          <b>图层</b>
          <Tool
            name="更多操作"
            aria-haspopup="menu"
            aria-expanded={!!menu}
            disabled={!selected.length || current !== 'edit'}
            onClick={(e) => {
              const trigger = e.currentTarget
              const r = trigger.getBoundingClientRect()
              setMenu({ trigger, x: r.left, y: r.bottom })
            }}
          />
          <Tool name="复制" disabled={!others.length} onClick={duplicate} />
          <Tool name="删除" disabled={!others.length} onClick={remove} />
        </div>
        <div className="cv-stack">
          {[...layers].reverse().map((l) => (
            <div
              key={l.id}
              className="cv-row"
              data-layer-row={l.id}
              data-selected={selection.includes(l.id)}
              draggable={l.id !== 'background'}
              onDragStart={(e) => e.dataTransfer.setData('text/levia', l.id)}
              onDrop={(e) => {
                const id = e.dataTransfer.getData('text/levia')
                if (id) order(id, layers.indexOf(l) - layers.findIndex((r) => r.id === id))
              }}
            >
              <button
                onClick={(e) => {
                  select(
                    e.shiftKey
                      ? selection.includes(l.id)
                        ? selection.filter((v) => v !== l.id)
                        : [...selection, l.id]
                      : [l.id],
                    !e.altKey,
                  )
                  open('right')
                }}
              >
                <Glyph name={l.group ? '组合' : sources[l.source] || types[l.type]} />
                <span>{l.name || sources[l.source] || types[l.type]}</span>
              </button>
              <Tool
                icon={l.hidden ? '隐藏' : '显示'}
                name={l.hidden ? '显示' : '隐藏'}
                onClick={() => patch({ [l.id]: { hidden: !l.hidden } })}
              />
              <Tool
                icon={l.locked ? '锁定' : '解锁'}
                name={l.locked ? '解锁' : '锁定'}
                onClick={() => patch({ [l.id]: { locked: !l.locked } })}
              />
            </div>
          ))}
        </div>
        {item && item.id !== 'background' && (
          <div className="cv-row">
            {['置底', '下移', '上移', '置顶'].map((name, i) => (
              <Tool name={name} key={name} onClick={() => order(item.id, [-150, -1, 1, 150][i])} />
            ))}
          </div>
        )}
        {multiple && (
          <div className="cv-row">
            <Tool name="组合" onClick={() => group(true)} />
            <Tool name="解组" onClick={() => group(false)} />
          </div>
        )}
        <h3>添加元素</h3>
        <div className="cv-elements">
          {Object.entries(types).map(([t, label]) => (
            <Tool key={t} name={label} onClick={() => add(t)} />
          ))}
        </div>
        <select
          aria-label="添加文章字段"
          value=""
          onChange={(e) => {
            const v = e.target.value
            add('text', Object.hasOwn(sources, v) ? v : 'custom', v)
          }}
        >
          <option value="" disabled>
            文章字段与刊物文字…
          </option>
          {[
            ...Object.entries(sources).slice(0, -1),
            ...['副标题', '引文', '期号', '继续阅读'].map((n) => [n, n]),
          ].map(([v, n]) => (
            <option key={v} value={v}>
              {n}
            </option>
          ))}
        </select>
        <Tool
          name="背景与素材"
          caption
          onClick={() => {
            select(['background'])
            setCompose(true)
            open('right')
          }}
        />
        <details open>
          <summary>排版预设</summary>
          <div className="cv-row wrap">
            <button onClick={() => replace(magazine(data))}>草地 · 左下标题</button>
            <button onClick={() => replace(original(data))}>恢复初始布局</button>
            <button onClick={saveTemplate}>保存为模板</button>
            {Object.entries(templates).map(([n, d]) => (
              <button key={n} onClick={() => replace(d)}>
                {n}
              </button>
            ))}
          </div>
        </details>
        <details>
          <summary>参考线与避让</summary>
          <div className="cv-presets" role="group" aria-label="构图参考线">
            {guidePresets.map(({ name, x, y }) => {
              const active = guides.selected.includes(name)
              return (
                <button
                  type="button"
                  key={name}
                  aria-pressed={active}
                  onClick={() =>
                    guide({
                      ...guides,
                      selected: active
                        ? guides.selected.filter((v) => v !== name)
                        : [...guides.selected, name],
                    })
                  }
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 38 26"
                    width="38"
                    height="26"
                    fill="none"
                    stroke="currentColor"
                  >
                    <rect x="1" y="1" width="36" height="24" rx="1" />
                    {x.map((v) => (
                      <path key={'x' + v} d={`M${1 + 36 * v} 1v24`} />
                    ))}
                    {y.map((v) => (
                      <path key={'y' + v} d={`M1 ${1 + 24 * v}h36`} />
                    ))}
                  </svg>
                  <span>{name}</span>
                </button>
              )
            })}
          </div>
          <div className="cv-row wrap">
            <Tool
              name="清除参考线"
              disabled={!guides.lines.length && !guides.selected.length}
              onClick={() => guide({ ...guides, lines: [], selected: [] })}
            />
            {Object.entries(controls).map(([k, n]) => (
              <Tool
                name={n}
                key={k}
                aria-pressed={!!guides[k]}
                onClick={() => guide({ ...guides, [k]: !guides[k] })}
              />
            ))}
          </div>
          <NumberField
            name="安全边距"
            value={guides.safe}
            min={0}
            max={500}
            onChange={(safe) => guide({ ...guides, safe })}
          />
        </details>
        <details>
          <summary>复制构图到其他设备</summary>
          {Object.entries(labels)
            .filter(([k]) => k !== key)
            .map(([k, n]) => (
              <button key={k} onClick={() => copyTo(k)}>
                {n}
              </button>
            ))}
        </details>
        <details>
          <summary>设计文件与校样</summary>
          <div className="cv-row wrap">
            <label className="cv-file">
              <Glyph name="导入" />
              导入 JSON
              <input
                type="file"
                accept=".json"
                onChange={async (e) => {
                  const file = e.target.files[0]
                  e.target.value = ''
                  if (!file) return
                  try {
                    if (file.size > 1048576) throw Error()
                    const d = JSON.parse(await file.text())
                    if (!validateDesign(d)) throw Error()
                    replace(d)
                  } catch {
                    say('设计无效或文件超过 1 MiB')
                  }
                }}
              />
            </label>
            <button
              onClick={() =>
                validateDesign(design)
                  ? download(
                      new Blob([JSON.stringify(design, null, 2)], { type: 'application/json' }),
                      'cover-v1.json',
                    )
                  : say('请先保存文章，替换临时地址')
              }
            >
              <Glyph name="导出" />
              导出 JSON
            </button>
            {['png', 'jpeg'].map((fmt) => (
              <button key={fmt} onClick={() => proof(sceneRef.current, fmt, say)}>
                {fmt.toUpperCase()} 静帧
              </button>
            ))}
          </div>
        </details>
      </aside>
      {overlay}
      <div className="cv-work">
        <div inert={!!modal} className="cv-tools">
          <Tool
            name="图层"
            className="cv-drawer"
            onClick={() => open(drawer === 'left' ? '' : 'left')}
          />
          <Tool
            name="属性"
            className="cv-drawer"
            onClick={() => open(drawer === 'right' ? '' : 'right')}
          />
          <b>{labels[key]}</b>
          <Tool name="适合窗口" onClick={() => deviceView(view)} />
          <Tool
            name="实际尺寸"
            onClick={() => {
              setZoom(1)
              setPan([0, 0])
            }}
          />
          <select
            aria-label="缩放"
            value={zoom}
            onChange={(e) => {
              setZoom(+e.target.value)
              setPan([0, 0])
            }}
          >
            {[...new Set([0, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, zoom])]
              .sort((a, b) => a - b)
              .map((z) => (
                <option key={z} value={z}>
                  {z ? Math.round(z * 100) + '%' : '自动'}
                </option>
              ))}
          </select>
          <select aria-label="预览状态" value={mode} onChange={(e) => setMode(e.target.value)}>
            {Object.entries({
              edit: '编辑',
              still: '静止',
              enter: '入场',
              hover: '悬停',
              focus: '键盘焦点',
              compare: '并排检查',
            }).map(([v, n]) => (
              <option key={v} value={v}>
                {n}
              </option>
            ))}
          </select>
          <Tool name="检查文字对比度" icon="对比" onClick={() => contrast(sceneRef.current, say)} />
          <Tool
            name="吸附"
            title="吸附 · 3 屏幕像素，按住 Alt 暂停"
            aria-pressed={!!guides.magnet}
            onClick={() => guide({ ...guides, magnet: !guides.magnet })}
          />
          <Tool
            name="重播"
            onClick={() => {
              if (!['enter', 'hover', 'focus'].includes(mode)) setMode('enter')
              play(replay + 1)
            }}
          />
        </div>
        <div inert={!!modal} className="cv-views" onPointerDown={() => open('')}>
          <Canvas
            {...{
              view,
              fields,
              layout,
              sceneRef,
              box,
              measure,
              selection,
              select,
              layers,
              patch,
              zoom,
              setZoom,
              pan,
              setPan,
              space,
              replay,
              end,
              guides,
              guide,
              compose,
              setCompose,
              item,
              pt,
            }}
            design={display}
            mode={current}
            editText={editText}
          />
          {current === 'compare' && (
            <Comparison
              view={key === 'mobile' ? devices.桌面 : devices.手机}
              {...{ design, fields, layout }}
            />
          )}
        </div>
        <div className="cv-dock" ref={dock} role="group" aria-label="封面操作">
          {[
            ['leave', '退出编辑', LogOut, leave],
            ['clear', '清除设计', Trash2, clearLayers],
            ['template', '存为模板', LayoutTemplate, saveTemplate],
            ['save', '保存草稿', Save, saveLocal],
            ['apply', '应用封面', Check, applyFromDock],
          ].map(([id, label, glyph, run]) => (
            <button key={id} data-cv-origin={id} onClick={run} disabled={modal?.kind === 'restore'}>
              <Icon glyph={glyph} />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <footer>
          <span ref={pt} />
          <span>
            {layout.estimate
              ? '缺少首页样式，尺寸为估算'
              : warnings || '按住 V 查看成品 · 空格平移 · 磁铁开启吸附'}
            {!data.description || layers.some((l) => l.source === 'time' && !l.hidden)
              ? ' · 摘要或时长为估算'
              : ''}
          </span>
        </footer>
      </div>
      <aside inert={!!modal} className="cv-right">
        {others.length > 0 && (
          <details>
            <summary>对齐与分布</summary>
            <label>
              <input
                type="checkbox"
                checked={area || !multiple}
                disabled={!multiple}
                onChange={() => target(!area)}
              />
              对齐画布
            </label>
            <div className="cv-row wrap">
              {['左', '中线', '右', '上', '居中', '下', '横向均分', '纵向均分'].map((n, i) => (
                <Tool
                  name={n}
                  key={n}
                  disabled={i >= 6 && others.length < 3}
                  onClick={() =>
                    align(
                      i < 3 || i === 6 ? 'x' : 'y',
                      i >= 6 ? null : (i % 3) / 2,
                      area || !multiple,
                    )
                  }
                />
              ))}
            </div>
          </details>
        )}
        {item ? (
          <Inspector
            key={item.id + key}
            {...{
              item,
              box,
              fields,
              sceneRef,
              compose,
              setCompose,
              say,
              split,
              showOriginal,
              focusText,
            }}
            overrides={design.overrides[key]?.[item.id]}
            viewKey={key}
            addMedia={media(item)}
            change={(v, b) => patch({ [item.id]: v }, b)}
            inherit={(k) => patch({ [item.id]: { [k]: undefined } })}
          />
        ) : (
          <p>在画板或图层列表选择元素。按住 Shift 多选。</p>
        )}
      </aside>
      {menu && selected.length > 0 && (
        <LayerMenu
          anchor={menu}
          dismiss={setMenu}
          {...{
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
          }}
          crop={() => {
            setCompose(!compose)
            open('right')
          }}
          properties={() => {
            open('right')
            dialog.current.querySelector('.cv-right').scrollTop = 0
          }}
        />
      )}
    </dialog>
  )
}
function Comparison({ view, ...props }) {
  const [box, set] = useState({ left: 0, top: 0, width: view[0], height: view[1], rects: {} })
  return (
    <Canvas
      {...props}
      view={view}
      box={box}
      measure={(r) => set(r.toJSON())}
      layers={[]}
      selection={[]}
      mode="still"
      zoom={0}
      pan={[0, 0]}
      space={{ current: false }}
    />
  )
}
