import { Tool, Glyph } from './tools.jsx'
import React, { useState, useEffect, useRef } from 'react'
import {
  crop,
  ranges,
  choices,
  clamp,
  color,
  resource,
  fontOK,
  families,
  sources,
  textFor,
  cleanTitle,
} from '../../../static/js/cover-model.js'
import { fontName } from '../../../static/js/cover-render.js'

export function NumberField({
  name,
  value,
  min = -10000,
  max = 10000,
  step = 1,
  onChange,
  reset,
  unit,
}) {
  const [draft, edit] = useState(null)
  return (
    <label className="cv-num">
      <span>
        {name}
        {unit && ' ' + unit}
      </span>
      <input
        type="number"
        aria-label={name}
        value={draft ?? +Number(value).toFixed(4)}
        min={min}
        max={max}
        step={step}
        onBlur={() => edit(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.target.blur()
        }}
        onChange={(e) => {
          edit(e.target.value)
          if (e.target.value !== '') onChange(clamp(e.target.valueAsNumber, min, max))
        }}
      />
      {reset && <Tool icon="重置" name={'重置' + name} onClick={reset} />}
    </label>
  )
}
function saved(key) {
  try {
    return JSON.parse(localStorage.getItem('cv-' + window.writingOwner + key) || '[]')
  } catch {
    return []
  }
}
function remember(key, array) {
  try {
    localStorage.setItem('cv-' + window.writingOwner + key, JSON.stringify(array))
  } catch {}
}
function Color({ name, value = '#ffffff', change }) {
  const [draft, edit] = useState(null)
  const hex = value.length <= 5 ? '#' + [...value.slice(1)].map((c) => c + c).join('') : value
  const alpha = hex.slice(7) || 'ff'
  function update(v) {
    remember('colors', [v, ...saved('colors').filter((c) => c !== v)].slice(0, 8))
    change(v)
  }
  return (
    <div className="cv-color">
      <span>{name}</span>
      <input
        type="color"
        aria-label={name}
        value={hex.slice(0, 7)}
        onChange={(e) => update(e.target.value + alpha)}
      />
      <input
        aria-label={name + ' HEX 或 RGB'}
        value={draft ?? value}
        list="cv-colors"
        onChange={(e) => {
          const s = e.target.value
          edit(s)
          if (color(s)) update(s)
          else if (/^rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\)$/i.test(s))
            update(
              '#' +
                s
                  .match(/\d+/g)
                  .map((n) => clamp(+n, 0, 255).toString(16).padStart(2, '0'))
                  .join('') +
                alpha,
            )
        }}
        onBlur={() => edit(null)}
      />
      <input
        type="number"
        min="0"
        max="100"
        aria-label={name + ' Alpha'}
        value={Math.round((parseInt(alpha, 16) * 100) / 255)}
        onChange={(e) =>
          update(
            hex.slice(0, 7) +
              Math.round((clamp(+e.target.value, 0, 100) * 255) / 100)
                .toString(16)
                .padStart(2, '0'),
          )
        }
      />
      {window.EyeDropper && (
        <Tool
          name="取色"
          onClick={() =>
            new EyeDropper()
              .open()
              .then((r) => update(r.sRGBHex + alpha))
              .catch(() => {})
          }
        />
      )}
    </div>
  )
}
function Fonts({ font = 'display', choose, sample }) {
  const [fonts, list] = useState([]),
    [query, search] = useState(''),
    [favorites, fav] = useState(() => saved('favorites'))
  const [file, url] = useState(font.startsWith('/') || font.startsWith('http') ? font : '')
  const [status, setStatus] = useState('')
  const [uploading, upload] = useState('')
  async function publish(e) {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    try {
      const result = await window.FontPreviewWidget.uploadForLayer(file, (n) =>
        upload('上传中 ' + Math.round(n * 100) + '%'),
      )
      if (result) {
        pick(result.path)
        upload(result.warning ? '字体已公开，目录同步失败' : '已公开，站点构建完成后可预览')
      }
    } catch (error) {
      upload(error.message)
    }
  }
  useEffect(() => {
    fetch('/fonts.json')
      .then((r) => r.json())
      .then((a) => list(a.filter(fontOK)))
      .catch(() => setStatus('字体目录未加载'))
  }, [])
  useEffect(() => {
    let live = true
    const family = fontName(font, document)
    document.fonts
      .load('16px ' + family, sample)
      .then((f) => {
        if (live) setStatus(f.length ? '字体已加载，部分字形可能回退' : '使用系统字体或回退字形')
      })
      .catch(() => {
        if (live) setStatus('字体加载失败，使用回退字形')
      })
    return () => {
      live = false
    }
  }, [font, sample])
  const names = {
    display: 'Playfair Display',
    grotesk: 'Space Grotesk',
    mono: 'JetBrains Mono',
    sans: '黑体',
    serif: '衬线',
    song: '宋体',
    kai: '楷体',
    black: '粗黑',
  }
  const rows = [
    ...new Set([font, ...favorites, ...saved('recent'), ...Object.keys(families), ...fonts]),
  ].filter(fontOK)
  function pick(v) {
    remember('recent', [v, ...saved('recent').filter((f) => f !== v)].slice(0, 5))
    choose(v)
    url(names[v] ? '' : v)
  }
  return (
    <div className="cv-font">
      <div className="cv-row">
        <input placeholder="搜索字体" value={query} onChange={(e) => search(e.target.value)} />
        <Tool
          name={favorites.includes(font) ? '取消收藏' : '收藏'}
          aria-pressed={favorites.includes(font)}
          onClick={() => {
            const a = favorites.includes(font)
              ? favorites.filter((f) => f !== font)
              : [font, ...favorites]
            fav(a)
            remember('favorites', a)
          }}
        />
      </div>
      <select aria-label="字体" value={font} onChange={(e) => pick(e.target.value)}>
        {rows
          .filter((f) => f === font || (names[f] || f).toLowerCase().includes(query.toLowerCase()))
          .map((f) => (
            <option key={f} value={f}>
              {favorites.includes(f) ? '收藏 · ' : saved('recent').includes(f) ? '最近 · ' : ''}
              {names[f] || f.split('/').pop()}
            </option>
          ))}
      </select>
      <div style={{ fontFamily: fontName(font, document), fontSize: 21 }}>
        {sample.slice(0, 15) || '封面文字'}
      </div>
      <small>{status}</small>
      <label className="cv-file">
        <Glyph name="本地" />
        上传字体到公开库
        <input type="file" accept=".ttf,.otf,.woff,.woff2" onChange={publish} />
      </label>
      {uploading && <small>{uploading}</small>}
      <input
        placeholder="自定义字体文件地址"
        value={file}
        onChange={(e) => {
          url(e.target.value)
          if (fontOK(e.target.value)) pick(e.target.value)
        }}
      />
    </div>
  )
}
function styledRuns(l, value, start, end, add) {
  const runs = l.runs?.map((r) => r.text).join('') === value ? l.runs : [{ text: value }]
  const result = []
  let i = 0
  for (const r of runs) {
    const j = i + r.text.length
    for (const [a, b, style] of [
      [i, Math.min(j, start), {}],
      [Math.max(i, start), Math.min(j, end), add],
      [Math.max(i, end), j, {}],
    ]) {
      if (b > a) result.push({ ...r, ...style, text: value.slice(a, b) })
    }
    i = j
  }
  return result
}
export default function Inspector({
  item: l,
  box,
  fields,
  change,
  inherit,
  overrides = {},
  addMedia,
  sceneRef,
  compose,
  setCompose,
  say,
  split,
  original,
  showOriginal,
  viewKey,
  focusText,
}) {
  const [percent, units] = useState(false),
    [range, select] = useState([0, 0]),
    [draft, edit] = useState(null)
  const text = useRef()
  useEffect(() => {
    if (focusText) text.current?.focus()
  }, [focusText])
  const set = (k, v) => change({ [k]: v }, l.id + k)
  const num = (k, label, def = 0, step = 1) => (
    <NumberField
      key={k}
      name={label}
      min={ranges[k][0]}
      max={ranges[k][1]}
      step={step}
      value={l[k] ?? def}
      onChange={(v) => set(k, v)}
      reset={() => set(k, def)}
    />
  )
  const pick = (k, label, def) => (
    <label key={k} className="cv-pick">
      {label}
      <select aria-label={label} value={l[k] ?? def} onChange={(e) => change({ [k]: e.target.value })}>
        {Object.entries(choices[k]).map(([v, name]) => (
          <option key={v} value={v}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
  const toggle = (k, name) => (
    <Tool
      name={name}
      icon={k === 'ratio' && !l.ratio ? '解比例' : name}
      key={k}
      aria-pressed={!!l[k]}
      onClick={() => change({ [k]: !l[k] })}
    />
  )
  const paint = (k, name, def) => <Color name={name} value={l[k] ?? def} change={(v) => set(k, v)} />
  const bg = l.id === 'background',
    isText = l.type === 'text'
  const value = textFor(l, fields)
  const [a, b] = range
  const selected = a < b && b <= value.length
  function apply(k, v) {
    if (selected) set('runs', styledRuns(l, value, a, b, { [k]: v }))
    else set(k, v)
  }
  const geo = (k, name) => {
    const wide = k === 'x' || k === 'w',
      factor = percent ? 100 : wide ? box.width : box.height
    const length = ['w', 'h'].includes(k)
    return (
      <NumberField
        key={k}
        name={name}
        value={(l[k] || 0) * factor}
        min={length ? 0 : -4 * factor}
        max={5 * factor}
        onChange={(v) => {
          const p = { [k]: v / factor }
          if (l.ratio && length && l[k]) {
            const scale = p[k] / l[k],
              other = k === 'w' ? 'h' : 'w'
            p[other] = (l[other] || 0) * scale
            if (isText)
              for (const n of ['size', 'min', 'max', 'tracking', 'word', 'paragraph'])
                if (l[n]) p[n] = clamp(l[n] * scale, ...ranges[n])
          }
          change(p, k)
        }}
        reset={() => set(k, length ? 0.5 : 0)}
      />
    )
  }
  return (
    <>
      <div className="cv-row">
        <input
          aria-label="图层名称"
          value={l.name || ''}
          placeholder="图层名称"
          onChange={(e) => set('name', e.target.value)}
        />
        {
          <Tool
            name={l.locked ? '解锁' : '锁定'}
            icon={l.locked ? '锁定' : '解锁'}
            onClick={() => change({ locked: !l.locked })}
          />
        }
      </div>
      {viewKey !== 'base' && Object.keys(overrides).length > 0 && (
        <details>
          <summary>恢复继承 · {Object.keys(overrides).length}</summary>
          <div className="cv-row wrap">
            {Object.keys(overrides).map((k) => (
              <button key={k} onClick={() => inherit(k)}>
                {k}
              </button>
            ))}
          </div>
        </details>
      )}
      {!bg && (
        <>
          <div className="cv-row">
            <b>位置与尺寸</b>
            <button onClick={() => units(!percent)}>{percent ? '%' : 'px'}</button>
            {toggle('ratio', '锁比例')}
          </div>
          <div className="cv-pair">
            {geo('x', 'X')}
            {geo('y', 'Y')}
            {geo('w', '宽')}
            {geo('h', '高')}
            {num('angle', '旋转')}
            {num('opacity', '不透明度', 1, 0.01)}
          </div>
          <label className="cv-pick">
            锚点
            <select
              value={[l.ax || 0, l.ay || 0].join(',')}
              onChange={(e) => {
                const [ax, ay] = e.target.value.split(',').map(Number),
                  r = box.rects[l.id]
                const x = (ax - (l.ax || 0)) * (r?.width || 0),
                  y = (ay - (l.ay || 0)) * (r?.height || 0),
                  rad = ((l.angle || 0) * Math.PI) / 180
                change({
                  ax,
                  ay,
                  x: l.x + (Math.cos(rad) * x - Math.sin(rad) * y) / box.width,
                  y: l.y + (Math.sin(rad) * x + Math.cos(rad) * y) / box.height,
                })
              }}
            >
              {['左上', '上中', '右上', '左中', '中心', '右中', '左下', '下中', '右下'].map((v, i) => (
                <option key={v} value={[(i % 3) / 2, Math.floor(i / 3) / 2].join(',')}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {isText && (
        <>
          <h3>文字</h3>
          <label className="cv-pick">
            内容
            <select
              value={l.source}
              onChange={(e) => {
                change({
                  source: e.target.value,
                  text: e.target.value === 'custom' ? value : '',
                  runs: undefined,
                  breaks: undefined,
                })
                edit(null)
                select([0, 0])
              }}
            >
              {Object.entries(sources).map(([v, name]) => (
                <option key={v} value={v}>
                  {v === 'custom' ? '仅此封面自定义' : '绑定' + name}
                </option>
              ))}
            </select>
          </label>
          <textarea
            ref={text}
            aria-label="封面文案"
            rows="4"
            readOnly={!['title', 'custom'].includes(l.source)}
            value={draft ?? value}
            onSelect={(e) => select([e.target.selectionStart, e.target.selectionEnd])}
            onChange={(e) => {
              const v = e.target.value
              if (l.source === 'title' && v.replaceAll('\n', '') !== fields.title.replaceAll('\n', '')) {
                edit(v)
                return
              }
              edit(null)
              change(
                { [l.source === 'title' ? 'breaks' : 'text']: v, runs: undefined, legacy: false },
                'text',
              )
            }}
            onBlur={() => {
              if (draft !== null) {
                say('绑定标题只能改断行，改字请切换自定义')
                edit(null)
              }
            }}
          />
          {l.source === 'title' && (
            <small>
              {l.breaks && value !== l.breaks ? '原题已变化，断行已失效' : '绑定标题仅可改断行'}
            </small>
          )}
          {selected ? (
            <div className="cv-row">
              <b>
                选区 {a + 1}–{b}
              </b>
              <button onClick={() => select([0, 0])}>整层</button>
            </div>
          ) : (
            value.includes('\n') && <button onClick={split}>按行拆分为独立文字</button>
          )}
          <Fonts font={l.font} sample={value} choose={(v) => apply('font', v)} />
          <div className="cv-pair">
            <NumberField
              name={selected ? '选区字号' : l.fluid ? '字号 %' : '字号'}
              min={1}
              max={800}
              value={l.size ?? 32}
              onChange={(v) => apply('size', v)}
              reset={() => apply('size', 32)}
            />
            <NumberField
              name="字重"
              min={1}
              max={1000}
              step={100}
              value={l.weight ?? 400}
              onChange={(v) => apply('weight', v)}
              reset={() => apply('weight', 400)}
            />
            {selected && (
              <NumberField
                name="基线"
                value={0}
                min={-500}
                max={500}
                onChange={(v) => apply('baseline', v)}
              />
            )}
          </div>
          <Color name="字色" value={l.color} change={(v) => apply('color', v)} />
          <div className="cv-row wrap">
            <Tool
              name="随卡宽"
              aria-pressed={!!l.fluid}
              onClick={() =>
                change({
                  fluid: !l.fluid,
                  size: l.fluid
                    ? clamp((l.size * box.width) / 100, l.min ?? 16, l.max ?? 120)
                    : clamp((l.size * 100) / box.width, 1, 800),
                })
              }
            />
            {toggle('italic', '斜体')}
            {toggle('underline', '下划线')}
            {toggle('vertical', '竖排')}
            {toggle('legacy', '限五行')}
            <Tool name="自动宽高" onClick={() => change({ w: 0, h: 0 })} />
            <Tool name="自动高" onClick={() => change({ h: 0 })} />
          </div>
          <div className="cv-pair">
            {l.fluid && (
              <>
                {num('min', '最小', 16)}
                {num('max', '最大', 120)}
              </>
            )}
            {num('leading', '行高', 1.2, 0.05)}
            {num('tracking', '字距')}
            {num('word', '词距')}
            {num('paragraph', '段距')}
            {num('indent', '首缩')}
            {num('padding', '内边距')}
          </div>
          <div className="cv-row">
            {['align', 'valign'].map((k) =>
              Object.entries(choices[k]).map(([v, n]) => (
                <Tool
                  key={k + v}
                  name={(k === 'align' ? '水平' : '垂直') + n}
                  icon={k === 'valign' && v === 'center' ? 'middle' : v}
                  aria-pressed={(l[k] || (k === 'align' ? 'left' : 'start')) === v}
                  onClick={() => change({ [k]: v })}
                />
              )),
            )}
          </div>
          {pick('wrap', '换行', 'strict')}
          <details>
            <summary>描边、阴影与底色</summary>
            <div className="cv-pair">
              {num('stroke', '描边', 0, 0.5)}
              {num('shadow', '阴影')}
              {num('quote', '引文线')}
            </div>
            {paint('fill', '底色', '#00000000')}
            {paint('ink', '线色', '#ffffff')}
            {paint('shade', '阴影', '#000000')}
          </details>
          <details>
            <summary>动效</summary>
            {pick('effect', '入场', 'none')}
            <div className="cv-pair">
              {num('duration', '时长', 0.8, 0.1)}
              {num('delay', '延迟', 0, 0.1)}
            </div>
            {
              <button aria-pressed={!!l.scramble} onClick={() => change({ scramble: !l.scramble })}>
                悬停乱码
              </button>
            }
          </details>
        </>
      )}
      {l.type === 'image' && (
        <>
          <Tool
            caption
            name={compose ? '结束构图' : '进入构图'}
            aria-pressed={compose}
            onClick={() => setCompose(!compose)}
          />
          {addMedia}
          {compose && <CropMap {...{ sceneRef, l, box, change }} />}
          {pick('fit', '适配', 'cover')}
          <div className="cv-pair">
            {num('zoom', '倍率', 1, 0.05)}
            {num('tilt', '校正')}
            {num('fx', '焦点 X', 0.5, 0.01)}
            {num('fy', '焦点 Y', 0.5, 0.01)}
            {num('tx', '目标 X', 0.5, 0.01)}
            {num('ty', '目标 Y', 0.5, 0.01)}
          </div>
          <div className="cv-nine">
            {Array.from({ length: 9 }, (_, i) => (
              <button
                key={i}
                aria-label={'定位 ' + i}
                onClick={() =>
                  change({
                    fx: (i % 3) / 2,
                    fy: Math.floor(i / 3) / 2,
                    tx: (i % 3) / 2,
                    ty: Math.floor(i / 3) / 2,
                  })
                }
              />
            ))}
          </div>
          <div className="cv-row wrap">
            {toggle('flipx', '水平翻转')}
            {toggle('flipy', '垂直翻转')}
            <button
              onClick={() =>
                change({
                  fit: 'cover',
                  fx: 0.5,
                  fy: 0.5,
                  tx: 0.5,
                  ty: 0.5,
                  tilt: 0,
                  zoom: 1,
                  flipx: false,
                  flipy: false,
                })
              }
            >
              恢复构图
            </button>
          </div>
          {paint('fill', '留白', '#00000000')}
          {bg && fields.video && <VideoControls {...{ sceneRef, num, say }} />}
          <h3>图像调整</h3>
          <div className="cv-pair">
            {num('brightness', '亮度', 1, 0.05)}
            {num('contrast', '对比', 1, 0.05)}
            {num('saturate', '饱和', 1, 0.05)}
            {num('gray', '灰阶', 0, 0.05)}
            {num('hue', '色相')}
            {num('blur', '模糊')}
            {bg && num('opacity', '不透明度', 1, 0.01)}
          </div>
          <div className="cv-row">
            <button
              onPointerDown={(e) => {
                e.target.setPointerCapture(e.pointerId)
                showOriginal(true)
              }}
              onLostPointerCapture={() => showOriginal(false)}
            >
              按住看原图
            </button>
            <button
              onClick={() =>
                change({ brightness: 1, contrast: 1, saturate: 1, gray: 0, hue: 0, blur: 0, opacity: 1 })
              }
            >
              复位滤镜
            </button>
          </div>
        </>
      )}
      {l.stops && (
        <>
          <h3>渐变</h3>
          <div className="cv-pair">
            {num('x1', '起点 X', 0.5, 0.01)}
            {num('y1', '起点 Y', 0, 0.01)}
            {num('x2', '终点 X', 0.5, 0.01)}
            {num('y2', '终点 Y', 1, 0.01)}
          </div>
          {l.stops.map((s, i) => {
            const update = (p) =>
              set(
                'stops',
                l.stops.map((v, j) => (i === j ? { ...v, ...p } : v)),
              )
            return (
              <div key={i}>
                <Color name={'色标 ' + (i + 1)} value={s.color} change={(color) => update({ color })} />
                <div className="cv-row">
                  <input
                    type="range"
                    aria-label="色标位置"
                    min="0"
                    max="1"
                    step=".01"
                    value={s.at}
                    onChange={(e) => update({ at: +e.target.value })}
                  />
                  <button
                    disabled={l.stops.length <= 2}
                    onClick={() =>
                      set(
                        'stops',
                        l.stops.filter((_, j) => j !== i),
                      )
                    }
                  >
                    移除
                  </button>
                </div>
              </div>
            )
          })}
          <button
            disabled={l.stops.length >= 32}
            onClick={() => set('stops', [...l.stops, { at: 0.5, color: '#00000080' }])}
          >
            添加色标
          </button>
        </>
      )}
      {!isText && l.type !== 'image' && !l.stops && paint('fill', '填色')}
      <datalist id="cv-colors">
        {saved('colors').map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
    </>
  )
}
function VideoControls({ sceneRef, num, say }) {
  const video = () => sceneRef.current.querySelector('video')
  return (
    <>
      <div className="cv-pair">
        {num('vfx', '视频 X', 0.5, 0.01)}
        {num('vfy', '视频 Y', 0.5, 0.01)}
      </div>
      <div className="cv-row">
        <button
          onClick={() => {
            const v = video()
            if (v?.paused) v.play().catch(() => say('视频播放失败，使用图片'))
            else v?.pause()
          }}
        >
          播放 / 暂停
        </button>
        <button
          onClick={() => {
            const v = video()
            if (v) v.currentTime = 0
          }}
        >
          重播
        </button>
      </div>
      <input
        aria-label="视频时间"
        type="range"
        min="0"
        max="1"
        step=".001"
        defaultValue="0"
        onChange={(e) => {
          const v = video()
          if (v?.duration) {
            v.pause()
            v.currentTime = v.duration * e.target.value
          }
        }}
      />
    </>
  )
}

function CropMap({ sceneRef, l, box, change }) {
  const ref = useRef()
  useEffect(() => {
    const m = sceneRef.current?.querySelector('[data-layer="' + l.id + '"] img')
    if (!m) return
    const canvas = ref.current,
      ctx = canvas.getContext('2d')
    const draw = () => {
      if (!m.naturalWidth) return
      const { width: W, height: H } = box.rects[l.id] || {}
      if (!W || !H) return
      const g = crop(l, W, H, m.naturalWidth, m.naturalHeight)
      canvas.width = 540
      canvas.height = clamp(Math.round((540 * g.h) / g.w), 90, 600)
      ctx.drawImage(m, 0, 0, canvas.width, canvas.height)
      ctx.save()
      ctx.scale(canvas.width / g.w, canvas.height / g.h)
      ctx.translate(g.w / 2, g.h / 2)
      ctx.scale(l.flipx ? -1 : 1, l.flipy ? -1 : 1)
      ctx.rotate((-(l.tilt || 0) * Math.PI) / 180)
      ctx.translate(-g.x - g.w / 2, -g.y - g.h / 2)
      ctx.lineWidth = (3 * g.w) / canvas.width
      ctx.strokeStyle = 'white'
      ctx.strokeRect(0, 0, W, H)
      ctx.restore()
      ctx.beginPath()
      ctx.arc(canvas.width * (l.fx ?? 0.5), canvas.height * (l.fy ?? 0.5), 9, 0, Math.PI * 2)
      ctx.strokeStyle = 'white'
      ctx.lineWidth = 4
      ctx.stroke()
    }
    draw()
    m.addEventListener('load', draw)
    return () => m.removeEventListener('load', draw)
  }, [l, box])
  return (
    <canvas
      ref={ref}
      style={{ width: '100%', cursor: 'crosshair' }}
      title="完整原图 · 点击设置图像焦点"
      onClick={(e) => {
        const r = ref.current.getBoundingClientRect()
        change({ fx: (e.clientX - r.x) / r.width, fy: (e.clientY - r.y) / r.height, tx: 0.5, ty: 0.5 })
      }}
    />
  )
}
