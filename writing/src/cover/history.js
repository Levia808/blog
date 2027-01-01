import { useState, useLayoutEffect } from 'react'
import { writeDraft, packDraft, unpackDraft, readCover, dropCover } from '../drafts.js'
import { validateDesign, resource } from '../../../static/js/cover-model.js'
import { original } from './design.js'

export function useCopy(data, bridge, close, ask) {
  const [selection, choose] = useState(['heading'])
  const [cover, render] = useState(() => ({
    ...data.cover,
    design: { ...(data.cover?.design || original(data)), enabled: true },
  }))
  const [status, say] = useState('尚未应用')
  const [session] = useState(() => {
    const newKey = 'cv-new-' + window.writingOwner
    if (!bridge.post?.path && !sessionStorage.getItem(newKey))
      sessionStorage.setItem(newKey, crypto.randomUUID())
    return {
      key: [
        'cv1',
        window.writingOwner,
        bridge.post?.path || sessionStorage.getItem(newKey),
        bridge.post?.sha || 'new',
      ].join(':'),
      newKey,
      value: cover,
      past: [],
      future: [],
      pending: new Map(),
      queue: Promise.resolve(),
      alive: true,
      ready: false,
    }
  })
  const s = session
  function end() {
    s.batch = null
  }
  function set(next, batch) {
    if (!s.ready || !s.alive) return
    if (typeof next === 'function') next = next(s.value)
    if (next === s.value) return
    if (!batch || s.batch !== batch) {
      s.past.push({ cover: s.value, selection })
      if (s.past.length > 150) s.past.shift()
    }
    s.batch = batch
    s.future = []
    commit(next)
  }
  function commit(next) {
    s.value = next
    render(next)
    bridge.coverDirty = true
    say('本地有修改')
    clearTimeout(s.timer)
    s.timer = setTimeout(save, 450)
  }
  function undo(redo = false) {
    end()
    const [from, to] = redo ? [s.future, s.past] : [s.past, s.future]
    if (!from.length) return
    to.push({ cover: s.value, selection })
    const previous = from.pop()
    choose(previous.selection)
    commit(previous.cover)
  }
  function referenced() {
    const json = JSON.stringify(s.value)
    return new Map([...bridge.pending, ...s.pending].filter(([url]) => json.includes(url)))
  }
  function save() {
    if (!s.ready || !s.alive) return
    clearTimeout(s.timer)
    const value = s.value
    const draft = packDraft(s.key, bridge.post?.sha, value, '', referenced())
    s.queue = s.queue
      .then(() => writeDraft(draft))
      .then(() => {
        if (s.value === value && s.alive) {
          say('封面已存本机')
          bridge.coverDirty = false
        }
        return true
      })
      .catch(() => {
        say('本地保存失败，请保持页面打开')
        return false
      })
    return s.queue
  }
  function finish(apply = false) {
    if (!s.alive || !s.ready) return
    if (apply) {
      const c = s.value
      if (
        !validateDesign(c.design, true) ||
        [c.image, c.video].some((u) => u && !resource(u, true))
      )
        return say('检查图层数值、字体或媒体地址')
      const used = referenced()
      for (const [url, item] of s.pending)
        if (used.has(url)) {
          bridge.pending.set(url, item)
          s.pending.delete(url)
        }
    }
    s.alive = false
    clearTimeout(s.timer)
    s.queue.then(() => dropCover(s.key)).catch(() => bridge.notice('本机未应用副本清理失败'))
    if (!bridge.post?.path) sessionStorage.removeItem(s.newKey)
    close(apply ? s.value : null)
  }
  useLayoutEffect(() => {
    readCover(s.key)
      .then(async (draft) => {
        if (!s.alive || !draft) return
        const restore = await ask({
          kind: 'restore',
          title: '恢复未应用封面？',
          detail: ['发现同一版本的本机副本。', '选择返回会保留副本，稍后仍可恢复。'],
          accept: '继续编辑',
          cancel: '返回文章',
        })
        if (!s.alive) return
        if (!restore) return close(null)
        s.restored = true
        const copy = unpackDraft(draft)
        for (const { url, file, path, publicUrl } of copy.files)
          s.pending.set(url, { file, path, publicUrl })
        if (!validateDesign(copy.data.design, true)) return say('副本格式无效，已保留原封面')
        s.value = copy.data
        render(s.value)
        say('已恢复本机副本')
      })
      .catch(() => say('本地副本读取失败'))
      .finally(() => {
        s.ready = true
      })
    const flush = () => {
      if (bridge.coverDirty) save()
    }
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      clearTimeout(s.timer)
      s.alive = false
      for (const url of s.pending.keys()) URL.revokeObjectURL(url)
      bridge.cancelPicker?.()
      bridge.coverDirty = false
    }
  }, [])
  async function upload(file, kind) {
    if (!file) return
    for (const [url, item] of [...s.pending, ...bridge.pending]) {
      if (item.file.size !== file.size || item.file.type !== file.type) continue
      const a = new Uint8Array(await file.arrayBuffer()),
        b = new Uint8Array(await item.file.arrayBuffer())
      if (a.every((v, i) => v === b[i])) return url
    }
    if (!s.alive) return
    const url = await bridge.upload(file, kind, s.pending)
    if (!url) say('请选择 25 MiB 内的图片或视频，不支持 SVG')
    return url
  }
  return { cover, selection, choose, set, status, say, finish, end, undo, save, upload, session }
}
