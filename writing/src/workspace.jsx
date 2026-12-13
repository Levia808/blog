import {
  ArrowLeft,
  ListTree,
  Settings2,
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
import { engine } from './editor.js'
import { safeURL } from './media.js'
import { stamp, validate, uploadManager } from './storage.js'
const { React } = window.CMS
const { useLayoutEffect, useEffect, useMemo, useState, useRef, lazy, Suspense } = React
const Panel = lazy(() => import('./panel.jsx').then((m) => ({ default: m.Panel })))
const wait = () =>
  new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))

function Icon({ glyph }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {glyph.map(([tag, attrs], i) => React.createElement(tag, { ...attrs, key: i }))}
    </svg>
  )
}
function Button({ name, glyph, children, ...props }) {
  return (
    <button type="button" title={name} aria-label={name} {...props}>
      <Icon glyph={glyph} />
      {children}
    </button>
  )
}
function preference() {
  const theme = localStorage.getItem('writing-theme') || localStorage.getItem('theme')
  return theme ? theme === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches
}
export function Workspace({ props, activate, schema, fields }) {
  const root = useRef(),
    canvas = useRef(),
    source = useRef(),
    file = useRef(),
    scroller = useRef(),
    title = useRef()
  const [bridge] = useState(() => ({ schema, fields }))
  const [dark, theme] = useState(preference),
    [focus, concentrate] = useState(false),
    [raw, mode] = useState(false)
  const [section, open] = useState(-1),
    [seen, visit] = useState(false)
  const [toc, toggle] = useState(null),
    [rows, outline] = useState([]),
    [current, highlight] = useState(null)
  const [jobs, progress] = useState([]),
    [message, notice] = useState(''),
    [status, state] = useState('')
  const [ready, loaded] = useState(false)
  const data = useMemo(() => props.entry.get('data').toJS(), [props.entry])
  const body = data.body || ''
  const count = useMemo(() => body.replace(/\s/g, '').length, [body])
  useEffect(() => {
    if (
      !ready ||
      !location.hash.startsWith('#/collections/posts/new') ||
      data.date ||
      bridge.dateSet
    )
      return
    bridge.dateSet = true
    fields.get('date')?.onChange(stamp())
  }, [ready])
  const kind = data.draft ? '草稿' : data.archived ? '归档' : '公开'
  const wide = section >= 0
  const set = (key, value) => {
    if (bridge.closed) return
    const field = key === 'body' ? bridge.props : fields.get(key)
    if (!field) {
      notice('字段还在加载，请稍后重试。')
      return
    }
    bridge.modified = true
    state('有本地修改')
    field.onChange(value)
  }
  Object.assign(bridge, { props, data, notice, dark: () => dark })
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
  useLayoutEffect(() => {
    activate(bridge)
    const host = root.current.closest('.content-editor')
    host.classList.add('writing-open')
    // Do not put tab stops from the covered toolbar in front of the writing canvas.
    const disabled = []
    for (const el of host.querySelectorAll('button,a,input,select,textarea,[tabindex]')) {
      if (root.current.contains(el)) continue
      disabled.push([el, el.getAttribute('tabindex')])
      el.tabIndex = -1
    }
    const save = host.querySelector('[aria-keyshortcuts$="+S"]')
    const back = host.querySelector('[aria-keyshortcuts="Escape"]')
    bridge.save = save
    bridge.back = back
    const uploads = uploadManager(bridge, progress)
    bridge.upload = uploads.upload
    bridge.jobs = uploads.jobs
    const trigger = document.getElementById('cmsServerMedia')
    let insert,
      expecting = false
    bridge.pick = (target) => {
      insert = target
      expecting = true
      trigger.click()
    }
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
    bridge.local = () => {
      editor.flush()
      notice('未提交 GitHub。本地备份完成后会在顶部显示。')
    }
    const backup = (e) => {
      if (e.detail.collection === 'posts' && !bridge.saving) state('本地草稿已保存')
    }
    bridge.preSave = async (values) => {
      const owner = await window.Auth.user()
      if (bridge.closed || owner?.id !== window.writingOwner || !(await window.Admin.isAdmin()))
        throw Error('管理员身份已变化，请重新登录。')
      const error = validate(values)
      if (
        bridge.closed ||
        !bridge.intent ||
        values.draft !== bridge.intent.draft ||
        !!values.archived !== bridge.intent.archived ||
        uploads.jobs.size ||
        editor.dirty ||
        error
      ) {
        notice(error || '内容或状态已变化，请重新确认。')
        throw Error(error || '请从写作工作台确认提交。')
      }
      bridge.saving = true
      state('正在提交 GitHub…')
    }
    bridge.postSave = () => {
      bridge.intent = null
      bridge.saving = false
      bridge.modified = false
      state('GitHub 提交成功，等待部署')
      const done = document.createElement('output')
      done.className = 'writing-submitted'
      done.textContent = 'GitHub 提交成功，等待部署'
      document.body.append(done)
      setTimeout(() => done.remove(), 3600)
    }
    bridge.leave = () => {
      editor.flush()
      if (back) back.click()
      else location.hash = '/collections/posts'
    }
    const blur = () => {
      if (document.hidden) editor.flush()
    }
    const before = (e) => {
      if (editor.dirty || uploads.jobs.size) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    trigger.addEventListener('server-media:published', receive)
    window.addEventListener('writing:backup', backup)
    document.addEventListener('visibilitychange', blur)
    window.addEventListener('beforeunload', before)
    return () => {
      cancelAnimationFrame(bridge.frame)
      bridge.closed = true
      activate(null)
      host.classList.remove('writing-open')
      trigger.removeEventListener('server-media:published', receive)
      document.removeEventListener('visibilitychange', blur)
      window.removeEventListener('writing:backup', backup)
      window.removeEventListener('beforeunload', before)
      for (const [el, index] of disabled)
        index === null ? el.removeAttribute('tabindex') : el.setAttribute('tabindex', index)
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
  async function submit(publish) {
    if (
      root.current.querySelector('.fp-root[data-uploading]') ||
      !bridge.editor.ready ||
      bridge.jobs.size ||
      bridge.busy
    )
      return notice('请等待编辑器和附件处理完成。')
    const text = bridge.editor.flush()
    const draft = !publish && !!data.draft
    const action = draft
      ? '保存草稿'
      : data.archived
        ? '归档文章'
        : publish
          ? '公开发布'
          : '更新已发布文章'
    if (bridge.fields.size !== Object.keys(schema).length)
      return notice('部分配置未加载，请稍后重试。')
    const invalid = root.current.querySelector(':invalid')
    if (invalid) {
      open(2)
      invalid.reportValidity()
      return notice('请检查填写的数值或媒体信息。')
    }
    const error = validate(
      { ...data, body: text.replace(/blob:https?:\/\/[^/]+\/[a-z0-9-]+/gi, '/pending') },
      true,
    )
    if (error) return notice(error)
    if (
      !confirm(
        action +
          '？将提交到 GitHub 并触发自动构建。' +
          (draft ? '文章不会在站点展示，附件仍可能公开。' : ''),
      )
    )
      return
    bridge.busy = true
    try {
      if (publish) set('draft', false)
      await wait()
      if (bridge.closed) return
      const btn = bridge.save
      if (!btn || btn.disabled || btn.getAttribute('aria-disabled') === 'true')
        return notice('暂无可提交的修改，或当前文章为只读。')
      if (bridge.data.body !== text || !!bridge.data.draft !== draft)
        return notice('内容仍在同步，请稍后重试。')
      bridge.intent = { draft, archived: !!data.archived }
      btn.click()
      await wait()
      while (
        !bridge.closed &&
        bridge.intent &&
        (btn.disabled ||
          btn.getAttribute('aria-disabled') === 'true' ||
          btn.getAttribute('aria-busy') === 'true')
      )
        await new Promise((r) => setTimeout(r, 160))
      if (bridge.intent && !bridge.closed) {
        bridge.saving = false
        bridge.intent = null
        state('提交未完成，请检查冲突或网络提示')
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
        <div className="wa-right">
          {!focus && (
            <>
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
                onClick={() => submit(false)}
                className={data.draft ? '' : 'primary'}
              >
                {data.draft ? '保存草稿' : data.archived ? '保存归档' : '保存更新'}
              </button>
              {data.draft && (
                <button
                  disabled={!ready || jobs.length > 0}
                  className="primary"
                  onClick={() => submit(true)}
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
          <Panel {...{ section, open, data, set, bridge }} />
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
