import {
  ArrowLeft,
  ListTree,
  Settings2,
  LayoutTemplate,
  Images,
  Sun,
  Moon,
  Maximize,
  Minimize,
  ImagePlus,
  CodeXml,
  PenLine,
  Search,
} from 'lucide'
import { useArticleConfirm } from './cover/confirm.jsx'
import { engine } from './editor.js'
import { safeURL } from './media.js'
import { stamp, validate, uploadManager } from './storage.js'
import React, { useLayoutEffect, useEffect, useMemo, useState, useRef, lazy, Suspense } from 'react'
const Panel = lazy(() => import('./panel.jsx').then((m) => ({ default: m.Panel })))
import {Button} from './icon.jsx'
export function preference() {
  const theme = localStorage.getItem('writing-theme') || localStorage.getItem('theme')
  return theme ? theme === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches
}
export function Workspace({ post, initialData, initialFiles = [], schema, onSave, onExit, onDraftSave }) {
  const root = useRef(),
    canvas = useRef(),
    source = useRef(),
    file = useRef(),
    scroller = useRef(),
    title = useRef()
  const [bridge] = useState(() => ({ schema }))
  const [data, updateData] = useState(initialData)
  const [dark, theme] = useState(preference),
    [focus, concentrate] = useState(false),
    [raw, mode] = useState(false)
  const { ask, prompt } = useArticleConfirm(dark)
  const [section, setSection] = useState(-1),
    [quickCover, launchCover] = useState(false),
    [seen, visit] = useState(false)
  const [toc, toggle] = useState(null),
    [rows, outline] = useState([]),
    [current, highlight] = useState(null)
  const [jobs, progress] = useState([]),
    [message, notice] = useState(''),
    [status, state] = useState('')
  const [ready, loaded] = useState(false)
  const body = data.body || ''
  const count = useMemo(() => body.replace(/\s/g, '').length, [body])
  useEffect(() => {
    if (!ready || data.date || bridge.dateSet) return
    bridge.dateSet = true
    set('date', stamp())
  }, [ready])
  const kind = data.draft ? '草稿' : data.archived ? '归档' : '公开'
  const wide = section >= 0
  const open = (index) => {
    launchCover(false)
    setSection(index)
  }
  const set = (key, value) => {
    if (bridge.closed) return
    bridge.draftSaved = false
    bridge.modified = true
    state('有本地修改')
    if (key === 'image' || key === 'video') {
      updateData((current) => ({ ...current, cover: { ...(current.cover || {}), [key]: value } }))
    } else updateData((current) => ({ ...current, [key]: value }))
  }
  Object.assign(bridge, { data, post, onSave, onExit, onDraftSave, notice, dark: () => dark })
  useLayoutEffect(() => {
    if (!title.current) return
    title.current.style.height = 'auto'
    title.current.style.height = title.current.scrollHeight + 'px'
    const resize = () => {
      if (title.current) {
        title.current.style.height = 'auto'
        title.current.style.height = title.current.scrollHeight + 'px'
      }
    }
    const observer = new ResizeObserver(resize)
    observer.observe(scroller.current)
    return () => observer.disconnect()
  }, [data.title])
  useEffect(() => {
    if (!message) return
    const id = setTimeout(() => notice(''), 6000)
    return () => clearTimeout(id)
  }, [message])
  const [stagedRevision, reviseStaged] = useState(0)
  useEffect(() => {
    if (bridge.draftSaved && !bridge.modified) return
    const id = setTimeout(() => {
      const body = bridge.editor?.flush() ?? data.body ?? ''
      Promise.resolve(bridge.onDraftSave?.({ data: { ...data, body }, body, pending: [...(bridge.pending || [])] }))
        .then(() => state('本地草稿已保存'))
        .catch(() => notice('本地草稿保存失败，请保持此页面打开。'))
    }, 750)
    return () => clearTimeout(id)
  }, [data, body, stagedRevision])
  useLayoutEffect(() => {
    bridge.onStage = () => {
      if (bridge.pending?.size) bridge.draftSaved = false
      reviseStaged((version) => version + 1)
    }
    const uploads = uploadManager(bridge, progress, initialFiles)
    bridge.upload = uploads.upload
    bridge.jobs = uploads.jobs
    bridge.pending = uploads.pending
    bridge.savedUploads = uploads.saved
    const trigger = document.getElementById('writerServerMedia')
    let insert,
      expecting = false
    bridge.pick = (target) => {
      insert = target
      expecting = true
      trigger.click()
    }
    bridge.cancelPicker = () => { insert = null; expecting = false }
    const receive = (e) => {
      if (
        bridge.closed ||
        !expecting ||
        !safeURL(e.detail?.url) ||
        (e.detail?.poster && !safeURL(e.detail.poster))
      )
        return
      expecting = false
      if ((insert || editor.insert)(e.detail)) e.preventDefault()
      insert = null
    }
    const editor = (bridge.editor = engine(canvas.current, source.current, {
      initial: body,
      change: (text) => {
        bridge.last = text
        set('body', text)
      },
      mode,
      notice,
      upload: uploads.upload,
      pick: bridge.pick,
      outline: (r) => outline((prev) => (JSON.stringify(prev) === JSON.stringify(r) ? prev : r)),
      dark: () => bridge.dark(),
    }))
    bridge.last = body
    editor.mode(false).then(() => {
      if (!bridge.closed) loaded(true)
    })
    bridge.local = async () => {
      const body = editor.flush()
      await bridge.onDraftSave?.({ data: { ...bridge.data, body }, body, pending: [...uploads.pending] })
      notice('本地草稿已保存，尚未提交 GitHub。')
    }
    bridge.leave = async () => {
      const body = editor.flush()
      await bridge.onDraftSave?.({ data: { ...bridge.data, body }, body, pending: [...uploads.pending] })
      bridge.onExit?.()
    }
    const blur = () => {
      if (document.hidden) editor.flush()
    }
    const before = (e) => {
      if (bridge.coverDirty || editor.dirty || bridge.modified || uploads.jobs.size || uploads.pending.size) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    trigger.addEventListener('server-media:published', receive)
    document.addEventListener('visibilitychange', blur)
    window.addEventListener('beforeunload', before)
    return () => {
      cancelAnimationFrame(bridge.frame)
      bridge.closed = true
      trigger.removeEventListener('server-media:published', receive)
      document.removeEventListener('visibilitychange', blur)
      window.removeEventListener('beforeunload', before)
      uploads.destroy()
      editor.destroy()
    }
  }, [])
  useLayoutEffect(() => {
    if (ready && bridge.last !== body && !bridge.editor.dirty) {
      bridge.last = body
      bridge.editor.mode(raw, body)
    }
  }, [body, ready])
  useEffect(() => {
    bridge.editor?.theme(dark)
  }, [dark])
  useEffect(() => {
    if (wide) visit(true)
    const key = (e) => {
      if (e.isComposing || document.querySelector('dialog[open]')) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        e.stopImmediatePropagation()
        bridge.local?.()
        return
      }
      if (
        e.key === 'Escape' &&
        root.current.querySelector(
          '.milkdown-slash-menu[data-show=true],.milkdown-link-edit[data-show=true],.cm-search',
        )
      )
        return
      if (e.key === 'Escape' && (wide || focus || toc === true)) {
        e.stopImmediatePropagation()
        if (wide) open(-1)
        else if (toc === true) toggle(false)
        else concentrate(false)
      }
      if (raw && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        e.stopImmediatePropagation()
        bridge.editor.find()
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [focus, wide, toc, raw])
  async function submit(publish, source) {
    state('正在检查文章…')
    if (
      root.current.querySelector('.fp-root[data-uploading]') ||
      !bridge.editor.ready ||
      bridge.jobs.size ||
      bridge.busy
    )
      return (state('等待处理完成'), notice('请等待编辑器和附件处理完成。'))
    const text = bridge.editor.flush()
    const draft = publish ? false : !!bridge.data.draft
    const action = draft
      ? '保存草稿'
      : data.archived
        ? '归档文章'
        : publish
          ? '公开发布'
          : '更新已发布文章'
    const invalid = root.current.querySelector(':invalid')
    if (invalid) {
      open(2)
      invalid.reportValidity()
      return notice('请检查填写的数值或媒体信息。')
    }
    const sourceData = { ...bridge.data, draft, body: text }
    const referenced = new Set()
    const collectTemporary = (value) => {
      if (typeof value === 'string') {
        for (const url of value.match(/blob:https?:\/\/[^\s)"']+/gi) || []) referenced.add(url)
      } else if (Array.isArray(value)) value.forEach(collectTemporary)
      else if (value && typeof value === 'object') Object.values(value).forEach(collectTemporary)
    }
    collectTemporary(sourceData)
    if ([...referenced].some((url) => !bridge.pending.has(url)))
      return notice('文章包含未暂存的临时媒体，请重新选择该文件。')
    const error = validate({ ...sourceData, body: text.replace(/blob:https?:\/\/[^\s)"']+/gi, '/pending') }, true)
    if (error) return (state('检查未通过'), notice(error))
    const accepted = await ask({
      kind: 'submit',
      title: action + '？',
      detail: ['将提交到 GitHub 并触发自动构建。', ...(draft ? ['文章不会在站点展示，附件仍可能公开。'] : [])],
      accept: publish ? '确认发布' : '确认提交',
      cancel: '再检查一下',
    }, source)
    if (bridge.closed || bridge.busy) return
    if (!accepted) return state('已取消提交')
    bridge.busy = true
    let draftSnapshot
    try {
      draftSnapshot = await bridge.onDraftSave?.({
        data: sourceData,
        body: text,
        pending: [...bridge.pending],
      })
    } catch (error) {
      if (!bridge.closed) {
        state('本地草稿保存失败')
        notice('无法将草稿写入此设备；文章仍保留在当前页面，请保持页面打开后重试。')
      }
      bridge.busy = false
      return
    }
    let committed = false
    try {
      if (bridge.closed) return
      const replacements = new Map([...bridge.pending].filter(([url]) => referenced.has(url)).map(([url, item]) => [url, item.publicUrl]))
      const replaceUrls = (value) => {
        if (typeof value === 'string') {
          for (const [from, to] of replacements) value = value.split(from).join(to)
          return value
        }
        if (Array.isArray(value)) return value.map(replaceUrls)
        if (value && typeof value === 'object')
          return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaceUrls(item)]))
        return value
      }
      const savedData = replaceUrls(sourceData)
      const savedBody = replaceUrls(text)
      state('正在提交 GitHub…')
      const media = [...bridge.pending].filter(([url]) => referenced.has(url)).map(([, item]) => item)
      const result = await bridge.onSave({
        post: bridge.post,
        data: savedData,
        body: savedBody,
        media,
        draftSnapshot,
      })
      committed = true
      if (bridge.closed) return
      updateData(savedData)
      bridge.data = savedData
      bridge.post = result
      bridge.modified = false
      bridge.draftSaved = true
      bridge.last = savedBody
      await bridge.editor.mode(raw, savedBody)
      bridge.savedUploads()
      state('GitHub 提交成功，等待 Pages 部署')
      notice('GitHub 提交成功，等待 Pages 部署。')
      window.dispatchEvent(new CustomEvent('writing:saved', { detail: result }))
    } catch (error) {
      if (!bridge.closed) {
        if (committed) {
          notice('文章已提交到 GitHub，但编辑器未能刷新。请返回列表并重新打开文章。')
          state('GitHub 已提交，编辑器刷新失败')
        } else {
          notice(error?.message || '文章提交失败，请检查网络后重试。')
          state('提交失败，本地草稿仍已保存')
        }
      }
    } finally {
      bridge.busy = false
    }
  }
  const auto = rows.length > 1 && !raw
  const showToc = !focus && !raw && (toc ?? auto)
  const setFocus = () => {
    open(-1)
    toggle(null)
    concentrate(!focus)
  }
  const back = () => bridge.leave()
  const insertPhoto = async (e) => {
    const files = [...e.target.files]
    e.target.value = ''
    for (const f of files) {
      const url = await bridge.upload(f)
      if (url && !bridge.closed)
        bridge.editor.insert({ type: 'img', url, reference: '![图片说明](' + url + ')' })
    }
  }
  return (
    <div
      className={
        'wa' +
        (focus ? ' focus' : '') +
        (wide ? ' settings' : '') +
        (toc === true ? ' toc-open' : '')
      }
      ref={root}
      data-scheme={dark ? 'dark' : 'light'}
      onCompositionStart={() => bridge.editor.composition(true)}
      onCompositionEnd={() => bridge.editor.composition(false)}
    >
      {prompt}
      <header className="wa-top">
        <div className="wa-left">
          {!focus && (
            <>
              <Button glyph={ArrowLeft} name="返回文章列表" onClick={back} />
              <Button
                glyph={ListTree}
                name="文章目录"
                aria-pressed={showToc && (toc === true || innerWidth >= 1200)}
                disabled={raw}
                onClick={() => {
                  open(-1)
                  toggle(toc === null && matchMedia('(max-width:1199px)').matches ? true : !showToc)
                }}
              />
              <span className="wa-name">{data.title || '新文章'}</span>
            </>
          )}
        </div>
        <output>
          {kind}
          {status && ' · ' + status}
        </output>
        <div className="wa-right" data-draft={!!data.draft}>
          {!focus && (
            <>
              <Button
                glyph={LayoutTemplate}
                name="封面编辑器"
                className="wa-cover-shortcut"
                aria-haspopup="dialog"
                aria-busy={quickCover}
                onClick={() => {
                  toggle(null)
                  setSection(2)
                  launchCover(true)
                }}
              >
                <span>封面<span>编辑器</span></span>
              </Button>
              <Button glyph={ImagePlus} name="上传图片" onClick={() => file.current.click()} />
              <input
                hidden
                multiple
                type="file"
                ref={file}
                accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                onChange={insertPhoto}
              />
              <Button glyph={Images} name="服务器媒体" onClick={() => bridge.pick()} />
              <Button
                glyph={Settings2}
                name="文章设置"
                aria-pressed={wide}
                onClick={() => {
                  toggle(null)
                  open(wide ? -1 : 0)
                }}
              />
              <button
                disabled={!ready || jobs.length > 0}
                onClick={(e) => submit(false, e.currentTarget)}
                className={data.draft ? '' : 'primary'}
              >
                {data.draft ? '保存草稿' : data.archived ? '保存归档' : '保存更新'}
              </button>
              {data.draft && (
                <button
                  disabled={!ready || jobs.length > 0}
                  className="primary"
                  onClick={(e) => submit(true, e.currentTarget)}
                >
                  发布
                </button>
              )}
            </>
          )}
          {focus && (
            <Button glyph={Minimize} name="退出专注" onClick={setFocus}>
              退出专注
            </Button>
          )}
        </div>
      </header>
      {showToc && (
        <nav className="wa-toc" aria-label="文章目录">
          <strong>目录</strong>
          {rows.length ? (
            rows.map((r) => (
              <button
                key={r.pos}
                style={{ paddingInlineStart: 8 + (r.level - 1) * 12 }}
                aria-current={(current ?? rows[0]?.pos) === r.pos ? 'location' : undefined}
                onClick={() => {
                  bridge.editor.go(r.pos)
                  if (innerWidth < 1200) toggle(false)
                }}
              >
                {r.text || '无标题'}
              </button>
            ))
          ) : (
            <p>添加标题后生成目录</p>
          )}
        </nav>
      )}
      <main
        ref={scroller}
        onScroll={() => {
          if (bridge.frame) return
          bridge.frame = requestAnimationFrame(() => {
            bridge.frame = 0
            if (!bridge.closed && showToc) highlight(bridge.editor.active())
          })
        }}
      >
        <article>
          <textarea
            className="wa-title"
            aria-label="文章标题"
            rows="1"
            placeholder="文章标题"
            ref={title}
            value={data.title ?? ''}
            onChange={(e) => set('title', e.target.value.replace(/\r?\n/g, '|'))}
          />
          <div ref={canvas} className="wa-visual" />
          <div ref={source} className="wa-source" hidden />
        </article>
      </main>
      {seen && (
        <Suspense fallback={null}>
          <Panel {...{ section, open, data, set, bridge, quickCover, launchCover }} />
        </Suspense>
      )}
      <div className="wa-feedback" role="status">
        {jobs.map((j, i) => (
          <div key={i}>
            {j.file.name}{' '}
            {j.failed ? (
              <>
                {j.failed}
                <button onClick={j.run}>重试</button>
              </>
            ) : (
              <progress />
            )}
            <button onClick={j.cancel}>取消</button>
          </div>
        ))}
        {message && <div>{message}</div>}
      </div>
      <footer>
        <span>
          {raw ? 'Markdown 源码' : 'Markdown'}　{count.toLocaleString()} 字　约{' '}
          {Math.ceil(count / 400)} 分钟
        </span>
        <div>
          {raw && <Button glyph={Search} name="查找和替换" onClick={() => bridge.editor.find()} />}
          <Button
            glyph={raw ? PenLine : CodeXml}
            name={raw ? '可视化' : '源码'}
            disabled={!ready || jobs.length > 0}
            onClick={() => bridge.editor.mode(!raw)}
          >
            {raw ? '可视化' : '源码'}
          </Button>
          <Button
            glyph={dark ? Sun : Moon}
            name="切换主题"
            onClick={() => {
              theme(!dark)
              localStorage.setItem('writing-theme', dark ? 'light' : 'dark')
            }}
          />
          <Button
            glyph={focus ? Minimize : Maximize}
            name={focus ? '退出专注模式' : '专注模式'}
            onClick={setFocus}
          />
        </div>
      </footer>
    </div>
  )
}
