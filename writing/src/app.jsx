import React, { useCallback, useEffect, useState } from 'react'
import { useArticleConfirm } from './cover/confirm.jsx'
import { Workspace, preference } from './workspace.jsx'
import { articlePath, defaultPost, parsePost, serializePost } from './post.js'
import { findDraft, markDraftsSubmitted, packDraft, unpackDraft, writeDraft } from './drafts.js'

function routeFromLocation() {
  const queryPath = new URLSearchParams(location.search).get('path')
  if (queryPath) return { type: 'edit', path: queryPath }
  if (location.hash === '#new') return { type: 'new' }
  const edit = /^#edit=(.+)$/.exec(location.hash)
  if (edit) return { type: 'edit', path: decodeURIComponent(edit[1]) }
  const legacy = /^#\/collections\/posts\/(?:entries\/)?(.+)$/.exec(location.hash)
  if (legacy && legacy[1] !== 'new') return { type: 'edit', path: 'content/posts/' + decodeURIComponent(legacy[1]).replace(/\.md$/, '') + '.md' }
  if (legacy && legacy[1] === 'new') return { type: 'new' }
  return { type: 'list' }
}

function labelFor(path) {
  return path.split('/').pop().replace(/\.md$/, '')
}
const draftKey = (userId, path, sha) => `blog-writing:${userId}:${path || 'new'}:${sha || 'new'}`

function ListScreen({ items, loading, error, message, refresh, open, create }) {
  const [query, search] = useState('')
  const visible = items.filter((item) => item.path.toLowerCase().includes(query.toLowerCase()))
  return (
    <main className="wl">
      <header className="wl-head">
        <a href="../admin/">← 管理后台</a>
        <h1>文章</h1>
        <button className="wl-primary" type="button" onClick={create}>新建文章</button>
      </header>
      <div className="wl-tools">
        <label>
          <span>查找文章</span>
          <input type="search" value={query} onChange={(event) => search(event.target.value)} placeholder="按文件名搜索" />
        </label>
        <button type="button" onClick={refresh} disabled={loading}>刷新列表</button>
        <span aria-live="polite">{loading ? '正在读取 GitHub…' : `共 ${items.length} 篇`}</span>
      </div>
      {message && <p className="wl-message" role="status">{message}</p>}
      {error && <p className="wl-error" role="alert">{error}</p>}
      {!loading && !error && visible.length === 0 && (
        <p className="wl-empty">{query ? '没有匹配的文章。' : '文章列表为空。新建文章后会保存到 GitHub。'}</p>
      )}
      <ul className="wl-list">
        {visible.map((item) => (
          <li key={item.path}>
            <button type="button" onClick={() => open(item.path)}>
              <strong>{labelFor(item.path)}</strong>
              <span>{item.path}</span>
            </button>
          </li>
        ))}
      </ul>
    </main>
  )
}

function AccessScreen({ busy, error, connect }) {
  return (
    <main className="wl wl-access">
      <a href="../admin/">← 管理后台</a>
      <h1>连接 GitHub</h1>
      <p>文章和媒体将通过你的 GitHub 仓库权限保存，并触发 Pages 构建。</p>
      {error && <p className="wl-error" role="alert">{error}</p>}
      <button className="wl-primary" type="button" disabled={busy} onClick={connect}>
        {busy ? '正在连接…' : '授权 GitHub 仓库'}
      </button>
    </main>
  )
}

export function App({ schema }) {
  const { ask, prompt, dismiss } = useArticleConfirm(preference())
  const [route, setRoute] = useState(routeFromLocation)
  const [repoUser, setRepoUser] = useState(null)
  const [authBusy, setAuthBusy] = useState(true)
  const [authError, setAuthError] = useState('')
  const [items, setItems] = useState([])
  const [listLoading, setListLoading] = useState(false)
  const [listError, setListError] = useState('')
  const [message, setMessage] = useState('')
  const [record, setRecord] = useState(null)
  const [recordLoading, setRecordLoading] = useState(false)

  const navigate = useCallback((next) => {
    const url = new URL(location.href)
    url.searchParams.delete('path')
    url.searchParams.delete('editor')
    url.hash = next.type === 'new' ? '#new' : next.type === 'edit' ? '#edit=' + encodeURIComponent(next.path) : '#list'
    history.pushState({}, '', url)
    setRoute(next)
  }, [])

  const refresh = useCallback(async () => {
    if (!repoUser) return
    setListLoading(true)
    setListError('')
    try {
      setItems(await window.GitHubMedia.listPosts())
    } catch (error) {
      setListError(error?.message || '读取文章列表失败。')
    } finally {
      setListLoading(false)
    }
  }, [repoUser])

  useEffect(() => {
    const syncRoute = () => setRoute(routeFromLocation())
    window.addEventListener('popstate', syncRoute)
    window.addEventListener('hashchange', syncRoute)
    return () => {
      window.removeEventListener('popstate', syncRoute)
      window.removeEventListener('hashchange', syncRoute)
    }
  }, [])

  useEffect(() => {
    let live = true
    window.GitHubMedia.session()
      .then((session) => {
        if (!live) return
        if (!session) throw new Error('此浏览器尚未授权 GitHub 仓库写入权限。')
        setRepoUser(session.user)
      })
      .catch((error) => setAuthError(error?.message || 'GitHub 授权验证失败。'))
      .finally(() => { if (live) setAuthBusy(false) })
    return () => { live = false }
  }, [])

  useEffect(() => {
    if (repoUser) refresh()
  }, [repoUser, refresh])

  useEffect(() => {
    let live = true
    async function load() {
      if (route.type === 'list' || !repoUser) {
        setRecord(null)
        return
      }
      if (route.type === 'edit' && record?.post.path === route.path) {
        setRecordLoading(false)
        return
      }
      setRecordLoading(true)
      setRecord(null)
      setMessage('')
      try {
        let value
        if (route.type === 'new') {
          value = {
            post: { path: null, sha: null },
            data: { ...defaultPost(schema), body: '' },
            body: '',
            files: [],
          }
        } else {
          const file = await window.GitHubMedia.readPost(route.path)
          const parsed = parsePost(file.content)
          value = {
            post: { path: file.path, sha: file.sha },
            data: { ...parsed.data, body: parsed.body, cover: parsed.data.cover || { image: '', video: '' } },
            body: parsed.body,
            files: [],
          }
        }
        if (!live) return
        const user = await window.Auth.user()
        const local = await findDraft(user.id, value.post.path)
        if (!live) return
        if (local) {
          const changed = local.baseSha !== value.post.sha
          const restore = await ask({
            kind: 'restore', title: '恢复本地文章草稿？',
            detail: changed
              ? ['发现基于较早 GitHub 版本的本地草稿。', '恢复后请核对远端改动，再决定是否保存。']
              : ['发现本机未提交的草稿。', '暂不恢复会保留本机副本。'],
            accept: '恢复草稿', cancel: '暂不恢复',
          })
          if (!live) return
          if (restore) {
            const restored = unpackDraft(local)
            value = { ...value, data: restored.data, body: restored.body, files: restored.files }
            if (changed) setMessage('已恢复较早版本的本地草稿；保存前请核对远端改动。')
          } else {
            setMessage('未恢复的本地草稿仍保存在此设备。')
          }
        }
        if (live) setRecord(value)
      } catch (error) {
        if (live) {
          setMessage(error?.message || '无法读取这篇文章。')
          setRecord(null)
        }
      } finally {
        if (live) setRecordLoading(false)
      }
    }
    load()
    return () => { live = false; dismiss(null) }
  }, [route, repoUser, schema])

  async function connect() {
    setAuthBusy(true)
    setAuthError('')
    try {
      const session = await window.GitHubMedia.authorize()
      setRepoUser(session.user)
    } catch (error) {
      setAuthError(error?.message || 'GitHub 授权失败。')
    } finally {
      setAuthBusy(false)
    }
  }

  async function saveArticle({ post, data, body, media, draftSnapshot }) {
    const user = await window.Auth.user()
    if (!user || user.id !== window.writingOwner || !(await window.Admin.isAdmin()))
      throw new Error('管理员身份已变化，请重新登录。')
    const session = await window.GitHubMedia.session()
    if (!session || session.user.id !== repoUser.id) throw new Error('GitHub 授权账号已变化，请重新连接。')
    const assertActive = async () => {
      const active = await window.Auth.user()
      const github = await window.GitHubMedia.session()
      if (!active || active.id !== window.writingOwner || !(await window.Admin.isAdmin()) || github?.user.id !== session.user.id)
        throw new Error('管理员或 GitHub 身份已变化，未提交文章。')
    }
    const path = post?.path || articlePath(data, items)
    const result = await window.GitHubMedia.savePost(
      path,
      serializePost(data, body),
      post?.sha || null,
      media.map(({ path, file }) => ({ path, file })),
      session.user.id,
      assertActive,
    )
    if (draftSnapshot?.updatedAt) {
      markDraftsSubmitted(user.id, post?.path, draftSnapshot.updatedAt, {
        path: result.path,
        sha: result.sha,
      }).catch(() => {})
    }
    const next = { path: result.path, sha: result.sha }
    setRecord((current) => current ? { ...current, post: next, data, body, files: [] } : current)
    setItems((current) => current.some((item) => item.path === path)
      ? current.map((item) => item.path === path ? { ...item, sha: result.sha } : item)
      : [{ path, sha: result.sha, size: new Blob([serializePost(data, body)]).size }, ...current])
    if (!post?.path) navigate({ type: 'edit', path })
    return next
  }

  async function saveLocalDraft({ data, body, pending }) {
    const user = await window.Auth.user()
    const key = draftKey(user.id, record?.post.path || (route.type === 'edit' ? route.path : null), record?.post.sha || null)
    const draft = packDraft(key, record?.post.sha || null, data, body, new Map(pending))
    await writeDraft(draft)
    return draft
  }

  if (!repoUser) return <AccessScreen busy={authBusy} error={authError} connect={connect} />
  if (route.type === 'list') return (
    <ListScreen
      items={items}
      loading={listLoading}
      error={listError}
      message={message}
      refresh={refresh}
      open={(path) => navigate({ type: 'edit', path })}
      create={() => navigate({ type: 'new' })}
    />
  )
  if (recordLoading || !record) return <main className="wl">{prompt}<p role="status">{message || '正在打开文章…'}</p><button type="button" onClick={() => navigate({ type: 'list' })}>返回文章列表</button></main>
  return (
    <>
      {message && <p className="wl-message" role="status">{message}</p>}
      <Workspace
        post={record.post}
        initialData={record.data}
        initialFiles={record.files}
        schema={schema}
        onSave={saveArticle}
        onExit={() => navigate({ type: 'list' })}
        onDraftSave={saveLocalDraft}
      />
    </>
  )
}
