import React, { useState, useEffect, useRef, Suspense, lazy } from 'react'
import { LayoutTemplate } from 'lucide'
import { Icon } from '../icon.jsx'
import { createPortal } from 'react-dom'
import { original, fieldsFor, importLegacy } from './design.js'
import { validateDesign } from '../../../static/js/cover-model.js'
import { Frame } from './frame.jsx'
const Studio = lazy(() => import('./studio.jsx'))
export default function Entry({ data, bridge, set, layout, fullscreen, quickCover, launchCover }) {
  const [open, toggle] = useState(false),
    [scale, zoom] = useState(0.25)
  const ref = useRef(),
    sceneRef = useRef()
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => zoom(e.contentRect.width / 1440))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  const design = data.cover?.design
  const valid = !design || validateDesign(design, true)
  const active = valid && design?.enabled
  const start = () => {
    launchCover(false)
    toggle(design || importLegacy(data, sceneRef.current))
  }
  useEffect(() => {
    if (!quickCover) return
    if (!valid) {
      launchCover(false)
      ref.current.scrollIntoView({ block: 'nearest' })
      return
    }
    if (design) return start()
    // Allow the legacy thumbnail to measure the existing title before opening.
    const timer = setTimeout(start, 1500)
    return () => clearTimeout(timer)
  }, [quickCover, valid, design])
  const update = (d) => {
    const cover = { ...data.cover }
    if (d) cover.design = d
    else delete cover.design
    set('cover', cover)
  }
  return (
    <div ref={ref} className="wa-cover-entry">
      {valid ? (
        <>
          <button className="primary wa-cover-launch" aria-haspopup="dialog" onClick={start}>
            <Icon glyph={LayoutTemplate} />
            {active ? '继续编辑' : '编辑全屏封面'}
          </button>
          {!fullscreen && <p>应用后将这篇文章的卡片切换为全屏，取消则保留原样。</p>}
          <div
            className={fullscreen ? 'wa-cover-thumb' : 'wa-cover-measure'}
            style={{ height: 900 * scale }}
          >
            <div style={{ transform: 'scale(' + scale + ')', transformOrigin: 'top left' }}>
              <Frame
                sceneRef={sceneRef}
                onMeasure={quickCover && !design ? start : undefined}
                view={[1440, 900]}
                fields={fieldsFor(data)}
                design={active ? design : original(data)}
                layout={layout}
              />
            </div>
          </div>
          {design && (
            <div className="wa-inline">
              {active && (
                <button onClick={() => update({ ...design, enabled: false })}>恢复原版</button>
              )}
              <button onClick={() => confirm('清除全部分层设计？原版字段将保留。') && update(null)}>
                清除设计
              </button>
            </div>
          )}
          {open &&
            createPortal(
              <Suspense fallback={<p>正在加载封面编辑器…</p>}>
                <Studio
                  data={{ ...data, cover: { ...data.cover, design: open } }}
                  {...{ bridge, layout, fullscreen }}
                  close={(cover) => {
                    if (cover) {
                      if (!fullscreen) set('card_style', 'fullscreen')
                      set('cover', cover)
                    }
                    toggle(false)
                  }}
                />
              </Suspense>,
              document.body,
            )}
        </>
      ) : (
        <p>封面设计版本未知或格式无效，已保留原数据，无法覆盖。</p>
      )}
    </div>
  )
}
