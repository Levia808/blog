window.mountAdminPosts = function ({
  getGhToken,
  checkConnection,
  ghFetch,
  repo,
  readFile,
  writeFile,
  removeFile,
  escapeHtml: esc,
  confirmChange,
  clearError,
  notify,
  fail,
  onLoaded,
}) {
  const id = (name) => document.getElementById(name)
  const root = '/repos/' + repo + '/contents/content/posts'
  const writer = id('cmsNewPost').getAttribute('href').split('#')[0]
  const query = id('postQuery'),
    order = id('postOrder'),
    batch = id('archiveSelection'),
    all = id('selectPosts')
  const list = id('adminPublishTable')
  const note = id('ghPublishNote')
  let filter = '',
    posts = [],
    inflight,
    writing = false,
    loaded = false
  let recent = 'all',
    selectedTerm
  for (const tab of document.querySelectorAll('[data-recent]')) {
    tab.onclick = () => {
      recent = tab.dataset.recent
      renderRecent()
    }
  }
  const href = (post) => writer + '#edit=' + encodeURIComponent(post.path)
  const status = (post) =>
    post.error ? '读取失败' : post.draft ? '草稿' : post.archived ? '仅链接' : '已发布'
  const rows = () => [...list.querySelectorAll('[data-select]')]
  function syncBatch() {
    const boxes = rows()
    const n = boxes.filter((box) => box.checked).length
    batch.textContent = '从列表移除 (' + n + ')'
    batch.hidden = !n
    all.checked = n > 0 && n === boxes.length
    all.indeterminate = n > 0 && !all.checked
    all.disabled = !boxes.length
    all.closest('label').hidden = !boxes.length
  }
  function preview(post) {
    if (post.draft || post.error) return ''
    const path = post.url || '/posts/' + (post.slug || post.name.slice(0, -3)) + '/'
    if (!/^\/(?!\/)/.test(path) || path.includes('\\')) return ''
    return '<a class="admin-row-action" target="_blank" rel="noopener" href="' + esc(path) + '">查看</a>'
  }
  function row(post, home) {
    const key = esc(post.name)
    const title = esc(post.title)
    const edit = '<a class="admin-row-action" href="' + esc(href(post)) + '">编辑</a>'
    const check =
      !home && !post.archived && !post.draft && !post.error
        ? '<label class="post-choice"><input type="checkbox" data-select="' +
          key +
          '" aria-label="选择 ' +
          title +
          '"></label>'
        : ''
    const titleLink = post.error ? title : '<a href="' + esc(href(post)) + '">' + title + '</a>'
    const op = (name, label) => '<button type="button" data-op="' + name + '">' + label + '</button>'
    let actions = post.error
      ? '<button class="admin-row-action" data-admin-refresh="posts">重试</button>'
      : edit + preview(post)
    if (!home && !post.error) {
      actions +=
        '<details class="row-more"><summary aria-label="' +
        title +
        '的更多操作">更多</summary><div>' +
        (post.draft
          ? op('publish', '发布')
          : post.archived
            ? op('unarchive', '恢复展示') + op('draft', '下架')
            : op('draft', '下架') + op('archive', '从列表移除')) +
        op('delete', '删除') +
        '</div></details>'
    }
    return (
      '<tr data-post="' +
      key +
      '"><td><div class="row-name">' +
      check +
      titleLink +
      '</div></td><td><span class="post-state" data-state="' +
      state(post) +
      '">' +
      status(post) +
      '</span></td><td>' +
      esc(post.date?.slice(0, 10) || '—') +
      '</td><td><div class="admin-action-group">' +
      actions +
      '</div></td></tr>'
    )
  }
  function state(post) {
    return post.error ? 'error' : post.draft ? 'draft' : post.archived ? 'archive' : 'published'
  }
  // A single result leaves room to show its date in context.
  function calendar(rows) {
    const area = id('postCalendar')
    area.replaceChildren()
    if (rows.length !== 1 || !/^\d{4}-\d{2}-\d{2}/.test(rows[0]?.date)) return
    const [post] = rows
    const month = post.date.slice(0, 7)
    const first = new Date(month + '-01T00:00:00')
    if (!Number.isFinite(+first)) return
    const label = document.createElement('small')
    label.textContent = first.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long' }) + ' · 文章日期'
    area.append(label)
    for (const weekday of '一二三四五六日') {
      const heading = document.createElement('span')
      heading.textContent = weekday
      area.append(heading)
    }
    const length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
    for (let day = 1; day <= length; day++) {
      const key = month + '-' + String(day).padStart(2, '0')
      const marked = post.date.startsWith(key)
      const cell = document.createElement(marked ? 'b' : 'span')
      cell.textContent = day
      if (marked) cell.title = post.title
      if (day === 1) cell.style.gridColumnStart = ((first.getDay() + 6) % 7) + 1
      area.append(cell)
    }
  }
  function renderRecent() {
    id('recentStatus').hidden = loaded && posts.length > 0
    id('recentStatus').textContent = loaded ? '还没有文章' : '连接 GitHub 后可查看近期文章'
    id('recentPosts').hidden = !loaded || !posts.length
    if (!loaded || !posts.length) {
      id('adminPostTable').replaceChildren()
      return
    }
    const states = new Set(posts.map(state))
    if (states.size < 2 || !states.has(recent)) recent = 'all'
    const rows = posts.filter((post) => recent === 'all' || state(post) === recent).slice(0, 4)
    document.querySelectorAll('[data-recent]').forEach((button) => {
      button.hidden =
        states.size < 2 || (button.dataset.recent !== 'all' && !states.has(button.dataset.recent))
      button.setAttribute('aria-pressed', String(button.dataset.recent === recent))
    })
    calendar(rows)
    id('adminPostTable').innerHTML = rows.map((post) => row(post, true)).join('')
  }
  function terms() {
    const area = id('studioTerms')
    area.hidden = filter !== 'terms' || !loaded || !posts.length
    if (area.hidden) return
    area.textContent = posts.some((p) => p.error) ? '部分文章读取失败，当前统计仅含已载入的文章。' : ''
    for (const [field, label] of [
      ['categories', '分类'],
      ['tags', '标签'],
    ]) {
      const groups = new Map()
      for (const post of posts)
        for (const name of new Set(post[field] || [])) {
          if (!groups.has(name)) groups.set(name, [])
          groups.get(name).push(post)
        }
      const caption = document.createElement('h2')
      caption.textContent = label + ' · ' + groups.size
      area.append(caption)
      for (const [name, items] of groups) {
        const line = document.createElement('div')
        line.className = 'studio-line'
        line.innerHTML =
          '<strong>' +
          esc(name) +
          '</strong><span>公开 ' +
          items.filter((o) => !o.archived && !o.draft).length +
          ' / 共 ' +
          items.length +
          ' 篇</span><button class="admin-row-action">查看</button><button class="admin-row-action">改名或合并</button>'
        const view = line.querySelector('button')
        const picked = selectedTerm?.field === field && selectedTerm.name === name
        view.textContent = picked ? '取消筛选' : '查看'
        view.onclick = () => {
          query.value = ''
          selectedTerm = picked ? null : { field, name }
          render()
          if (!picked) list.scrollIntoView({ block: 'nearest' })
        }
        line.lastElementChild.onclick = async () => {
          const next = (await window.BlogDialog.input({title:'改名或合并',message:'若已存在，将合并到该名称。',label:'新的' + label + '名',value:name,confirmText:'下一步'}))?.trim()
          if (next && next !== name) act('rename', items, { field, name, next })
        }
        area.append(line)
      }
    }
  }
  function render() {
    if (filter !== 'terms' || !posts.some((o) => o[selectedTerm?.field]?.includes(selectedTerm?.name)))
      selectedTerm = null
    terms()
    const text = query.value.trim().toLocaleLowerCase()
    const selected = posts.filter(
      (post) =>
        (!filter || filter === 'terms' || state(post) === filter) &&
        (!selectedTerm || post[selectedTerm.field]?.includes(selectedTerm.name)) &&
        (!text || post.search.includes(text)),
    )
    if (order.value === 'asc') selected.reverse()
    if (order.value === 'name') selected.sort((a, b) => a.title.localeCompare(b.title, 'zh'))
    const panel = list.closest('.admin-panel')
    const hasPosts = loaded && posts.length > 0
    for (const element of panel.querySelectorAll('.list-tools, .status-tabs, .work-list-title'))
      element.hidden = !hasPosts
    list.closest('table').hidden = !hasPosts
    list.closest('table').tHead.hidden = !selected.length
    const placeholder = '<tr><td colspan="4" class="empty-state">没有符合条件的文章</td></tr>'
    renderRecent()
    list.innerHTML = selected.map((p) => row(p, false)).join('') || placeholder
    id('adminPublishHint').textContent = loaded ? selected.length + ' 篇' : ''
    id('adminPostCount').textContent = loaded ? posts.length : '—'
    id('ghArchiveNote').hidden = filter !== 'archive' || !hasPosts
    for (const link of document.querySelectorAll('[data-admin-panel=posts] .status-tabs a')) {
      if ((link.hash.split('/')[1] || '') === filter) link.setAttribute('aria-current', 'page')
      else link.removeAttribute('aria-current')
    }
    const draft = posts.find((post) => post.draft && !post.error)
    id('continuePost').hidden = !draft
    if (draft) {
      id('continueTitle').textContent = draft.title
      id('continuePost').href = href(draft)
      id('continuePost').title = draft.title
      id('continueInfo').textContent = '继续写作 · ' + (draft.date?.slice(0, 10) || '未设日期')
    }
    syncBatch()
  }
  async function collect() {
    const account = await checkConnection()
    if (!account) throw Error('请重新连接 GitHub。')
    const files = await ghFetch(root, { cache: 'no-store' })
    if (!Array.isArray(files) || files.length >= 1000) throw Error('文章目录不完整，请核对仓库。')
    const queue = files.filter((file) => file.name.endsWith('.md') && file.name !== '_index.md')
    const cache = new Map(posts.filter((p) => !p.error).map((p) => [p.name, p]))
    const results = []
    async function next() {
      while (queue.length) {
        const { name, sha } = queue.shift()
        const old = cache.get(name)
        if (old && old.sha === sha) {
          results.push(old)
          continue
        }
        const path = 'content/posts/' + name
        try {
          const file = await readFile(path)
          if (file.sha !== sha) throw Error('版本已变化')
          const item = AdminDocuments.article(file.text)
          results.push({ ...item, name, sha, path, search: (name + ' ' + file.text).toLocaleLowerCase() })
        } catch (err) {
          results.push({ title: name, name, sha, path, search: name.toLowerCase(), error: err.message })
        }
      }
    }
    await Promise.all(Array.from({ length: 4 }, next))
    posts = results.sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    loaded = true
    onLoaded(posts.filter((p) => !p.error))
    render()
    const failed = posts.filter((p) => p.error)
    if (failed.length)
      throw Error(failed.length + ' 篇文章读取失败。' + failed[0].name + ' · ' + failed[0].error)
    note.textContent = posts.length ? '' : '还没有文章'
  }
  function refresh() {
    if (inflight) return inflight
    if (!getGhToken()) {
      checkConnection()
      posts = []
      loaded = false
      render()
      onLoaded([])
      note.textContent = '连接 GitHub 后可查看仓库文章。'
      return Promise.resolve()
    }
    note.textContent = '正在同步文章…'
    inflight = collect()
      .catch((err) => {
        note.textContent = err.message
        if (!loaded) id('recentStatus').textContent = '文章未更新，请重试。'
        throw err
      })
      .finally(() => {
        inflight = null
      })
    return inflight
  }
  async function act(action, targets, term) {
    if (writing || !targets.length || targets.some((t) => !t || t.error)) return
    const label = {
      rename: '修改分类或标签',
      publish: '发布',
      draft: '下架',
      archive: '从列表移除',
      unarchive: '恢复展示',
      delete: '删除',
    }[action]
    if (!label) return
    const hint = term
      ? '将「' + term.name + '」替换为「' + term.next + '」。每篇分别提交，旧地址可能失效。'
      : action === 'archive'
        ? '从首页、归档、搜索和订阅移除。持有原链接的人仍可阅读。'
        : action === 'delete'
          ? '将从仓库删除文章文件，构建后原链接将不再提供正文。若只想暂停公开，请选择下架。'
          : '站点构建后生效。'
    if (
      !(await confirmChange({
        title: label + '文章',
        message: targets.map((t) => '「' + t.title + '」').join('、') + '。' + hint,
        confirmText: label,
        danger: action === 'delete',
      }))
    )
      return
    clearError()
    writing = true
    const area = list.closest('section')
    area.inert = true
    let count = 0,
      problem = ''
    try {
      for (const post of targets) {
        note.textContent = label + '中 ' + (count + 1) + ' / ' + targets.length
        if (action === 'delete') await removeFile(post.path, post.sha, '删除文章 · ' + post.title)
        else {
          const current = await readFile(post.path)
          if (current.sha !== post.sha) throw Error('文章已被修改。请核对最新版本。')
          const data = AdminDocuments.article(current.text)
          let text = term
            ? data.rename(term.field, term.name, term.next)
            : data.change(
                ['archive', 'unarchive'].includes(action) ? 'archived' : 'draft',
                action === 'archive' || action === 'draft',
              )
          if ((action === 'draft' || action === 'publish') && data.archived)
            text = AdminDocuments.article(text).change('archived', false)
          if (text === current.text) throw Error('文章状态已变更，请刷新后再试。')
          await writeFile(post.path, text, post.sha, label + '文章 · ' + post.title)
        }
        count++
      }
    } catch (e) {
      problem = e.message
    } finally {
      writing = false
      area.inert = false
    }
    try {
      await refresh()
    } catch (e) {
      problem += ' 列表刷新失败：' + e.message
    }
    if (problem) fail('已确认提交 ' + count + ' / ' + targets.length + ' 篇。' + problem)
    else notify(label + '已提交，等待站点构建。', 'success')
  }
  const find = (name) => posts.find((post) => post.name === name)
  list.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-op]')
    if (btn) {
      btn.closest('details').open = false
      btn.closest('details').querySelector('summary').focus({ preventScroll: true })
      act(btn.dataset.op, [find(btn.closest('tr').dataset.post)])
    }
  })
  document.addEventListener('click', (e) => {
    list.querySelectorAll('details[open]').forEach((d) => {
      if (!d.contains(e.target)) d.open = false
    })
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape')
      list.querySelectorAll('details[open]').forEach((d) => {
        d.open = false
        d.querySelector('summary').focus()
      })
  })
  all.onchange = () => {
    rows().forEach((el) => (el.checked = all.checked))
    syncBatch()
  }
  list.onchange = syncBatch
  batch.onclick = () =>
    act(
      'archive',
      rows()
        .filter((el) => el.checked)
        .map((el) => find(el.dataset.select)),
    )
  query.oninput = order.onchange = (event) => {
    if (event.target === query) selectedTerm = null
    render()
    remember()
  }
  function remember() {
    history.replaceState({ ...history.state, query: query.value, order: order.value }, '')
  }
  return {
    refresh,
    open(value) {
      filter = ['draft', 'archive', 'published', 'terms'].includes(value) ? value : ''
      query.value = history.state?.query ?? query.value
      order.value = history.state?.order ?? order.value
      remember()
      render()
      const top = history.state?.top
      const ready = loaded ? Promise.resolve() : refresh().catch((e) => fail(e.message))
      if (top)
        ready.then(() =>
          requestAnimationFrame(() => {
            if (top !== history.state?.top) return
            if (matchMedia('(max-width:820px)').matches) window.scrollTo(0, top)
            else id('adminMain').scrollTop = top
          }),
        )
    },
  }
}
