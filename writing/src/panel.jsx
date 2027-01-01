import { stamp } from './storage.js'
import { safeURL } from './media.js'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { homeLayout } from './cover/frame.jsx'
const Entry = React.lazy(() => import('./cover/entry.jsx'))
function Cover({ data, set, bridge, visible, quickCover, launchCover }) {
  const root = useRef()
  useEffect(() => {
    const fp = root.current.querySelector('.fp-root')
    return () => fp?.fontObserver?.disconnect()
  }, [])
  const Font = window.FontPreviewWidget.Control
  const [layout, setLayout] = useState(null)
  useEffect(() => {
    if (!visible) {
      setLayout(null)
      return
    }
    let current = true
    homeLayout(true).then((result) => {
      if (current) setLayout(result)
    })
    return () => {
      current = false
    }
  }, [visible])
  const style = data.card_style && data.card_style !== 'inherit' ? data.card_style : layout?.style ?? GLOBAL_CARD
  const large = ['fullscreen', 'feature'].includes(style)
  const image = data.cover?.image || (large ? data.background : null)
  const movie = large && data.cover?.video
  const resolve = (s) => (visible && s && safeURL(s, true) ? s : '')
  useLayoutEffect(() => {
    if (!visible) return
    const el = root.current.querySelector('.fp-root')
    el.writingData = { ...data, card_style: style }
    window.FontPreviewWidget.bind(el)
    window.FontPreviewWidget.update(el)
    const stage = el.querySelector('.fp-stage')
    const bg = resolve(image)
    stage.style.backgroundImage = bg ? 'url(' + JSON.stringify(bg) + ')' : ''
    stage.classList.toggle('with-media', !!bg || !!movie)
  }, [visible, image, movie])
  useLayoutEffect(() => {
    if (!visible) return
    const stage = root.current.querySelector('.fp-stage')
    const bg = resolve(image)
    if (movie && resolve(movie)) {
      const video = document.createElement('video')
      video.muted = true
      video.playsInline = true
      video.preload = 'metadata'
      if (bg) video.poster = bg
      video.src = movie
      video.setAttribute('aria-hidden', 'true')
      stage.prepend(video)
    }
    return () => stage.querySelector('video')?.remove()
  }, [visible, image, movie])
  useLayoutEffect(() => {
    if (!visible) return
    const el = root.current.querySelector('.fp-root')
    el.writingData = { ...data, card_style: style }
    window.FontPreviewWidget.update(el)
    const stage = el.querySelector('.fp-stage')
    // Mirror theme.js's 12-frame title reveal without interpreting title text as HTML.
    const title = stage.querySelector('.fp-live-preview'),
      original = title.textContent
    let timer
    function reset() {
      clearInterval(timer)
      title.textContent = original
    }
    stage.onpointerenter = () => {
      if (!data.entry_scramble || matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const pool = '가나다라마바사아자차카타파하あいうえおかきこさしすせそАБВГДЕЖЗИКЛМНОПР×÷±§#%&$@'
      const letters = Array.from(original)
      let frame = 0
      reset()
      timer = setInterval(() => {
        frame++
        title.textContent = letters
          .map((c, i) =>
            i < Math.floor((frame * letters.length) / 12) || /\s/.test(c)
              ? c
              : pool[Math.floor(Math.random() * pool.length)],
          )
          .join('')
        if (frame >= 12) reset()
      }, 42)
    }
    stage.onpointerleave = reset
    return () => {
      clearInterval(timer)
      stage.onpointerenter = stage.onpointerleave = null
    }
  }, [
    visible,
    data.title,
    data.description,
    data.date,
    data.entry_align,
    data.entry_title_font,
    data.entry_title_font_file,
    data.entry_title_color,
    data.entry_title_size,
    data.entry_title_opacity,
    data.entry_title_effect,
    data.entry_hide_title,
    data.entry_scramble,
    style,
    image,
    movie,
  ])
  function asset(key, label, type = 'img') {
    const value = key === 'background' ? data.background : data.cover?.[key]
    const change = (url) => set(key, url)
    return (
      <div className="wa-asset">
        <label>
          {label}
          <input
            value={value || ''}
            placeholder="图片或媒体地址"
            onChange={(e) => change(e.target.value)}
          />
        </label>
        <label className="wa-file">
          本地
          <input
            type="file"
            aria-label={'上传' + label}
            accept={type === 'img' ? 'image/*' : 'video/mp4,video/webm,video/quicktime'}
            onChange={async (e) => {
              const input = e.target,
                file = input.files[0]
              input.value = ''
              const url = await bridge.upload(file, type)
              if (url && !bridge.closed) change(url)
            }}
          />
        </label>
        <button
          onClick={() =>
            bridge.pick((asset) => {
              if (asset.type !== type) return false
              change(asset.url)
              return true
            })
          }
        >
          服务器
        </button>
      </div>
    )
  }
  return (
    <div ref={root} className="wa-cover">
      {visible && (
        <React.Suspense fallback={<p role="status">正在加载封面编辑器…</p>}>
          {layout ? (
            <Entry {...{ data, bridge, set, layout, quickCover, launchCover }} fullscreen={style === 'fullscreen'} />
          ) : <p role="status">正在读取首页样式…</p>}
        </React.Suspense>
      )}
      {asset('background', '文章顶部底图')}
      <div hidden={style === 'fullscreen' && !!data.cover?.design?.enabled} style={{display: style === 'fullscreen' && data.cover?.design?.enabled ? 'none' : 'contents'}}>
      {asset('image', '卡片封面图片')}
      <details open={large}>
        <summary>卡片视频 · 全屏与精选优先使用</summary>
        {asset('video', '封面视频', 'video')}
        {resolve(movie) && <video preload="none" controls poster={resolve(image)} src={movie} />}
      </details>
      <Font value={data.entry_title_font} onChange={(v) => set('entry_title_font', v)} />
      <details open={data.entry_title_font === 'custom'}>
        <summary>自定义字体</summary>
        <label>
          字体地址
          <input
            value={data.entry_title_font_file || ''}
            onChange={(e) => set('entry_title_font_file', e.target.value)}
          />
        </label>
        <label>
          字体名称
          <input
            value={data.entry_title_font_name || ''}
            onChange={(e) => set('entry_title_font_name', e.target.value)}
          />
        </label>
      </details>
      <div className="wa-pair">
        {['entry_title_size', 'entry_title_opacity'].map((k, i) => {
          const f = bridge.schema[k]
          return (
            <label key={k}>
              {i ? '不透明度' : '字号'} %
              <input
                type="number"
                min={f.min}
                max={f.max}
                step={f.step || 1}
                placeholder="100"
                value={data[k] ?? ''}
                onChange={(e) => set(k, e.target.value === '' ? null : e.target.valueAsNumber)}
              />
            </label>
          )
        })}
      </div>
      <div className="wa-inline">
        <label>
          标题颜色
          <input
            type="color"
            value={data.entry_title_color || '#ffffff'}
            onChange={(e) => set('entry_title_color', e.target.value)}
          />
        </label>
        <button onClick={() => set('entry_title_color', '')}>恢复默认</button>
      </div>
      {['entry_align', 'entry_title_effect'].map((k, i) => (
        <label key={k}>
          {i ? '进场动效' : '标题位置'}
          <select
            value={data[k] ?? bridge.schema[k].default}
            onChange={(e) => set(k, e.target.value)}
          >
            {bridge.schema[k].options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      ))}
      <button
        onClick={() => window.FontPreviewWidget.update(root.current.querySelector('.fp-root'))}
      >
        重播动效
      </button>
      {['entry_hide_title', 'entry_scramble'].map((k, i) => (
        <label key={k} className="wa-toggle">
          {i ? '悬停打乱文字' : '隐藏标题'}
          <input type="checkbox" checked={!!data[k]} onChange={(e) => set(k, e.target.checked)} />
        </label>
      ))}
      </div>
    </div>
  )
}
function Tags({ value = [], name, onChange }) {
  const [draft, edit] = useState('')
  const add = () => {
    const values = draft
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (values.length) onChange([...value, ...values])
    edit('')
  }
  return (
    <div>
      <label>
        {name}
        <input
          placeholder="输入后按回车添加"
          value={draft}
          onBlur={add}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              add()
            }
          }}
        />
      </label>
      {value.map((v, i) => (
        <button key={i} onClick={() => onChange(value.filter((_, j) => j !== i))}>
          {v} ×
        </button>
      ))}
    </div>
  )
}
export function Panel({ section, open, data, set, bridge, quickCover, launchCover }) {
  const names = ['基础信息', '卡片设计', '封面与标题', '发布管理']
  const [seen, visit] = useState(false)
  useEffect(() => {
    if (section === 2) visit(true)
  }, [section])
  const date =
    data.date && Number.isFinite(Date.parse(data.date))
      ? stamp(new Date(data.date)).slice(0, 19)
      : ''
  return (
    <aside className="wa-panel" aria-label="文章设置" inert={section < 0}>
      <div className="wa-panelhead">
        <strong>文章设置</strong>
        <button aria-label="关闭设置" onClick={() => open(-1)}>
          ×
        </button>
      </div>
      <nav>
        {names.map((n, i) => (
          <button key={n} aria-pressed={section === i} onClick={() => open(i)}>
            {n}
          </button>
        ))}
      </nav>
      <section hidden={section !== 0}>
        <div className="wa-inline">
          <label>
            发布日期
            <input
              type="datetime-local"
              step="1"
              value={date}
              onChange={(e) => set('date', e.target.value ? stamp(new Date(e.target.value)) : '')}
            />
          </label>
          <button onClick={() => set('date', stamp())}>现在</button>
        </div>
        <label>
          摘要
          <textarea
            rows="4"
            value={data.description ?? ''}
            onChange={(e) => set('description', e.target.value)}
          />
        </label>
        {['categories', 'tags'].map((k, i) => (
          <Tags
            key={k}
            name={i ? '标签' : '分类'}
            value={data[k] || []}
            onChange={(v) => set(k, v)}
          />
        ))}
      </section>
      <section hidden={section !== 1}>
        {bridge.schema.card_style.options.map((o) => (
          <button
            key={o.value}
            className="wa-card"
            aria-pressed={(data.card_style || 'inherit') === o.value}
            onClick={() => set('card_style', o.value)}
          >
            <span className={'wa-sketch ' + o.value} />
            {o.label}
          </button>
        ))}
        <button onClick={() => open(2)}>编辑封面与标题 →</button>
      </section>
      <section hidden={section !== 2}>
        {seen && <Cover visible={section === 2} {...{ data, set, bridge, quickCover, launchCover }} />}
      </section>
      <section hidden={section !== 3}>
        <label className="wa-toggle">
          草稿
          <input
            type="checkbox"
            checked={!!data.draft}
            onChange={(e) => set('draft', e.target.checked)}
          />
        </label>
        <p>草稿不会出现在站点。提交到 GitHub 后，公开仓库中的文件仍可被访问。</p>
        <label className="wa-toggle">
          归档
          <input
            type="checkbox"
            checked={!!data.archived}
            onChange={(e) => set('archived', e.target.checked)}
          />
        </label>
        <p>归档后从列表隐藏，已发布的文章保留原链接。更改状态后需在顶部确认提交。</p>
      </section>
    </aside>
  )
}
