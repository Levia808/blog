import React, { useState, useEffect, useRef, Suspense, lazy } from 'react'
import { createPortal } from 'react-dom'
import { original, fieldsFor, importLegacy } from './design.js'
import { validateDesign } from '../../../static/js/cover-model.js'
import { Frame } from './frame.jsx'
const Studio = lazy(() => import('./studio.jsx'))
export default function Entry({ data, bridge, set, layout }) {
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
  const update = (d) => {
    const cover = { ...data.cover }
    if (d) cover.design = d
    else delete cover.design
    set('cover', cover)
  }
  return (
    <div ref={ref} style={{ minWidth: 0 }}>
      {valid ? (
        <>
          <div style={{ height: 900 * scale, overflow: 'hidden', background: '#222' }}>
            <div style={{ transform: 'scale(' + scale + ')', transformOrigin: 'top left' }}>
              <Frame
                sceneRef={sceneRef}
                view={[1440, 900]}
                fields={fieldsFor(data)}
                design={active ? design : original(data)}
                layout={layout}
              />
            </div>
          </div>
          <div className="wa-inline">
            <button
              className="primary"
              onClick={() => toggle(design || importLegacy(data, sceneRef.current))}
            >
              {active ? '继续编辑' : '编辑全屏封面'}
            </button>
            {active && <button onClick={() => update({ ...design, enabled: false })}>恢复原版</button>}
            {design && (
              <button onClick={() => confirm('清除全部分层设计？原版字段将保留。') && update(null)}>
                清除设计
              </button>
            )}
          </div>
          {open &&
            createPortal(
              <Suspense fallback={<p>正在加载封面编辑器…</p>}>
                <Studio
                  data={{ ...data, cover: { ...data.cover, design: open } }}
                  {...{ bridge, layout }}
                  close={(cover) => {
                    if (cover) set('cover', cover)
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
